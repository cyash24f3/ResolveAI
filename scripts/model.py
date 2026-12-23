"""Fetch only the pinned Apache-2.0 MiniLM tokenizer and quantized ONNX weights."""

import hashlib
import shutil
from pathlib import Path
from subprocess import run

repo = "sentence-transformers/all-MiniLM-L6-v2"
rev = "1110a243fdf4706b3f48f1d95db1a4f5529b4d41"
files = {
    "tokenizer.json": "be50c3628f2bf5bb5e3a7f17b1f74611b2561a3a27eeab05e5aa30f411572037",
    "onnx/model_quint8_avx2.onnx": "b941bf19f1f1283680f449fa6a7336bb5600bdcd5f84d10ddc5cd72218a0fd21",
}


def valid(path, digest):
    return path.is_file() and hashlib.sha256(path.read_bytes()).hexdigest() == digest


for name, digest in files.items():
    target = Path("models/minilm") / name
    if valid(target, digest):
        continue
    target.parent.mkdir(parents=True, exist_ok=True)
    temp = target.with_suffix(".part")
    cached = (
        Path.home()
        / ".cache/huggingface/hub/models--sentence-transformers--all-MiniLM-L6-v2/snapshots"
        / rev
        / name
    )
    if valid(cached, digest):
        shutil.copyfile(cached, temp)
    else:
        run(
            [
                "curl",
                "-fsSL",
                "--max-time",
                "60",
                "-o",
                str(temp),
                f"https://huggingface.co/{repo}/resolve/{rev}/{name}",
            ],
            check=True,
        )
    if not valid(temp, digest):
        raise SystemExit("Unexpected model checksum")
    temp.replace(target)
print("Verified MiniLM files.")
