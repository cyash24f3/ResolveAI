"""Real local model smoke. Requires MiniLM and an already installed Ollama model."""

import json
import os
import tempfile
from contextlib import closing
from time import perf_counter

from app.database import connect, setup
from app.generation import Ollama
from app.retrieval import Search
from app.workflow import create_draft

with tempfile.TemporaryDirectory() as tmp:
    path = tmp + "/smoke.sqlite"
    setup(path)
    search = Search()
    assert search.mode == "semantic"
    gen = Ollama(os.getenv("OLLAMA_MODEL", "qwen3.5:9b"), int(os.getenv("OLLAMA_PORT", "11434")))
    with closing(connect(path)) as db:
        for ws, tid in [("cedar", 1048), ("harbor", 2048), ("cedar", 1045), ("cedar", 1042)]:
            start = perf_counter()
            draft = create_draft(db, {"id": ws + "-agent", "workspace": ws}, tid, search, gen)
            print(
                json.dumps(
                    {
                        "workspace": ws,
                        "ticket": tid,
                        "ms": round(1000 * (perf_counter() - start)),
                        "mode": draft["generation"],
                        "answer": draft["answer"],
                        "reason": draft["reason"],
                        "cited": [(r["id"], r["body"]) for r in draft["sources"] if r["cited"]],
                    }
                )
            )
