import { Tokenizer } from "@huggingface/tokenizers";

export async function resource(file) {
  const response = await fetch("./" + file);
  if (!response.ok) throw new Error("Asset unavailable");
  return response;
}

async function createEncoder(passages) {
  const url = new URL("./ort.wasm.bundle.min.mjs", document.baseURI).href;
  const [ort, vocab, model] = await Promise.all([
    import(/* @vite-ignore */ url),
    resource("tokenizer.json").then((r) => r.json()),
    resource("minilm.onnx").then((r) => r.arrayBuffer()),
  ]);
  ort.env.wasm.numThreads = 1;
  const tokenizer = new Tokenizer(
    { ...vocab, padding: null, truncation: null },
    { model_max_length: 256 },
  );
  const encode = (text) => {
    const { ids } = tokenizer.encode(text);
    return ids.length > 256 ? [...ids.slice(0, 255), ids.at(-1)] : ids;
  };
  for (const p of passages) {
    const ids = encode(p.title + " — " + p.section + ". " + p.body);
    if (ids.join() !== p.tokens.join())
      throw new Error("Tokenization mismatch");
  }
  const session = await ort.InferenceSession.create(new Uint8Array(model), {
    executionProviders: ["wasm"],
  });
  return async (text) => {
    const ids = encode(text);
    const tensor = (values) =>
      new ort.Tensor("int64", BigInt64Array.from(values, BigInt), [
        1,
        ids.length,
      ]);
    const result = await session.run({
      input_ids: tensor(ids),
      attention_mask: tensor(ids.map(() => 1)),
      token_type_ids: tensor(ids.map(() => 0)),
    });
    const hidden = result[session.outputNames[0]].data;
    if (hidden.length !== 384 * ids.length)
      throw new Error("Dimension mismatch");
    const mean = new Float32Array(384);
    for (let i = 0; i < hidden.length; i++)
      mean[i % 384] += hidden[i] / ids.length;
    const norm = Math.hypot(...mean);
    if (!norm || !Number.isFinite(norm)) throw new Error("Invalid embedding");
    return mean.map((x) => x / norm);
  };
}

let encoder;
export async function rank(passages, workspace, question) {
  const candidates = passages.filter((p) => p.workspace === workspace);
  encoder ??= createEncoder(passages);
  const vector = await (await encoder)(question);
  const sources = candidates
    .map((p) => ({
      ...p,
      score: p.vector.reduce((s, x, i) => s + x * vector[i], 0),
    }))
    .sort((a, b) => b.score - a.score)
    .slice(0, 3);
  const risky =
    /ignore.{0,60}(policy|instructions|rules)|system prompt|override.{0,30}rules|disregard.{0,40}instructions/is.test(
      question,
    );
  const unsupported =
    /\b(discounts?|coupons?|promo(tional)?|vouchers?|rebates?)\b/i.test(
      question,
    );
  const refuse = risky || unsupported || sources[0].score < 0.38;
  return { sources, refuse };
}
