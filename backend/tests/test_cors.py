"""CORS allowlist and security headers (BE-006)."""

from unittest.mock import Mock

import pytest
from fastapi.testclient import TestClient

from job_assistant.api.security import SECURITY_HEADERS
from job_assistant.api.v1.analyze import get_analysis_service
from job_assistant.config import CorsSettings
from job_assistant.main import create_app

ALLOWED = "http://allowed.test"  # set in conftest.py
EVIL = "https://evil.example"
BODY = (
    '{"text": "We need a Python developer.",'
    ' "cv_text": "I have written Python services for the last five years."}'
)


def preflight(client, origin, headers="content-type", method="POST"):
    return client.options(
        "/jobs/",
        headers={
            "Origin": origin,
            "Access-Control-Request-Method": method,
            "Access-Control-Request-Headers": headers,
        },
    )


@pytest.fixture
def client():
    return TestClient(create_app())


@pytest.mark.parametrize("origin", [EVIL, "null", "chrome-extension://abcdef"])
def test_unlisted_origin_gets_no_allow_origin_header(client, origin):
    for response in (
        client.get("/health", headers={"Origin": origin}),
        client.post("/jobs/", json={}, headers={"Origin": origin}),
        preflight(client, origin),
    ):
        assert "access-control-allow-origin" not in response.headers


def test_allowed_origin_can_call_the_api_without_credentials(client):
    for response in (
        client.get("/health", headers={"Origin": ALLOWED}),
        preflight(client, ALLOWED),
    ):
        assert response.status_code == 200
        assert response.headers["access-control-allow-origin"] == ALLOWED
        assert "access-control-allow-credentials" not in response.headers


@pytest.mark.parametrize(
    "kwargs", [{"method": "PUT"}, {"headers": "content-type,x-other"}]
)
def test_preflight_rejects_other_methods_and_headers(client, kwargs):
    assert preflight(client, ALLOWED, **kwargs).status_code == 400


def test_no_origin_is_allowed_by_default(monkeypatch):
    monkeypatch.delenv("ALLOWED_ORIGINS")
    monkeypatch.setitem(CorsSettings.model_config, "env_file", None)
    client = TestClient(create_app())

    response = client.get("/health", headers={"Origin": ALLOWED})

    assert response.status_code == 200
    assert "access-control-allow-origin" not in response.headers


@pytest.mark.parametrize("content_type", ["text/plain", None])
def test_body_that_skips_preflight_never_reaches_the_analyzer(content_type):
    """A browser sends these cross-origin without asking first."""
    app = create_app()
    service = Mock()
    app.dependency_overrides[get_analysis_service] = lambda: service
    headers = {"Origin": EVIL}
    if content_type:
        headers["Content-Type"] = content_type

    response = TestClient(app).post("/jobs/", content=BODY, headers=headers)

    assert response.status_code == 422
    service.analyze.assert_not_called()


@pytest.mark.parametrize(
    "method, path",
    [("GET", "/health"), ("GET", "/nope"), ("POST", "/jobs/"), ("OPTIONS", "/jobs/")],
)
def test_responses_carry_security_headers(client, method, path):
    response = client.request(method, path)

    for name, value in SECURITY_HEADERS.items():
        assert response.headers[name] == value
