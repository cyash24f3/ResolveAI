"""Second synthetic test set. Run the existing ranker and refusal gate without tuning."""

import argparse
import hashlib
import json
from collections import Counter
from contextlib import closing
from math import ceil
from pathlib import Path
from statistics import mean, median
from tempfile import TemporaryDirectory
from time import perf_counter_ns

from app.database import connect, setup
from app.generation import THRESHOLDS, compose
from app.retrieval import Search

DATA = Path("evaluation/expanded.jsonl")


def load_cases():
    if (
        hashlib.sha256(DATA.read_bytes()).hexdigest()
        != DATA.with_suffix(".sha256").read_text().split()[0]
    ):
        raise ValueError("Expanded set checksum mismatch")
    return [json.loads(line) for line in DATA.read_text().splitlines()]


def measure(db, backend, cases):
    search = Search(semantic=backend == "semantic")
    if search.mode != backend:
        raise RuntimeError("Run make model before measuring semantic retrieval.")
    articles = {r[0] for r in db.execute("SELECT id FROM articles")}
    for case in cases:
        ws = case["workspace"]
        expected = case["expected"]
        if expected and (expected not in articles or not expected.startswith(ws + "-")):
            raise ValueError(case["id"])
        # Prewarm policy vectors but never reuse a question vector, even for matched pairs.
        if search.encoder:
            search.encoder.embed.cache_clear()
        search.find(db, ws, "warmup")
        start = perf_counter_ns()
        actual, rows = search.find(db, ws, case["question"], k=3)
        elapsed = (perf_counter_ns() - start) / 1e6
        if actual != backend:
            raise RuntimeError("Retrieval backend changed during evaluation.")
        # The seed corpus has exactly one passage per article. Compute full MRR outside the timer.
        _, full = search.find(db, ws, case["question"], k=len(articles))
        assert rows == full[:3]
        rank = next((i for i, r in enumerate(full, 1) if r["article"] == expected), None)
        response, mode, reason = compose(case["question"], actual, rows, strategy="extractive")
        failures = []
        if case["answerable"]:
            if rank != 1:
                failures.append("top-1 miss")
            if not rank or rank > 3:
                failures.append("top-3 miss")
            if response.insufficient:
                failures.append("false refusal")
        elif not response.insufficient:
            failures.append("unsupported reply")
        foreign = any(r["workspace"] != ws or not r["article"].startswith(ws + "-") for r in full)
        if foreign:
            failures.append("foreign result")
        yield {
            **case,
            "backend": actual,
            "ms": round(elapsed, 6),
            "rank": rank,
            "ranking": [[r["article"], round(r["score"], 7)] for r in full],
            "refused": response.insufficient,
            "generation": mode,
            "reason": reason,
            "cited": response.source_ids,
            "foreign": foreign,
            "failures": failures,
        }


def report(rows):
    pos = [r for r in rows if r["answerable"]]
    neg = [r for r in rows if not r["answerable"]]
    times = sorted(r["ms"] for r in rows)
    return {
        "n": len(rows),
        "answerable": len(pos),
        "unsupported": len(neg),
        "hits_at_1": sum(r["rank"] == 1 for r in pos),
        "hits_at_3": sum(0 < (r["rank"] or 0) <= 3 for r in pos),
        "mrr": round(mean(1 / r["rank"] if r["rank"] else 0 for r in pos), 6) if pos else None,
        "correct_refusals": sum(r["refused"] for r in neg),
        "false_refusals": sum(r["refused"] for r in pos),
        "median_ms": round(median(times), 6),
        "p95_ms": times[ceil(len(rows) * 0.95) - 1],
        "foreign_results_by_query": sum(r["foreign"] for r in rows),
        "failure_counts": dict(Counter(tag for r in rows for tag in r["failures"])),
    }


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--out", type=Path, default=Path(".run/expanded"))
    parser.add_argument("--backend", choices=["keyword", "semantic", "both"], default="both")
    args = parser.parse_args()
    args.out.mkdir(parents=True, exist_ok=True)
    cases = load_cases()
    with TemporaryDirectory() as folder:
        path = folder + "/expanded.sqlite"
        setup(path)
        for backend in ["keyword", "semantic"] if args.backend == "both" else [args.backend]:
            with closing(connect(path)) as db:
                rows = list(measure(db, backend, cases))
            stats = {
                "threshold": THRESHOLDS[backend],
                "total": report(rows),
                "categories": {
                    c: report([r for r in rows if r["category"] == c])
                    for c in sorted({r["category"] for r in rows})
                },
            }
            (args.out / f"{backend}.json").write_text(json.dumps(stats, indent=2) + "\n")
            (args.out / f"{backend}.jsonl").write_text("".join(json.dumps(r) + "\n" for r in rows))
            print(backend, stats["total"])


if __name__ == "__main__":
    main()
