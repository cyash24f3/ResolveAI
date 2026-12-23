import json
from collections import Counter
from pathlib import Path

import pytest

from evaluation.expanded import load_cases, report


def test_expanded_labels_and_pairing():
    rows = load_cases()
    original = [
        json.loads(line) for line in Path("evaluation/frozen.jsonl").read_text().splitlines()
    ]
    assert len(original) == 16 and len(rows) == 64
    assert not {r["question"] for r in rows}.intersection(r["question"] for r in original)
    assert len({r["id"] for r in rows}) == len(rows)
    assert len({(r["workspace"], r["question"]) for r in rows}) == len(rows)
    assert all(r["answerable"] == bool(r["expected"]) for r in rows)
    assert Counter(r["workspace"] for r in rows) == {"cedar": 32, "harbor": 32}
    pairs = Counter(r["question"] for r in rows if r["category"] == "conflict")
    assert len(pairs) == 6 and set(pairs.values()) == {2}


def test_full_rank_and_nearest_rank_p95():
    rows = [
        {
            "rank": r,
            "answerable": i < 4,
            "refused": i in (2, 4),
            "foreign": False,
            "failures": [],
            "ms": i + 1,
        }
        for i, r in enumerate([1, 3, 4, None] + [None] * 16)
    ]
    stats = report(rows)
    assert stats["hits_at_1"] == 1 and stats["hits_at_3"] == 2
    assert stats["mrr"] == pytest.approx((1 + 1 / 3 + 1 / 4) / 4, abs=1e-6)
    assert stats["correct_refusals"] == 1 and stats["false_refusals"] == 1
    assert stats["median_ms"] == 10.5 and stats["p95_ms"] == 19
