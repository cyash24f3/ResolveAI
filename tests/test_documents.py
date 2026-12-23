from contextlib import closing
from io import BytesIO

import pytest
from pypdf import PdfWriter
from pypdf.generic import DecodedStreamObject, DictionaryObject, NameObject

from app.database import connect, setup
from app.documents import LIMIT, chunks, extract, index


def test_overlap_and_sections():
    text = "## One\n" + " ".join(map(str, range(112))) + "\n\nNew paragraph\n## Two\nMore"
    parts = list(chunks(extract("a.md", text.encode())))
    assert len(parts) == 4
    assert parts[0][2].split()[-12:] == parts[1][2].split()[:12]
    assert parts[2:] == [("One", None, "New paragraph"), ("Two", None, "More")]


@pytest.mark.parametrize(
    "name,data",
    [
        ("a.exe", b"abc"),
        ("a.pdf", b"broken"),
        ("a.txt", b"x" * (LIMIT + 1)),
        ("a.txt", b"\xff"),
        ("a.txt", b"\x00"),
        ("a.md", b""),
    ],
)
def test_bad_files(name, data):
    with pytest.raises(ValueError):
        extract(name, data)


def pdf(text):
    writer = PdfWriter()
    writer.add_blank_page(200, 200)
    page = writer.add_blank_page(200, 200)
    if text:
        font = DictionaryObject(
            {
                NameObject("/Type"): NameObject("/Font"),
                NameObject("/Subtype"): NameObject("/Type1"),
                NameObject("/BaseFont"): NameObject("/Helvetica"),
            }
        )
        page[NameObject("/Resources")] = DictionaryObject(
            {NameObject("/Font"): DictionaryObject({NameObject("/F1"): font})}
        )
        stream = DecodedStreamObject()
        stream.set_data(b"BT /F1 12 Tf 15 120 Td (Service hours) Tj ET")
        page[NameObject("/Contents")] = writer._add_object(stream)
    out = BytesIO()
    writer.write(out)
    return out.getvalue()


def test_pdf_page_and_no_text(tmp_path):
    assert list(chunks(extract("a.pdf", pdf(True)))) == [("Overview", 2, "Service hours")]
    path = tmp_path / "pdf.sqlite"
    setup(path)
    setup(path)
    with closing(connect(path)) as db:
        with pytest.raises(ValueError, match="Image-only"):
            index(db, "cedar", "scan", "Scan", extract("blank.pdf", pdf(False)))
        assert db.execute("SELECT count(*) FROM articles").fetchone()[0] == 16
