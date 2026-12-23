"""Export only deterministic fictional data from a new temporary seed."""

import gzip
import json
import shutil
import subprocess
from contextlib import closing
from pathlib import Path
from tempfile import TemporaryDirectory

from app.database import TICKETS, connect, setup
from app.retrieval import ACTIVE, SOURCE, Encoder

out = Path(".run/site")
out.mkdir(parents=True, exist_ok=True)
model = Path("models/minilm")
encoder = Encoder(model)
rows = []
with TemporaryDirectory() as folder:
    path = Path(folder) / "seed.sqlite"
    setup(path)
    with closing(connect(path)) as db:
        for ws in ["cedar", "harbor"]:
            for row in db.execute(SOURCE + ACTIVE, (ws,)):
                text = f"{row['title']} — {row['section']}. {row['body']}"
                rows.append(
                    {
                        **{
                            k: row[k]
                            for k in (
                                "workspace",
                                "id",
                                "article",
                                "version",
                                "title",
                                "section",
                                "body",
                            )
                        },
                        "vector": encoder.embed(text).tolist(),
                        "tokens": encoder.tokenizer.encode(text).ids,
                    }
                )
assert len(rows) == 16
tickets = [
    {
        "customer": name,
        "subject": subject,
        "received": time,
        "preview": " ".join(m[1] for m in messages),
    }
    for name, subject, time, messages in TICKETS
]
(out / "index.json").write_text(
    json.dumps({"passages": rows, "tickets": tickets}, ensure_ascii=False)
)
shutil.copyfile(model / "tokenizer.json", out / "tokenizer.json")
(out / "minilm.bin").write_bytes(
    gzip.compress((model / "onnx/model_quint8_avx2.onnx").read_bytes(), mtime=0)
)
dist = Path("web/guest/node_modules/onnxruntime-web/dist")
for file in ["ort.wasm.bundle.min.mjs", "ort-wasm-simd-threaded.wasm"]:
    shutil.copyfile(dist / file, out / file)
licenses = [Path("NOTICE.md"), Path("docs/ORT-LICENSE.txt"), Path("docs/ORT-NOTICES.txt")]
licenses += [
    Path("web/node_modules") / pkg / "LICENSE"
    for pkg in ("react", "react-dom", "scheduler", "@fontsource-variable/inter", "lucide-react")
]
licenses.append(Path("web/guest/node_modules/@huggingface/tokenizers/LICENSE"))
(out / "licenses.txt").write_text("\n\n".join(f"{f}\n{f.read_text()}" for f in licenses))
revision = subprocess.run(
    ["git", "rev-parse", "--verify", "HEAD"], check=True, capture_output=True, text=True
)
(out / "health.json").write_text(
    json.dumps({"service": "resolveai", "mode": "browser", "revision": revision.stdout.strip()})
    + "\n"
)
(out / ".nojekyll").touch()
