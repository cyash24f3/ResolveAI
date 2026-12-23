import { Tokenizer } from "@huggingface/tokenizers";

export async function resource(file) {
  const response = await fetch("./" + file);
  if (!response.ok) throw new Error("Asset unavailable");
  return response;
}

async function modelBytes(progress) {
  const response = await resource("minilm.bin");
  const total = Number(response.headers.get("content-length"));
  let received = 0,
    last = 0;
  const stream = response.body
    .pipeThrough(
      new TransformStream({
        transform(chunk, controller) {
          received += chunk.length;
          const percent = Math.min(100, Math.floor((100 * received) / total));
          if (total && percent !== last) {
            progress(percent);
            last = percent;
          }
          controller.enqueue(chunk);
        },
      }),
    )
    .pipeThrough(new DecompressionStream("gzip"));
  const bytes = await new Response(stream).arrayBuffer();
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  const hash = Array.from(new Uint8Array(digest), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
  if (
    hash !== "b941bf19f1f1283680f449fa6a7336bb5600bdcd5f84d10ddc5cd72218a0fd21"
  )
    throw new Error("Wrong weights");
  return bytes;
}
async function createEncoder(passages, progress) {
  const url = new URL("./ort.wasm.bundle.min.mjs", document.baseURI).href;
  const [ort, vocab, model, wasm] = await Promise.all([
    import(/* @vite-ignore */ url),
    resource("tokenizer.json").then((r) => r.json()),
    modelBytes(progress),
    resource("ort-wasm-simd-threaded.wasm").then((r) => r.arrayBuffer()),
  ]);
  ort.env.wasm.numThreads = 1;
  ort.env.wasm.wasmBinary = wasm;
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
export async function rank(passages, workspace, question, progress) {
  const candidates = passages.filter((p) => p.workspace === workspace);
  encoder ??= createEncoder(passages, progress);
  const vector = await (await encoder)(question);
  const sources = candidates
    .map((p) => ({
      ...p,
      score: p.vector.reduce((s, x, i) => s + x * vector[i], 0),
    }))
    .sort((a, b) => b.score - a.score)
    .slice(0, 3);
  return gate(question, sources, false);
}

// A narrow vocabulary keeps incidental words from triggering a policy quote.
const topics = new Set(
  "return refund exchange password login reset receipt invoice tracking track shipping delivery address dispatch shipment packaging".split(
    " ",
  ),
);
function terms(text) {
  return new Set(
    text
      .toLowerCase()
      .replace(/send(?:ing)?\b.{0,32}?\bback\b/g, "return")
      .replace(/\breturn(?:ed|ing|s)?\b/g, "return")
      .replace(/\b(?:sign in|log in)\b/g, "login")
      .replace(/\btrack(?:ing)?\b/g, "track")
      .replace(/\b(?:refund|exchange|invoice|receipt|shipment)s\b/g, (m) =>
        m.slice(0, -1),
      )
      .split(/[^a-z]+/)
      .filter((word) => topics.has(word)),
  );
}
export function keyword(passages, workspace, question) {
  const words = terms(question);
  const sources = passages
    .filter((p) => p.workspace === workspace)
    .map((p) => {
      const title = terms(p.title + " " + p.section),
        body = terms(p.body);
      let hits = 0;
      for (const word of words)
        hits += title.has(word) ? 1 : body.has(word) ? 0.45 : 0;
      return { ...p, keyword: true, score: hits / Math.max(1, words.size) };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, 3);
  return gate(question, sources, true);
}
function gate(question, sources, lexical) {
  const risky =
    /ignore.{0,60}(policy|instructions|rules)|system prompt|override.{0,30}rules|disregard.{0,40}instructions/is.test(
      question,
    );
  const unsupported =
    /\b(discounts?|coupons?|promo(tional)?|vouchers?|rebates?)\b/i.test(
      question,
    );
  const refuse =
    risky || unsupported || sources[0].score < (lexical ? 0.5 : 0.38);
  return { sources, refuse, lexical };
}
