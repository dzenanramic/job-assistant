"""Request validation and size limits (BE-004). Providers are mocks, so no network."""

import json
from unittest.mock import Mock

import pytest

from job_assistant.clients import deepseek_client, jev_client
from job_assistant.config import MAX_BODY_BYTES
from job_assistant.services.analyzer import MAX_INPUT_CHARS

TEXT = "We need a Python developer."
CV = "I have written Python services for the last five years."
PAYLOAD = {"text": TEXT, "cvText": CV}


@pytest.fixture
def providers(monkeypatch):
    """The real service and clients, with only the provider SDKs replaced."""
    deepseek, typesafe = Mock(), Mock()
    monkeypatch.setattr(deepseek_client, "_client", deepseek)
    monkeypatch.setattr(jev_client, "_client", typesafe)
    return deepseek, typesafe


def assert_rejected(response, providers, status, code, *mentions):
    assert response.status_code == status
    error = response.json()["error"]
    assert error["code"] == code
    for text in mentions:
        assert text in error["message"]
    for provider in providers:
        provider.assert_not_called()


@pytest.mark.parametrize(
    "body, field",
    [
        ({"text": "", "cvText": CV}, "text"),
        ({"text": TEXT, "cvText": ""}, "cvText"),
        ({"text": " " * 100, "cvText": CV}, "text"),
        ({"text": TEXT, "cvText": "\n\t " * 100}, "cvText"),
        ({"text": "  short  " + " " * 50, "cvText": CV}, "text"),
        ({"text": "x" * 19, "cvText": CV}, "text"),
        ({"text": TEXT, "cv_text": "x" * 49}, "cv_text"),
        ({"text": "x" * 60_001, "cvText": CV}, "60000"),
        ({"text": TEXT, "cvText": "x" * 60_001}, "60000"),
        ({**PAYLOAD, "admin": True}, "admin"),
        ({**PAYLOAD, "cv_text": CV}, "cvText"),
    ],
)
def test_invalid_body_is_422(client, providers, body, field):
    response = client.post("/jobs/", json=body)

    assert_rejected(response, providers, 422, "INVALID_REQUEST", field)


def test_5_mb_text_is_413(client, providers):
    body = {"text": "x" * 5_000_000, "cvText": CV}

    response = client.post(
        "/jobs/", json=body, headers={"Origin": "http://allowed.test"}
    )

    assert_rejected(
        response, providers, 413, "PAYLOAD_TOO_LARGE", f"{MAX_BODY_BYTES:,} bytes"
    )
    assert response.headers["access-control-allow-origin"] == "http://allowed.test"


def test_oversized_body_without_content_length_is_413(client, providers):
    chunks = (b"x" * 65_536 for _ in range(80))

    response = client.post(
        "/jobs/", content=chunks, headers={"Content-Type": "application/json"}
    )

    assert "content-length" not in response.request.headers
    assert_rejected(response, providers, 413, "PAYLOAD_TOO_LARGE")


def test_inputs_over_the_combined_budget_are_413(client, providers):
    body = {"text": "x" * 60_000, "cvText": "y" * (MAX_INPUT_CHARS - 60_000 + 1)}

    response = client.post("/jobs/", json=body)

    assert_rejected(response, providers, 413, "PAYLOAD_TOO_LARGE", "cv_text", "100,000")


@pytest.mark.parametrize(
    "body",
    [
        PAYLOAD,
        {"text": TEXT, "cv_text": CV},
        {"text": "x" * 20, "cvText": "y" * 50},
        {"text": "x" * 60_000, "cvText": "y" * (MAX_INPUT_CHARS - 60_000)},
    ],
)
def test_accepted_bodies_reach_the_analyzer(client, monkeypatch, body):
    analyzer = Mock(
        return_value=json.dumps({"score": 50, "strengths": ["a"], "suggestions": ["b"]})
    )
    monkeypatch.setattr(
        "job_assistant.api.v1.analyze.looks_like_injection", lambda text: False
    )
    monkeypatch.setattr("job_assistant.api.v1.analyze.ai_response", analyzer)

    response = client.post("/jobs/", json=body)

    assert response.status_code == 200
    analyzer.assert_called_once_with(
        job_desc=body["text"],
        cv=body.get("cv_text", body.get("cvText")),
        language="en",
    )
