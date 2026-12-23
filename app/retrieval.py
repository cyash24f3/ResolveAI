"""An exact scan is inexpensive for a workspace with a handful of policies."""

import logging
import os
import re
from functools import lru_cache
from pathlib import Path

from .documents import INDEXES

log = logging.getLogger(__name__)
SOURCE = """SELECT p.*,v.title,a.workspace,a.active FROM passages p
 JOIN articles a ON a.id=p.article
 JOIN versions v ON v.article=p.article AND v.number=p.version """
ACTIVE = " WHERE a.workspace=? AND a.active=p.version "
STOP = {
    "a",
    "an",
    "are",
    "as",
    "at",
    "be",
    "can",
    "could",
    "do",
    "does",
    "for",
    "from",
    "get",
    "have",
    "how",
    "i",
    "if",
    "in",
    "is",
    "it",
    "me",
    "my",
    "of",
    "on",
    "or",
    "our",
    "please",
    "the",
    "they",
    "this",
    "to",
    "was",
    "we",
    "what",
    "when",
    "where",
    "which",
    "will",
    "with",
    "would",
    "you",
    "your",
    "long",
    "many",
    "need",
    "about",
    "hi",
    "still",
}


def linked(row):
    return {**dict(row), "url": f"/api/passages/{row['id']}"}


class Encoder:
    def __init__(self, folder):
        import numpy as np
        import onnxruntime as ort
        from tokenizers import Tokenizer

        ort.disable_telemetry_events()
        self.np = np
        self.tokenizer = Tokenizer.from_file(str(folder / "tokenizer.json"))
        self.tokenizer.no_padding()  # One sequence per call. Exclude padding from mean pooling.
        self.tokenizer.enable_truncation(max_length=256)
        options = ort.SessionOptions()
        options.intra_op_num_threads = 2
        self.session = ort.InferenceSession(
            str(folder / "onnx/model_quint8_avx2.onnx"), options, providers=["CPUExecutionProvider"]
        )
        self.name = os.getenv("MODEL_NAME", "sentence-transformers/all-MiniLM-L6-v2")
        self.embed = lru_cache(maxsize=2048)(self._encode)
        self.dim = len(self.embed("test"))

    def _encode(self, text):
        tokens = self.tokenizer.encode(text)
        inputs = {
            "input_ids": tokens.ids,
            "attention_mask": tokens.attention_mask,
            "token_type_ids": tokens.type_ids,
        }
        feed = {
            i.name: self.np.array([inputs[i.name]], dtype=self.np.int64)
            for i in self.session.get_inputs()
        }
        vec = self.session.run(None, feed)[0][0].mean(axis=0)
        return vec / max(float(self.np.linalg.norm(vec)), 1e-9)


class Search:
    def __init__(self, semantic=True, *, strict=False):
        self.strict = strict
        self.encoder = None
        folder = Path(os.getenv("MODEL_DIR", "models/minilm"))
        if semantic and (folder / "tokenizer.json").exists():
            try:
                self.encoder = Encoder(folder)
            except Exception:  # noqa: BLE001 - optional native runtime can raise backend-specific errors
                log.warning("Embedding model unavailable. Using FTS5.")

    @property
    def mode(self):
        return "semantic" if self.encoder else "keyword"

    def find(self, db, ws, query, k=3):
        enc = self.encoder
        if enc:
            try:
                rows = db.execute(SOURCE + ACTIVE, (ws,)).fetchall()
                q = enc._encode(query) if self.strict else enc.embed(query)
                scores = [
                    {
                        **linked(r),
                        "score": float(
                            q @ enc.embed(f"{r['title']} — {r['section']}. {r['body']}")
                        ),
                    }
                    for r in rows
                ]
                return "semantic", sorted(scores, key=lambda r: -r["score"])[:k]
            except Exception:  # noqa: BLE001 - optional native runtime can raise backend-specific errors
                if self.strict:
                    raise RuntimeError("Semantic inference unavailable") from None
                log.warning("Embedding failure. Using FTS5.")
                self.encoder = None
        terms = sorted(set(re.findall("[a-z0-9]+", query.lower())) - STOP)[:60]
        if not terms:
            return "keyword", []
        match = " OR ".join(f'"{term}"' for term in terms)
        table = INDEXES[ws]
        rows = db.execute(
            SOURCE.replace("SELECT p.*", f"SELECT -bm25({table},3,2,1) AS score,p.*")
            + f" JOIN {table} ON {table}.rowid=p.id "
            + ACTIVE
            + f" AND {table} MATCH ? ORDER BY score DESC,p.id LIMIT ?",
            (ws, match, k),
        )
        return "keyword", [linked(r) for r in rows]
