from unittest.mock import Mock

import pytest
from fastapi.testclient import TestClient

from job_assistant.api.v1.analyze import get_analysis_service
from job_assistant.main import app
from job_assistant.services.analyzer import AnalysisService

PAYLOAD = {
    "text": "We need a Python developer.",
    "cvText": "I have written Python services for the last five years.",
}

GOOD_JSON = '{"score": 88, "strengths": ["Python"], "gaps": [], "suggestions": ["Add a FastAPI project"], "flags": []}'


@pytest.fixture
def guard():
    # the guard returns True for an injection
    return Mock(return_value=False)


@pytest.fixture
def analyzer():
    return Mock(return_value=GOOD_JSON)


@pytest.fixture
def client(guard, analyzer):
    """A client whose service uses fakes, so no provider is ever called."""
    app.dependency_overrides[get_analysis_service] = lambda: AnalysisService(
        guard=guard, analyzer=analyzer
    )
    yield TestClient(app)
    app.dependency_overrides.clear()


def test_returns_parsed_analysis(client, analyzer):
    """A clean request returns the parsed model, not raw text."""
    response = client.post("/jobs/", json=PAYLOAD)

    assert response.status_code == 200
    body = response.json()
    assert body["score"] == 88
    assert body["strengths"] == ["Python"]
    analyzer.assert_called_once_with(
        job_desc=PAYLOAD["text"], cv=PAYLOAD["cvText"], language="en"
    )


@pytest.mark.parametrize("unsafe_field", ["cvText", "text"])
def test_injection_is_rejected_with_400(client, guard, analyzer, unsafe_field):
    """A prompt-injection hit must be refused before any paid call."""
    guard.side_effect = lambda text: text == PAYLOAD[unsafe_field]

    response = client.post("/jobs/", json=PAYLOAD)

    assert response.status_code == 400
    error = response.json()["error"]
    assert error["code"] == "PROMPT_INJECTION"
    assert "injection" in error["message"].lower()
    analyzer.assert_not_called()


def test_invalid_payload_is_rejected_with_422(client, guard, analyzer):
    """A missing cvText must be refused by validation, before any work happens."""
    response = client.post("/jobs/", json={"text": "only the job ad"})

    assert response.status_code == 422
    guard.assert_not_called()
    analyzer.assert_not_called()
