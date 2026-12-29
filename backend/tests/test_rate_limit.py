"""Rate limits and the daily token budget (BE-005). Providers are fakes, so no network."""

import json
from datetime import datetime, timezone
from types import SimpleNamespace
from unittest.mock import Mock
from uuid import UUID

import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError

from job_assistant import budget as budget_module
from job_assistant.api import rate_limit
from job_assistant.api.security import SECURITY_HEADERS
from job_assistant.api.v1.analyze import get_analysis_service
from job_assistant.clients import deepseek_client
from job_assistant.config import LimitSettings
from job_assistant.main import create_app
from job_assistant.services.analyzer import AnalysisService

PAYLOAD = {
    "text": "We need a Python developer.",
    "cv_text": "I have written Python services for the last five years.",
}
ORIGIN = {"Origin": "http://allowed.test"}
SKILLS = '{"skills": ["Python"], "requirements": []}'
REPLY = '{"score": 1, "strengths": ["a"], "suggestions": ["b"]}'
COMPARISON = (
    '{"score": 70, "strengths": ["Python"], "suggestions": ["Add a FastAPI project"]}'
)


@pytest.fixture
def time(monkeypatch):
    """A clock for the rate limiter that only moves when a test moves it."""
    now = SimpleNamespace(value=1000.0)
    monkeypatch.setattr(rate_limit, "clock", lambda: now.value)
    return now


def make_app(monkeypatch, service=None, **env):
    for name, value in env.items():
        monkeypatch.setenv(name.upper(), str(value))
    app = create_app()
    service = service or AnalysisService(
        guard=Mock(return_value=False), analyzer=Mock(return_value=REPLY)
    )
    app.dependency_overrides[get_analysis_service] = lambda: service
    return app


def post(client, **kwargs):
    return client.post("/jobs/", json=PAYLOAD, **kwargs)


def assert_error(response, status, code):
    assert response.status_code == status
    error = response.json()["error"]
    assert set(error) == {"code", "message", "requestId"}
    assert error["code"] == code
    UUID(error["requestId"])
    assert response.headers["access-control-allow-origin"] == ORIGIN["Origin"]
    assert (
        response.headers["access-control-expose-headers"] == "Retry-After, X-Request-ID"
    )
    for name, value in SECURITY_HEADERS.items():
        assert response.headers[name] == value


def test_per_minute_limit(monkeypatch, time):
    service = Mock()
    service.analyze.return_value = json.loads(REPLY)
    client = TestClient(make_app(monkeypatch, service, rate_limit_per_minute=2))

    assert post(client).status_code == 200
    time.value += 10
    assert post(client).status_code == 200
    time.value += 5
    response = post(client, headers=ORIGIN)

    assert_error(response, 429, "RATE_LIMITED")
    assert response.headers["retry-after"] == "45"
    assert service.analyze.call_count == 2
    time.value += 45
    assert post(client).status_code == 200


def test_daily_limit_applies_however_requests_are_spaced(monkeypatch, time):
    client = TestClient(make_app(monkeypatch, rate_limit_per_day=3))

    for _ in range(3):
        assert post(client).status_code == 200
        time.value += 3600
    response = post(client, headers=ORIGIN)

    assert_error(response, 429, "RATE_LIMITED")
    assert response.headers["retry-after"] == str(86_400 - 3 * 3600)
    time.value += 86_400 - 3 * 3600
    assert post(client).status_code == 200


def test_limits_are_per_client_ip(monkeypatch, time):
    app = make_app(monkeypatch, rate_limit_per_minute=1)
    first = TestClient(app, client=("10.0.0.1", 1))
    second = TestClient(app, client=("10.0.0.2", 1))

    assert post(first).status_code == 200
    assert post(second).status_code == 200
    assert post(first).status_code == 429


def test_only_analysis_requests_are_counted(monkeypatch, time):
    client = TestClient(make_app(monkeypatch, rate_limit_per_minute=1))

    for _ in range(3):
        assert client.get("/health").status_code == 200
        assert client.options("/jobs/").status_code == 405
    # the redirect from /jobs counts once, as the request it leads to
    assert client.post("/jobs", json=PAYLOAD).status_code == 200
    assert post(client).status_code == 429


def test_default_limits(monkeypatch):
    for name in LimitSettings.model_fields:
        monkeypatch.delenv(name.upper(), raising=False)

    limits = LimitSettings(_env_file=None)

    assert limits.rate_limit_per_minute == 20
    assert limits.rate_limit_per_day == 200
    assert limits.daily_token_budget == 2_000_000


@pytest.mark.parametrize(
    "name, value",
    [
        ("rate_limit_per_minute", 0),
        ("rate_limit_per_day", 0),
        ("daily_token_budget", -1),
    ],
)
def test_nonsense_limits_are_refused(name, value):
    with pytest.raises(ValidationError):
        LimitSettings(_env_file=None, **{name: value})


def use_model(monkeypatch, *replies, tokens=100, concrete=True):
    """The real analyzer against a fake DeepSeek client reporting token usage."""
    create = Mock(
        side_effect=[
            SimpleNamespace(
                choices=[SimpleNamespace(message=SimpleNamespace(content=reply))],
                usage=SimpleNamespace(total_tokens=tokens),
            )
            for reply in replies
        ]
    )
    fake = SimpleNamespace(
        chat=SimpleNamespace(completions=SimpleNamespace(create=create))
    )
    monkeypatch.setattr(deepseek_client, "_client", lambda: fake)
    monkeypatch.setattr(
        deepseek_client, "are_suggestions_concrete", lambda *a: concrete
    )
    guard = Mock(return_value=False)
    return create, guard, AnalysisService(guard, deepseek_client.ai_response)


def test_spent_budget_stops_all_provider_calls(monkeypatch):
    create, guard, service = use_model(monkeypatch, SKILLS, SKILLS, COMPARISON)
    client = TestClient(make_app(monkeypatch, service, daily_token_budget=300))

    assert post(client).status_code == 200
    response = post(client, headers=ORIGIN)

    assert_error(response, 503, "DAILY_BUDGET_REACHED")
    assert "daily budget" in response.json()["error"]["message"]
    assert 0 < int(response.headers["retry-after"]) <= 86_401
    assert create.call_count == 3
    assert guard.call_count == 2  # both from the first request


# each budget runs out on the last reply; the two extractions run at once
@pytest.mark.parametrize(
    "replies, limit",
    [((SKILLS, SKILLS), 200), ((SKILLS, SKILLS, "not json"), 300)],
    ids=["next step", "corrective retry"],
)
def test_budget_spent_mid_request_stops_the_next_call(monkeypatch, replies, limit):
    create, _, service = use_model(monkeypatch, *replies)
    client = TestClient(make_app(monkeypatch, service, daily_token_budget=limit))

    assert_error(post(client, headers=ORIGIN), 503, "DAILY_BUDGET_REACHED")
    assert create.call_count == len(replies)


def test_finished_analysis_is_kept_when_only_the_rewrite_is_unaffordable(monkeypatch):
    create, _, service = use_model(
        monkeypatch, SKILLS, SKILLS, COMPARISON, concrete=False
    )
    client = TestClient(make_app(monkeypatch, service, daily_token_budget=300))

    response = post(client)

    assert response.status_code == 200
    assert response.json()["suggestions"] == ["Add a FastAPI project"]
    assert create.call_count == 3


def test_budget_resets_at_midnight_utc(monkeypatch):
    now = datetime(2026, 3, 1, 23, 59, 30, tzinfo=timezone.utc)
    monkeypatch.setattr(budget_module, "now", lambda: now)
    create, _, service = use_model(
        monkeypatch, SKILLS, SKILLS, COMPARISON, SKILLS, COMPARISON
    )
    client = TestClient(make_app(monkeypatch, service, daily_token_budget=300))

    assert post(client).status_code == 200
    assert post(client).headers["retry-after"] == "31"

    now = datetime(2026, 3, 2, tzinfo=timezone.utc)
    assert post(client).status_code == 200
    assert create.call_count == 5
