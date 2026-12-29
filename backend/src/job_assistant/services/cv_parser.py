"""Checks an uploaded CV and parses it in a limited child process."""

import io
import json
import os
import subprocess
import sys
import threading
import zipfile
from pathlib import Path

from ..errors import CvError

MAX_FILE_BYTES = 5 * 1024 * 1024  # the extension's limit too (extension/cv.js)
MAX_PAGES = 20
PARSE_TIMEOUT_SECONDS = 10
PARSE_MEMORY_BYTES = 512 * 1024 * 1024
MAX_PARALLEL_PARSES = 2

_slots = threading.BoundedSemaphore(MAX_PARALLEL_PARSES)
_SOURCE_DIR = str(Path(__file__).resolve().parents[2])

PDF_TYPE = "application/pdf"
DOCX_TYPE = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
# some phones and file managers name no real type; the content then decides
GENERIC_TYPES = ("", "application/octet-stream")

# reason -> (status, code, message)
ERRORS = {
    "unsupported": (415, "CV_UNSUPPORTED_TYPE", "Upload the CV as a PDF or DOCX file."),
    "too_large": (
        413,
        "PAYLOAD_TOO_LARGE",
        f"The file is too large: the limit is {MAX_FILE_BYTES // (1024 * 1024)} MB.",
    ),
    "unreadable": (
        422,
        "CV_UNREADABLE",
        "The file could not be read. It may be damaged; try exporting it again.",
    ),
    "encrypted": (
        422,
        "CV_ENCRYPTED",
        "The file is password protected. Upload a copy without a password.",
    ),
    "no_text": (
        422,
        "CV_NO_TEXT",
        "No extractable text was found. The file looks like a scanned image; "
        "upload a version with selectable text.",
    ),
    "too_many_pages": (
        422,
        "CV_TOO_LONG",
        f"The CV has too many pages: the limit is {MAX_PAGES}.",
    ),
    "too_long": (422, "CV_TOO_LONG", "The CV has too much text."),
    "too_complex": (
        422,
        "CV_TOO_COMPLEX",
        "The file takes too much time or memory to read. Try exporting it again.",
    ),
    "busy": (503, "CV_PARSER_BUSY", "Too many files are being read. Please try again."),
}


def cv_error(reason: str) -> CvError:
    return CvError(*ERRORS[reason])


def detect_kind(data: bytes, content_type: str) -> str:
    """ "pdf" or "docx", when the declared type and the content agree."""
    declared = content_type.partition(";")[0].strip().lower()
    if data.startswith(b"%PDF-") and declared in (PDF_TYPE, *GENERIC_TYPES):
        return "pdf"
    if data.startswith(b"PK\x03\x04") and declared in (DOCX_TYPE, *GENERIC_TYPES):
        try:
            # reads the list of names only; nothing is unpacked
            with zipfile.ZipFile(io.BytesIO(data)) as archive:
                names = archive.namelist()
        except Exception:
            raise cv_error("unreadable") from None
        if "word/document.xml" in names:
            return "docx"
    raise cv_error("unsupported")


def parse_cv(data: bytes, content_type: str, max_chars: int) -> str:
    """The text of the CV, or CvError. The file is passed on in memory only."""
    if len(data) > MAX_FILE_BYTES:
        raise cv_error("too_large")
    kind = detect_kind(data, content_type)
    if not _slots.acquire(timeout=PARSE_TIMEOUT_SECONDS):
        raise cv_error("busy")
    try:
        done = subprocess.run(
            [
                sys.executable,
                "-m",
                "job_assistant.services.cv_extract",
                kind,
                str(MAX_PAGES),
                str(max_chars),
                str(PARSE_MEMORY_BYTES),
            ],
            input=data,
            stdout=subprocess.PIPE,
            stderr=subprocess.DEVNULL,  # parser warnings can quote the file
            timeout=PARSE_TIMEOUT_SECONDS,  # the child is killed when it passes
            # nothing else from the environment: the parser needs no API keys
            env={"PYTHONPATH": _SOURCE_DIR, "PYTHONIOENCODING": "utf-8"}
            | {k: v for k, v in os.environ.items() if k == "SYSTEMROOT"},
        )
    except subprocess.TimeoutExpired:
        raise cv_error("too_complex") from None
    finally:
        _slots.release()

    try:
        reply = json.loads(done.stdout)
    except ValueError:
        # the child died, most likely at the memory limit
        raise cv_error("too_complex") from None
    if "error" in reply:
        raise cv_error(reply["error"])
    return reply["text"]
