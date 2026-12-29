"""Logging (BE-003). Both providers are stubbed, so nothing uses the network."""

import json
import logging
import sys
from types import SimpleNamespace
from unittest.mock import Mock

import pytest
from fastapi.testclient import TestClient

from job_assistant.api.v1.analyze import get_analysis_service
from job_assistant.clients import deepseek_client, jev_client
from job_assistant.logs import JsonFormatter
from job_assistant.main import app, create_app
from job_assistant.services.analyzer import AnalysisService

CV = "CV-MARKER-7f3a: I have written Python services for the last five years."
JOB = "JOB-MARKER-91bd: we need a Python developer."
OUTPUT = "OUTPUT-MARKER-c04e"
KEY = "KEY-MARKER-55aa"
MARKERS = ("CV-MARKER", "JOB-MARKER", "OUTPUT-MARKER", "KEY-MARKER")

PAYLOAD = {"text": JOB, "cv_text": CV}
SKILLS = json.dumps({"skills": [OUTPUT], "requirements": []})
COMPARISON = json.dumps({"score": 70, "strengths": ["Python"], "suggestions": [OUTPUT]})


@pytest.fixture
def logs(caplog):
    """Everything this application logs, down to DEBUG."""
    caplog.set_level(logging.DEBUG, logger="job_assistant")
    return caplog


def use_providers(monkeypatch, *replies, score=0.0, judge_error=None):
    """Run the real clients and service against fake provider SDK clients."""
    create = Mock(
        side_effect=[
            reply
            if isinstance(reply, Exception)
            else SimpleNamespace(
                choices=[SimpleNamespace(message=SimpleNamespace(content=reply))],
                usage=SimpleNamespace(total_tokens=123),
            )
            for reply in replies
        ]
    )
    deepseek = SimpleNamespace(
        chat=SimpleNamespace(completions=SimpleNamespace(create=create))
    )

    def system_one(state, questions):
        if "are_suggestions_generic" in questions and judge_error:
            raise judge_error
        answer = SimpleNamespace(noul=score)
        return SimpleNamespace(answers={name: answer for name in questions})

    monkeypatch.setenv("DEEPSEEK_API_KEY", KEY)
    monkeypatch.setenv("TYPESAFE_API_KEY", KEY)
    monkeypatch.setattr(deepseek_client, "_client", lambda: deepseek)
    monkeypatch.setattr(
        jev_client, "_client", lambda: SimpleNamespace(system_one=system_one)
    )


def assert_no_content(logs):
    assert logs.records
    for record in logs.records:
        written = JsonFormatter().format(record) + repr(record.__dict__)
        for marker in MARKERS:
            assert marker not in written


def entries(logs, message):
    lines = [json.loads(JsonFormatter().format(record)) for record in logs.records]
    return [line for line in lines if line["message"] == message]


def test_successful_analysis_logs_metadata_only(client, monkeypatch, logs):
    use_providers(monkeypatch, SKILLS, SKILLS, COMPARISON)

    assert client.post("/jobs/", json=PAYLOAD).status_code == 200

    assert_no_content(logs)
    calls = entries(logs, "DeepSeek call finished")
    assert len(calls) == 3
    assert calls[0]["model"] == "deepseek-flash"
    assert calls[0]["total_tokens"] == 123
    assert calls[0]["latency_ms"] >= 0
    (analysis,) = entries(logs, "analysis finished")
    assert analysis["cv_chars"] == len(CV)
    assert analysis["job_chars"] == len(JOB)
    assert analysis["outcome"] == "success"
    assert analysis["level"] == "INFO"
    assert analysis["timestamp"].endswith("+00:00")


@pytest.mark.parametrize(
    "replies, options, status",
    [
        ((), {"score": 0.9}, 400),
        ((SKILLS, SKILLS, OUTPUT, OUTPUT), {}, 502),
        # one for each of the two extractions, which run at once
        ((RuntimeError(f"{CV} {JOB} {OUTPUT} {KEY}"),) * 2, {}, 500),
        ((SKILLS, SKILLS, COMPARISON), {"judge_error": RuntimeError(CV)}, 200),
    ],
)
def test_failures_log_no_content(client, monkeypatch, logs, replies, options, status):
    use_providers(monkeypatch, *replies, **options)

    assert client.post("/jobs/", json=PAYLOAD).status_code == status

    assert_no_content(logs)


def test_rejected_body_is_not_logged(client, logs):
    assert client.post("/jobs/", json={"text": CV}).status_code == 422

    assert_no_content(logs)


def test_error_line_has_the_response_request_id(client, logs):
    analyzer = Mock(return_value="not json")
    service = AnalysisService(guard=Mock(return_value=False), analyzer=analyzer)
    app.dependency_overrides[get_analysis_service] = lambda: service

    body = client.post("/jobs/", json=PAYLOAD).json()

    request_id = body["error"]["requestId"]
    assert request_id in [
        json.loads(JsonFormatter().format(r)).get("requestId") for r in logs.records
    ]


def test_exception_messages_are_not_formatted():
    try:
        raise RuntimeError(CV)
    except RuntimeError:
        record = logging.LogRecord(
            "uvicorn.error", logging.ERROR, __file__, 1, "failed", (), sys.exc_info()
        )

    line = JsonFormatter().format(record)

    assert json.loads(line)["exception"] == "RuntimeError"
    assert "test_exception_messages_are_not_formatted" in line
    # the frames show the source line `raise RuntimeError(CV)`, not the value
    assert "CV-MARKER" not in line


def test_startup_and_shutdown_are_logged(logs, monkeypatch):
    monkeypatch.setenv("DEEPSEEK_API_KEY", "fake-deepseek")
    monkeypatch.setenv("TYPESAFE_API_KEY", "fake-typesafe")
    with TestClient(create_app()):
        assert entries(logs, "application started")
        assert not entries(logs, "application stopped")
        config = entries(logs, "application started")[0]["config"]
        assert config["deepseek_api_key"] == "**********"
        assert config["typesafe_api_key"] == "**********"
        assert config["deepseek_model"] == "deepseek-flash"

    assert entries(logs, "application stopped")


def test_log_level_applies_to_this_application_only(monkeypatch):
    package = logging.getLogger("job_assistant")
    before = {
        name: logging.getLogger(name).getEffectiveLevel()
        for name in ("", "openai", "httpx2", "typesafe_sdk")
    }
    previous = package.level
    monkeypatch.setenv("LOG_LEVEL", "DEBUG")
    try:
        create_app()

        assert package.level == logging.DEBUG
        for name, level in before.items():
            assert logging.getLogger(name).getEffectiveLevel() == level
    finally:
        package.setLevel(previous)
