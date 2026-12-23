# Third-party notices

The guest build uses sentence-transformers/all-MiniLM-L6-v2 from
https://huggingface.co/sentence-transformers/all-MiniLM-L6-v2/tree/1110a243fdf4706b3f48f1d95db1a4f5529b4d41
under Apache License 2.0. The tokenizer and quantized ONNX model are unmodified.
The deployment gzip-compresses model_quint8_avx2.onnx as minilm.bin. The source checkout
uses scripts/model.py to download both files and check SHA-256 digests.
The vectors are derived from the fictional policies in app/database.py.

The deployed licenses.txt contains the full notices for Microsoft ONNX Runtime
Web 1.23.2 (MIT, including upstream third-party notices), Hugging Face Tokenizers
(Apache 2.0, also applicable to the model), React, React DOM and Scheduler (MIT),
Lucide (ISC and MIT), and Inter (SIL Open Font License 1.1).
ONNX Runtime notices come from https://github.com/microsoft/onnxruntime/tree/v1.23.2.

The local app installs its dependencies from the lockfiles. FastAPI, Pydantic,
HTTPX, Uvicorn, python-multipart, NumPy, ONNX Runtime, tokenizers and pypdf
retain their upstream licenses. SQLite is public domain. Swagger UI includes
its own Apache license and notices in the local UI build. Optional Ollama and
Qwen weights are not distributed here. Check their upstream terms before use.

The public server image includes redis-py (MIT) with its upstream license in the Python distribution. Redis Server is used separately in Docker tests and is not bundled in the application image.
