"""Pair three draft strategies on the same evidence and the very same model sample."""

import json
import os
from contextlib import closing
from pathlib import Path
from tempfile import TemporaryDirectory
from time import perf_counter

from app.database import connect, setup
from app.generation import Ollama, compose
from app.retrieval import Search
from app.workflow import ticket


class SingleSample:
    def __init__(self, provider):
        self.provider = provider
        self.name = provider.name
        self.result = None

    def generate(self, question, rows):
        if self.result is None:
            self.result = self.provider.generate(question, rows)
        return self.result


def compare(db, search, model):
    # Fixed demonstration cases separate from the expanded retrieval set.
    for ws, tid in [
        ("cedar", 1048),
        ("harbor", 2048),
        ("cedar", 1047),
        ("harbor", 2044),
        ("cedar", 1045),
        ("cedar", 1042),
    ]:
        question = " ".join(m["body"] for m in ticket(db, ws, tid)["messages"])
        backend, rows = search.find(db, ws, question)
        assert backend == "semantic"
        for k in [3, 1] if tid in (1048, 2048) else [3]:
            sample = SingleSample(model)
            sources = rows[:k]
            records = {}
            for strategy in ("extractive", "grounded", "validated"):
                start = perf_counter()
                answer, actual, reason = compose(question, backend, sources, sample, strategy)
                records[strategy] = {
                    **answer.model_dump(),
                    "actual": actual,
                    "reason": reason,
                    "elapsed_ms": round((perf_counter() - start) * 1000, 2),
                }
            if records["extractive"]["answer"] and sample.result is None:
                raise RuntimeError("No real sample. Check Ollama availability and model JSON.")
            yield {
                "workspace": ws,
                "ticket": tid,
                "question": question,
                "k": k,
                "model": model.name,
                "sources": [
                    {"id": s["id"], "article": s["article"], "text": s["body"]} for s in sources
                ],
                "raw": sample.result.model_dump() if sample.result else None,
                "modes": records,
            }


def main():
    with TemporaryDirectory() as folder:
        path = folder + "/answers.sqlite"
        setup(path)
        search = Search()
        model = Ollama(os.getenv("OLLAMA_MODEL", "qwen3.5:9b"), os.getenv("OLLAMA_PORT", "11434"))
        dest = Path(".run/quality.jsonl")
        dest.parent.mkdir(exist_ok=True)
        with closing(connect(path)) as db, dest.open("w") as output:
            for result in compare(db, search, model):
                print(json.dumps(result), file=output, flush=True)
                print(
                    result["ticket"],
                    result["k"],
                    result["modes"]["validated"]["actual"],
                    flush=True,
                )


if __name__ == "__main__":
    main()
