"""Exercise the real draft endpoint with temporary tickets, one request per example."""

import argparse
import hashlib
import json
from contextlib import closing
from pathlib import Path
from statistics import median
from tempfile import TemporaryDirectory
from time import perf_counter

from fastapi.testclient import TestClient

from app.database import connect
from app.main import build

DATA = Path("evaluation/frozen.jsonl")


def evaluate(path, backend, k, examples):
    app = build(path, semantic=backend == "semantic", k=k)
    with TestClient(app, headers={"X-ResolveAI": "local"}) as client, closing(connect(path)) as db:
        if app.state.search.mode != backend:
            raise RuntimeError(
                "Run make model for semantic retrieval or specify --backend keyword."
            )
        for tid, item in enumerate(examples, 3000):
            ws = item["workspace"]
            with db:
                db.execute(
                    "INSERT INTO tickets VALUES(?,?, 'Test','Test','test@example.test','now')",
                    (tid, ws),
                )
                db.execute(
                    "INSERT INTO messages(ticket,body,sent) VALUES(?,?,'now')",
                    (tid, item["question"]),
                )
            profile = (
                client.post("/api/session", json={"user": ws + "-agent"}).raise_for_status().json()
            )
            start = perf_counter()
            response = client.post(f"/api/tickets/{tid}/drafts")
            ms = round((perf_counter() - start) * 1000, 3)
            draft = response.raise_for_status().json()
            assert draft["retrieval"] == backend
            rows = draft["sources"]
            yield {
                **item,
                "backend": backend,
                "k": k,
                "model": profile["model"],
                "dim": profile["dimensions"],
                "ms": ms,
                "hit": item["expected"] in [r["article"] for r in rows]
                if item["answerable"]
                else None,
                "abstained": draft["status"] == "abstained",
                "generation": draft["generation"],
                "isolation_failure": any(
                    r["workspace"] != ws or not r["article"].startswith(ws + "-") for r in rows
                ),
                "results": [[r["article"], round(r["score"], 6), r["cited"]] for r in rows],
            }


def report(rows):
    positive = [r for r in rows if r["answerable"]]
    negative = [r for r in rows if not r["answerable"]]
    times = [r["ms"] for r in rows]
    return {
        "hits": sum(r["hit"] for r in positive),
        "answerable": len(positive),
        "correct_abstentions": sum(r["abstained"] for r in negative),
        "unsupported": len(negative),
        "false_abstentions": sum(r["abstained"] for r in positive),
        "isolation_failures": sum(r["isolation_failure"] for r in rows),
        "requests": len(rows),
        "median_ms": round(median(times), 3),
        "max_ms": max(times),
    }


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--k", type=int, default=3, choices=range(1, 9))
    parser.add_argument("--backend", choices=["keyword", "semantic", "both"], default="both")
    parser.add_argument("--out", type=Path, default=Path(".run/evaluation"))
    args = parser.parse_args()
    args.out.mkdir(parents=True, exist_ok=True)
    if (
        hashlib.sha256(DATA.read_bytes()).hexdigest()
        != DATA.with_suffix(".sha256").read_text().split()[0]
    ):
        raise SystemExit("Frozen question checksum mismatch.")
    examples = list(map(json.loads, DATA.read_text().splitlines()))
    for mode in ["keyword", "semantic"] if args.backend == "both" else [args.backend]:
        with TemporaryDirectory() as tmp:
            rows = list(evaluate(tmp + "/benchmark.sqlite", mode, args.k, examples))
        dest = args.out / f"{mode}-k{args.k}"
        dest.with_suffix(".jsonl").write_text("".join(json.dumps(r) + "\n" for r in rows))
        summary = report(rows)
        dest.with_suffix(".json").write_text(json.dumps(summary, indent=2) + "\n")
        print(dest, summary)


if __name__ == "__main__":
    main()
