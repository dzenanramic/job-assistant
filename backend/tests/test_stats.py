"""Request ids, token accounting and GET /stats (BE-010). Providers are fakes."""

import json
import logging
from datetime import datetime, timezone
from types import SimpleNamespace
from unittest.mock import Mock
from uuid import UUID, uuid4

import pytest

from job_assistant import budget as budget_module
from job_assistant.api.v1.analyze import get_analysis_service
from job_assistant.clients import deepseek_client, jev_client
from job_assistant.logs import JsonFormatter
from job_assistant.main import app

PAYLOAD = {
    "text": "We need a Python developer.",
    "cv_text": "I have written Python services for the last five years.",
}
SKILLS = '{"skills": ["Python"], "requirements": []}'
COMPARISON = '{"score": 70, "strengths": ["Python"], "suggestions": ["Add a project"]}'
TOKEN = "stats-test-token"
AUTH = {"Authorization": f"Bearer {TOKEN}"}


@pytest.fixture
def logs(caplog):
    caplog.set_level(logging.DEBUG, logger="job_assistant")
    return caplog


@pytest.fixture
def providers(monkeypatch):
    """The real service and clients against fake provider SDK clients."""

    def create(**kwargs):
        system = kwargs["messages"][0]["content"]
        reply = COMPARISON if '"score"' in system else SKILLS
        return SimpleNamespace(
            choices=[SimpleNamespace(message=SimpleNamespace(content=reply))],
            usage=SimpleNamespace(
                prompt_tokens=100, completion_tokens=20, total_tokens=120
            ),
        )

    def system_one(state, questions):
        return SimpleNamespace(
            answers={name: SimpleNamespace(noul=0.0) for name in questions}
        )

    deepseek = SimpleNamespace(
        chat=SimpleNamespace(completions=SimpleNamespace(create=create))
    )
    monkeypatch.setattr(deepseek_client, "_client", lambda: deepseek)
    monkeypatch.setattr(
        jev_client, "_client", lambda: SimpleNamespace(system_one=system_one)
    )


def lines(logs):
    return [json.loads(JsonFormatter().format(record)) for record in logs.records]


def test_all_lines_of_a_request_share_the_response_header_id(client, providers, logs):
    response = client.post("/jobs/", json=PAYLOAD)

    assert response.status_code == 200
    request_id = response.headers["x-request-id"]
    UUID(request_id)
    ours = [line for line in lines(logs) if line["logger"].startswith("job_assistant")]
    # includes the guard and extraction calls, which run in other threads
    assert [line["message"] for line in ours].count("injection check finished") == 2
    assert [line["message"] for line in ours].count("DeepSeek call finished") == 3
    assert {line.get("requestId") for line in ours} == {request_id}


def test_each_request_gets_its_own_id_and_an_incoming_uuid_is_kept(client):
    first = client.get("/health").headers["x-request-id"]
    assert client.get("/health").headers["x-request-id"] != first

    mine = str(uuid4())
    response = client.get("/nowhere", headers={"X-Request-ID": mine})

    assert response.headers["x-request-id"] == mine
    assert response.json()["error"]["requestId"] == mine


def test_free_text_is_not_taken_as_an_id(client, logs):
    response = client.get("/nowhere", headers={"X-Request-ID": "my secret CV"})

    UUID(response.headers["x-request-id"])
    assert "my secret CV" not in "".join(json.dumps(line) for line in lines(logs))


def test_request_line_sums_tokens_and_latencies(client, providers, logs):
    client.post("/jobs/", json=PAYLOAD)

    (line,) = [line for line in lines(logs) if line["message"] == "request finished"]
    assert line["prompt_tokens"] == 300
    assert line["completion_tokens"] == 60
    assert line["total_tokens"] == 360
    assert line["guard_latency_ms"] >= 0
    assert line["model_latency_ms"] >= 0
    assert line["status"] == 200


def test_stats_is_off_without_a_token(client, monkeypatch):
    monkeypatch.delenv("STATS_TOKEN", raising=False)
    assert client.get("/stats", headers=AUTH).status_code == 404
    monkeypatch.setenv("STATS_TOKEN", "")
    assert client.get("/stats", headers={"Authorization": "Bearer "}).status_code == 404


@pytest.mark.parametrize(
    "header", [b"", b"Bearer wrong", b"Basic stats-test-token", b"Bearer \xe9"]
)
def test_stats_needs_the_token(client, monkeypatch, header):
    monkeypatch.setenv("STATS_TOKEN", TOKEN)

    response = client.get("/stats", headers={"Authorization": header})

    assert response.status_code == 401


def test_stats_reports_today_and_resets_at_midnight_utc(client, providers, monkeypatch):
    monkeypatch.setenv("STATS_TOKEN", TOKEN)
    now = datetime(2026, 3, 1, 23, 59, tzinfo=timezone.utc)
    monkeypatch.setattr(budget_module, "now", lambda: now)

    assert client.post("/jobs/", json=PAYLOAD).status_code == 200
    assert client.post("/jobs/", json={}).status_code == 422
    client.get("/health")

    assert client.get("/stats", headers=AUTH).json() == {
        "date": "2026-03-01",
        "requests": 2,
        "errors": 1,
        "error_rate": 0.5,
        "prompt_tokens": 300,
        "completion_tokens": 60,
        "total_tokens": 360,
        "estimated_cost_usd": 0.000162,  # 300 * 0.3 + 60 * 1.2, per million
        "daily_token_budget": 1_000_000_000,
    }

    now = datetime(2026, 3, 2, tzinfo=timezone.utc)
    today = client.get("/stats", headers=AUTH).json()
    assert today["date"] == "2026-03-02"
    assert today["requests"] == today["total_tokens"] == today["error_rate"] == 0


def test_unhandled_error_is_counted_and_has_the_header(client, monkeypatch):
    monkeypatch.setenv("STATS_TOKEN", TOKEN)
    service = Mock()
    service.analyze.side_effect = RuntimeError("boom")
    app.dependency_overrides[get_analysis_service] = lambda: service

    response = client.post("/jobs/", json=PAYLOAD)

    assert response.status_code == 500
    assert response.headers["x-request-id"] == response.json()["error"]["requestId"]
    assert client.get("/stats", headers=AUTH).json()["errors"] == 1
