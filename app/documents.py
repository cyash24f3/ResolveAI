"""Plain text, Markdown and text PDFs. One immutable row per indexed chunk."""

import hashlib
import io
import re
from pathlib import Path

from pypdf import PdfReader

LIMIT = 1_000_000
# Fixed identifiers, never interpolated from request fields. BM25 statistics stay tenant-local.
INDEXES = {"cedar": "keywords_cedar", "harbor": "keywords_harbor"}


def extract(filename: str, data: bytes):
    if not data or len(data) > LIMIT:
        raise ValueError("Upload a nonempty file up to 1 MB.")
    suffix = Path(filename).suffix.lower()
    if suffix in (".txt", ".md"):
        try:
            body = data.decode("utf-8-sig")
        except UnicodeError:
            raise ValueError("Text must be UTF-8.") from None
        if any(ord(c) < 32 and c not in "\t\n\r" for c in body) or body.startswith("%PDF"):
            raise ValueError("Invalid text document.")
        pages = [(None, body)]
    elif suffix == ".pdf":
        try:
            pdf = PdfReader(io.BytesIO(data), strict=True)
            if pdf.is_encrypted or len(pdf.pages) > 30:
                raise ValueError
            pages = [(i, p.extract_text()) for i, p in enumerate(pdf.pages, 1)]
        except Exception:  # noqa: BLE001 - normalize all parser failures for untrusted files
            raise ValueError("Invalid or encrypted PDF, or over 30 pages.") from None
    else:
        raise ValueError("Choose .txt, .md or a text-based .pdf.")
    if sum(len(t) for _, t in pages) > LIMIT:
        raise ValueError("Too much extracted text.")
    return pages


def chunks(pages):
    for page, text in pages:
        section = "Overview"
        for block in re.split(r"(?:\r?\n\s*\r?\n)|(?=^#{1,6} )", text, flags=re.MULTILINE):
            block = block.strip()
            if block.startswith("#"):
                heading, _, block = block.partition("\n")
                section = heading.lstrip("# ").strip() or "Overview"
            words = list(re.finditer(r"\S+", block))
            for start in range(0, len(words), 84):
                end = min(start + 96, len(words))
                yield section, page, block[words[start].start() : words[end - 1].end()]
                if end == len(words):
                    break


def index(db, workspace, slug, title, pages):
    """Caller holds a write transaction. The active pointer and FTS rows move together."""
    article = f"{workspace}-{slug}"
    digest = hashlib.sha256(repr((title, pages)).encode()).hexdigest()
    old = db.execute(
        """SELECT active,digest FROM articles a JOIN versions v
        ON v.article=a.id AND v.number=a.active WHERE a.workspace=? AND a.id=?""",
        (workspace, article),
    ).fetchone()
    if old and old["digest"] == digest:
        return {"article": article, "version": old["active"], "changed": False}
    number = old["active"] + 1 if old else 1
    parts = list(chunks(pages))
    if not parts or len(parts) > 1000:
        raise ValueError("Need readable text and at most 1,000 passages. Image-only PDFs need OCR.")
    if any(len(body) > 3000 or len(section) > 250 for section, _, body in parts):
        raise ValueError("Use shorter words or headings and break up long passages.")
    db.execute(
        """INSERT INTO articles VALUES(?,?,?) ON CONFLICT(id)
        DO UPDATE SET active=excluded.active""",
        (article, workspace, number),
    )
    db.execute(
        "INSERT INTO versions(article,number,title,digest) VALUES(?,?,?,?)",
        (article, number, title, digest),
    )
    table = INDEXES[workspace]
    if old:
        db.execute(
            f"DELETE FROM {table} WHERE rowid IN (SELECT id FROM passages WHERE article=? AND version=?)",
            (article, old["active"]),
        )
    for section, page, body in parts:
        pid = db.execute(
            """INSERT INTO passages(article,version,section,page,body)
            VALUES(?,?,?,?,?)""",
            (article, number, section, page, body),
        ).lastrowid
        db.execute(
            f"INSERT INTO {table}(rowid,title,section,body) VALUES(?,?,?,?)",
            (pid, title, section, body),
        )
    return {"article": article, "version": number, "changed": True}
