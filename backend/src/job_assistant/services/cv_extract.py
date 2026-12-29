"""Text extraction from an uploaded PDF or DOCX.

The file is untrusted, so `services/cv_parser.py` runs this module in a child
process with a time and memory limit: `python -m job_assistant.services.cv_extract
<pdf|docx> <max_pages> <max_chars> <memory_bytes>`. The file arrives on stdin and
one JSON object leaves on stdout. Nothing is written to disk or logged.
"""

import io
import json
import logging
import re
import sys
import unicodedata
import zipfile

import docx
from docx.opc.constants import RELATIONSHIP_TYPE
from docx.oxml.ns import qn
from pypdf import PdfReader

# limits on what a DOCX (a zip archive) unpacks to, checked before it is opened
MAX_DOCX_ENTRIES = 2000
MAX_DOCX_UNPACKED_BYTES = 30 * 1024 * 1024
# a result with fewer characters than this is taken to be a scan
MIN_TEXT_CHARS = 50

_FALLBACK = "{http://schemas.openxmlformats.org/markup-compatibility/2006}Fallback"


class ExtractionError(Exception):
    """`reason` is one of the keys of `services.cv_parser.ERRORS`."""

    def __init__(self, reason: str):
        super().__init__(reason)
        self.reason = reason


class _Text:
    """Collects blocks of text and stops as soon as there is too much."""

    def __init__(self, max_chars: int):
        self._blocks = []
        self._size = 0
        # normalising only removes characters in bulk (mostly layout whitespace),
        # so the cap here is loose; `extract` applies the exact one
        self._cap = max_chars * 4

    def add(self, block: str) -> None:
        self._size += len(block)
        if self._size > self._cap:
            raise ExtractionError("too_long")
        self._blocks.append(block)

    def join(self) -> str:
        return "\n\n".join(self._blocks)


def normalize(text: str) -> str:
    """NFKC (splits ligatures), no control or invisible characters, tidy spacing."""
    text = unicodedata.normalize("NFKC", text.replace("\r\n", "\n"))
    text = re.sub(r"[\r\f\v\u2028\u2029]", "\n", text).replace("\t", " ")
    # Cc control, Cf invisible formatting (zero width, bidi), Cs lone surrogates
    text = "".join(
        c
        for c in text
        if c == "\n" or unicodedata.category(c) not in ("Cc", "Cf", "Cs")
    )
    text = re.sub(r"[^\S\n]+", " ", text)
    text = re.sub(r" ?\n ?", "\n", text)
    return re.sub(r"\n{3,}", "\n\n", text).strip()


def _pdf(data: bytes, max_pages: int, text: _Text) -> None:
    reader = PdfReader(io.BytesIO(data))
    if reader.is_encrypted:
        # many PDFs only restrict printing or copying, with an empty password
        try:
            opened = reader.decrypt("")
        except Exception:
            opened = False
        if not opened:
            raise ExtractionError("encrypted")
    if len(reader.pages) > max_pages:
        raise ExtractionError("too_many_pages")
    for page in reader.pages:
        text.add(page.extract_text() or "")


def _docx_blocks(element):
    """One string per paragraph, in document order, tables and text boxes included."""
    # a text box is stored twice; the fallback copy is skipped
    for fallback in list(element.iter(_FALLBACK)):
        fallback.getparent().remove(fallback)
    parts = []
    for node in element.iter(qn("w:p"), qn("w:t"), qn("w:tab"), qn("w:br")):
        if node.tag == qn("w:p"):
            yield "".join(parts)
            parts = []
        elif node.tag == qn("w:t"):
            parts.append(node.text or "")
        else:
            parts.append(" ")
    yield "".join(parts)


def _docx(data: bytes, text: _Text) -> None:
    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        entries = archive.infolist()
    # zipfile never unpacks more than the size an entry declares
    if (
        len(entries) > MAX_DOCX_ENTRIES
        or sum(entry.file_size for entry in entries) > MAX_DOCX_UNPACKED_BYTES
    ):
        raise ExtractionError("too_complex")

    document = docx.Document(io.BytesIO(data))
    margins = {RELATIONSHIP_TYPE.HEADER: [], RELATIONSHIP_TYPE.FOOTER: []}
    for relation in document.part.rels.values():
        if relation.reltype in margins:
            margins[relation.reltype].append(relation.target_part.element)

    def lines(elements):
        return "\n".join(
            line for el in elements for line in _docx_blocks(el) if line.strip()
        )

    # contact details are often in the header
    text.add(lines(margins[RELATIONSHIP_TYPE.HEADER]))
    text.add(lines([document.element.body]))
    text.add(lines(margins[RELATIONSHIP_TYPE.FOOTER]))


def extract(data: bytes, kind: str, max_pages: int, max_chars: int) -> str:
    """The normalised text of a "pdf" or "docx" file, or ExtractionError."""
    text = _Text(max_chars)
    try:
        if kind == "pdf":
            _pdf(data, max_pages, text)
        else:
            _docx(data, text)
        result = normalize(text.join())
    except ExtractionError:
        raise
    except MemoryError:
        raise ExtractionError("too_complex") from None
    except Exception:
        # parsers raise many types on damaged files, and their messages can quote it
        raise ExtractionError("unreadable") from None
    if len(" ".join(result.split())) < MIN_TEXT_CHARS:
        raise ExtractionError("no_text")
    if len(result) > max_chars:
        raise ExtractionError("too_long")
    return result


def _limit_resources(memory_bytes: int) -> None:
    try:
        import resource
    except ImportError:  # Windows: the time limit still applies
        return
    for name, value in (("RLIMIT_AS", memory_bytes), ("RLIMIT_CORE", 0)):
        # a core dump would write the CV to disk
        try:
            resource.setrlimit(getattr(resource, name), (value, value))
        except (AttributeError, OSError, ValueError):
            pass  # not supported here, or already lower


def main() -> None:
    logging.disable(logging.CRITICAL)
    kind, max_pages, max_chars, memory_bytes = sys.argv[1:]
    _limit_resources(int(memory_bytes))
    try:
        data = sys.stdin.buffer.read()
        reply = {"text": extract(data, kind, int(max_pages), int(max_chars))}
    except ExtractionError as exc:
        reply = {"error": exc.reason}
    sys.stdout.write(json.dumps(reply))


if __name__ == "__main__":
    main()
