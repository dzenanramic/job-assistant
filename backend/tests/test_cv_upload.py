"""CV upload and parsing (MOB-002). The guard is a fake, so no network.

The fixture files are built here, so that no binary files live in the repository.
"""

import io
import logging
import zipfile
from tempfile import SpooledTemporaryFile
from unittest.mock import Mock

import docx
import pytest
from fastapi.testclient import TestClient
from pypdf import PdfReader, PdfWriter

from job_assistant import cv_store as store_module
from job_assistant.api.v1.cv import get_cv_service
from job_assistant.cv_store import cv_store
from job_assistant.errors import CvError
from job_assistant.logs import JsonFormatter
from job_assistant.main import create_app
from job_assistant.services import cv_extract, cv_parser
from job_assistant.services.cv import CvService

URL = "/api/v1/cv"
LINE = "I have written Python services for the last five years."
PDF = cv_parser.PDF_TYPE
DOCX = cv_parser.DOCX_TYPE


def make_pdf(*page_texts: str) -> bytes:
    """A small valid PDF, one page per string. An empty string draws a box only."""
    count = len(page_texts)
    kids = " ".join(f"{4 + i * 2} 0 R" for i in range(count))
    objects = [
        "<< /Type /Catalog /Pages 2 0 R >>",
        f"<< /Type /Pages /Kids [{kids}] /Count {count} >>",
        "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    ]
    for i, text in enumerate(page_texts):
        stream = f"BT /F1 12 Tf 20 700 Td ({text}) Tj ET" if text else "0 0 99 99 re f"
        objects.append(
            "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] "
            f"/Resources << /Font << /F1 3 0 R >> >> /Contents {5 + i * 2} 0 R >>"
        )
        objects.append(f"<< /Length {len(stream)} >>\nstream\n{stream}\nendstream")
    out, offsets = "%PDF-1.4\n", []
    for number, body in enumerate(objects, 1):
        offsets.append(len(out))
        out += f"{number} 0 obj\n{body}\nendobj\n"
    xref = len(out)
    out += f"xref\n0 {len(objects) + 1}\n0000000000 65535 f \n"
    out += "".join(f"{offset:010} 00000 n \n" for offset in offsets)
    out += f"trailer\n<< /Size {len(objects) + 1} /Root 1 0 R >>\n"
    return (out + f"startxref\n{xref}\n%%EOF\n").encode("latin-1")


def make_docx(body: str = LINE) -> bytes:
    document = docx.Document()
    document.sections[0].header.paragraphs[0].text = "Jane Example"
    document.add_paragraph(body)
    document.add_table(rows=1, cols=1).cell(0, 0).text = "Kubernetes in a table"
    buffer = io.BytesIO()
    document.save(buffer)
    return buffer.getvalue()


def encrypted_pdf() -> bytes:
    writer = PdfWriter(clone_from=PdfReader(io.BytesIO(make_pdf(LINE))))
    writer.encrypt("secret", algorithm="RC4-128")
    buffer = io.BytesIO()
    writer.write(buffer)
    return buffer.getvalue()


@pytest.fixture
def guard():
    return Mock(return_value=False)


@pytest.fixture
def app(guard):
    app = create_app()
    app.dependency_overrides[get_cv_service] = lambda: CvService(guard, cv_store)
    return app


@pytest.fixture
def client(app):
    return TestClient(app)


def upload(client, data, content_type=PDF, name="cv.pdf", **kwargs):
    return client.post(URL, files={"file": (name, data, content_type)}, **kwargs)


def assert_error(response, status, code):
    assert response.status_code == status, response.text
    assert response.json()["error"]["code"] == code


@pytest.mark.parametrize(
    "data, content_type, expected",
    [
        (make_pdf(LINE, "Second page"), PDF, [LINE, "Second page"]),
        (make_docx(), DOCX, ["Jane Example", LINE, "Kubernetes in a table"]),
        (make_docx(), "application/octet-stream", [LINE]),
    ],
)
def test_upload_returns_the_text_and_keeps_it(
    client, guard, data, content_type, expected
):
    response = upload(client, data, content_type)

    assert response.status_code == 201, response.text
    body = response.json()
    for part in expected:
        assert part in body["text"]
    assert body["chars"] == len(body["text"])
    assert body["expires_in_seconds"] == 3600
    assert response.headers["cache-control"] == "no-store"
    guard.assert_called_once_with(body["text"])
    again = client.get(f"{URL}/{body['cv_id']}")
    assert again.json()["text"] == body["text"]
    assert again.headers["cache-control"] == "no-store"


@pytest.mark.parametrize(
    "data, content_type, status, code",
    [
        (b"%PDF-1.4\n garbage", PDF, 422, "CV_UNREADABLE"),
        (b"PK\x03\x04 garbage", DOCX, 422, "CV_UNREADABLE"),
        (make_pdf(""), PDF, 422, "CV_NO_TEXT"),
        (make_pdf(*[LINE] * 21), PDF, 422, "CV_TOO_LONG"),
        (encrypted_pdf(), PDF, 422, "CV_ENCRYPTED"),
        (b"plain text " * 20, "text/plain", 415, "CV_UNSUPPORTED_TYPE"),
        (b"plain text " * 20, PDF, 415, "CV_UNSUPPORTED_TYPE"),
        (make_pdf(LINE), DOCX, 415, "CV_UNSUPPORTED_TYPE"),
    ],
)
def test_refused_files(client, guard, data, content_type, status, code):
    assert_error(upload(client, data, content_type), status, code)

    guard.assert_not_called()
    assert not cv_store._entries


@pytest.mark.parametrize("size", [5 * 1024 * 1024 + 1, 6 * 1024 * 1024])
def test_oversized_file_is_rejected_before_parsing(client, monkeypatch, size):
    run = Mock()
    monkeypatch.setattr(cv_parser.subprocess, "run", run)

    response = upload(client, b"%PDF-" + b"x" * (size - 5))

    assert_error(response, 413, "PAYLOAD_TOO_LARGE")
    run.assert_not_called()


def test_upload_is_never_spooled_to_disk(client, monkeypatch):
    rollover = Mock(side_effect=AssertionError("written to disk"))
    monkeypatch.setattr(SpooledTemporaryFile, "rollover", rollover)
    padded = make_pdf(LINE) + b"\n%" + b"x" * (3 * 1024 * 1024)

    assert upload(client, padded).status_code == 201
    rollover.assert_not_called()


def test_other_paths_keep_the_small_body_limit(client):
    response = client.post("/jobs/", content=b"x" * (2 * 1024 * 1024))

    assert_error(response, 413, "PAYLOAD_TOO_LARGE")


@pytest.mark.parametrize(
    "kwargs",
    [
        {"json": {"file": "x"}},
        {"files": {"other": ("cv.pdf", b"x", PDF)}},
        {"files": [("file", ("a.pdf", b"x", PDF)), ("file", ("b.pdf", b"x", PDF))]},
        {"content": b"x", "headers": {"Content-Type": "multipart/form-data"}},
    ],
)
def test_a_request_without_exactly_one_file_is_422(client, kwargs):
    assert_error(client.post(URL, **kwargs), 422, "INVALID_REQUEST")


def test_injection_is_rejected_and_not_stored(client, guard):
    guard.return_value = True

    assert_error(upload(client, make_pdf(LINE)), 400, "PROMPT_INJECTION")
    assert not cv_store._entries


def test_guard_failure_stores_nothing(client, guard):
    guard.side_effect = RuntimeError("down")

    assert_error(upload(client, make_pdf(LINE)), 500, "INTERNAL_ERROR")
    assert not cv_store._entries


def test_spent_budget_makes_no_guard_call(client, guard, monkeypatch):
    monkeypatch.setenv("DAILY_TOKEN_BUDGET", "0")

    assert_error(upload(client, make_pdf(LINE)), 503, "DAILY_BUDGET_REACHED")
    guard.assert_not_called()


def test_cv_can_be_deleted(client):
    cv_id = upload(client, make_pdf(LINE)).json()["cv_id"]

    for _ in range(2):
        assert client.delete(f"{URL}/{cv_id}").status_code == 204
    assert_error(client.get(f"{URL}/{cv_id}"), 404, "CV_NOT_FOUND")


def test_cv_expires_and_the_oldest_is_dropped_when_full(monkeypatch):
    now = [0.0]
    monkeypatch.setattr(store_module, "clock", lambda: now[0])
    monkeypatch.setattr(store_module, "MAX_ENTRIES", 2)
    first, second, third = (cv_store.put(text, "me") for text in "abc")

    assert cv_store.get(first, "me") is None
    now[0] = 3599
    assert cv_store.get(second, "me") == ("b", 1)
    now[0] = 3600
    cv_store.purge()
    assert not cv_store._entries
    assert cv_store.get(third, "me") is None


def test_upload_is_rate_limited_apart_from_analysis(monkeypatch, guard):
    monkeypatch.setenv("RATE_LIMIT_PER_MINUTE", "1")
    app = create_app()
    app.dependency_overrides[get_cv_service] = lambda: CvService(
        guard, cv_store, parser=Mock(return_value="text")
    )
    client = TestClient(app)

    assert upload(client, b"x").status_code == 201
    assert_error(upload(client, b"x"), 429, "RATE_LIMITED")
    assert client.post("/jobs/", json={}).status_code == 422


@pytest.mark.parametrize(
    "origin, status",
    [
        ("https://evil.example", 403),
        ("null", 403),
        ("http://allowed.test", 201),
        ("chrome-extension://abcdef", 201),
        ("http://testserver", 201),
    ],
)
def test_other_web_pages_may_not_upload(client, guard, origin, status):
    response = upload(client, make_pdf(LINE), headers={"Origin": origin})

    assert response.status_code == status
    assert guard.called == (status == 201)


def test_allowed_origin_may_delete(client):
    response = client.options(
        f"{URL}/abc",
        headers={
            "Origin": "http://allowed.test",
            "Access-Control-Request-Method": "DELETE",
        },
    )

    assert response.status_code == 200


def test_neither_the_cv_nor_its_id_is_logged(client, caplog):
    caplog.set_level(logging.DEBUG)
    cv_id = upload(client, make_pdf(LINE)).json()["cv_id"]
    access = logging.getLogger("uvicorn.access")
    access.warning('%s - "%s %s HTTP/%s" %d', "c", "GET", f"{URL}/{cv_id}", "1.1", 200)

    lines = [JsonFormatter().format(r) for r in caplog.records]
    # the test client logs its own request lines, which a server does not have
    lines = [line for line in lines if '"logger": "httpx' not in line]
    assert any(f"{URL}/***" in line for line in lines)
    assert not any(LINE in line or cv_id in line for line in lines)


def test_slow_parsing_is_stopped(monkeypatch):
    monkeypatch.setattr(cv_parser, "PARSE_TIMEOUT_SECONDS", 0.001)

    with pytest.raises(CvError) as exc:
        cv_parser.parse_cv(make_pdf(LINE), PDF, 60_000)

    assert exc.value.code == "CV_TOO_COMPLEX"


def test_a_crashed_parser_is_reported(monkeypatch):
    monkeypatch.setattr(
        cv_parser.subprocess, "run", Mock(return_value=Mock(stdout=b""))
    )

    with pytest.raises(CvError) as exc:
        cv_parser.parse_cv(make_pdf(LINE), PDF, 60_000)

    assert exc.value.code == "CV_TOO_COMPLEX"


def test_no_free_parser_is_503(monkeypatch):
    monkeypatch.setattr(cv_parser, "_slots", Mock(acquire=Mock(return_value=False)))

    with pytest.raises(CvError) as exc:
        cv_parser.parse_cv(make_pdf(LINE), PDF, 60_000)

    assert exc.value.status_code == 503


# the extraction itself runs in a child process, so it is also tested directly


def reason(data, kind="pdf", max_pages=20, max_chars=60_000):
    with pytest.raises(cv_extract.ExtractionError) as exc:
        cv_extract.extract(data, kind, max_pages, max_chars)
    return exc.value.reason


def test_extraction_limits_and_failures():
    assert LINE in cv_extract.extract(make_pdf(LINE), "pdf", 1, 100)
    assert LINE in cv_extract.extract(make_docx(), "docx", 1, 200)
    assert reason(make_pdf(LINE, LINE), max_pages=1) == "too_many_pages"
    assert reason(make_pdf(LINE), max_chars=54) == "too_long"
    assert reason(make_pdf(LINE * 9), max_chars=54) == "too_long"
    assert reason(make_pdf("")) == "no_text"
    assert reason(make_docx(""), "docx") == "no_text"
    assert reason(encrypted_pdf()) == "encrypted"
    assert reason(b"%PDF-1.4 garbage") == "unreadable"


def test_docx_that_unpacks_too_far_is_refused():
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w", zipfile.ZIP_DEFLATED) as archive:
        archive.writestr("word/document.xml", b" " * (31 * 1024 * 1024))

    assert reason(buffer.getvalue(), "docx") == "too_complex"


def test_text_is_normalised():
    raw = "  o\ufb01ce\u200b\x00\t\t  work \r\n\n\n\nnext\x0cpage  "

    assert cv_extract.normalize(raw) == "ofice work\n\nnext\npage"
