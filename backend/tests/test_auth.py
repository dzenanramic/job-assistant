"""Anonymous session tokens (MOB-004). Providers are fakes, so no network."""

import json
import logging
from unittest.mock import Mock

import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError

from job_assistant import auth, budget as budget_module
from job_assistant.api.v1.analyze import get_analysis_service
from job_assistant.api.v1.cv import get_cv_service
from job_assistant.config import AuthSettings
from job_assistant.cv_store import cv_store
from job_assistant.main import create_app
from job_assistant.request_context import caller
from job_assistant.services.analyzer import AnalysisService
from job_assistant.startup import ConfigurationError, active_configuration

SESSION = "/api/v1/session"
CV = "I have written Python services for the last five years."
PAYLOAD = {"text": "We need a Python developer.", "cv_text": CV}
REPLY = '{"score": 1, "strengths": ["a"], "suggestions": ["b"]}'
KEY = "k" * 32


@pytest.fixture
def now(monkeypatch):
    """A clock for token expiry that only moves when a test moves it."""
    value = [1_000_000.0]
    monkeypatch.setattr(auth, "clock", lambda: value[0])
    return value


@pytest.fixture
def analyzer():
    return Mock(return_value=REPLY)


def make_app(analyzer, service=None):
    app = create_app()
    service = service or AnalysisService(Mock(return_value=False), analyzer)
    app.dependency_overrides[get_analysis_service] = lambda: service
    return app


def anonymous(app, **kwargs):
    client = TestClient(app, **kwargs)
    del client.headers["Authorization"]
    return client


def bearer(token):
    return {"Authorization": f"Bearer {token}"}


def get_token(client, previous=None):
    response = client.post(SESSION, headers=bearer(previous) if previous else {})
    assert response.status_code == 201
    assert response.headers["cache-control"] == "no-store"
    return response.json()["token"]


def analyse(client, token, body=PAYLOAD):
    return client.post("/api/v1/jobs/", json=body, headers=bearer(token))


def assert_unauthorized(response):
    assert response.status_code == 401
    assert response.json()["error"]["code"] == "UNAUTHORIZED"
    assert response.headers["www-authenticate"] == "Bearer"


def every_protected_route():
    """(method, path) of every API route that is not open to everyone."""
    open_routes = {("GET", "/health"), ("GET", "/stats"), ("POST", SESSION)}
    paths = create_app().openapi()["paths"]
    return sorted(
        (method.upper(), path.replace("{cv_id}", "x"))
        for path, operations in paths.items()
        for method in operations
        if (method.upper(), path) not in open_routes
    )


def test_the_list_of_protected_routes_covers_every_paid_endpoint():
    posts = {path for method, path in every_protected_route() if method == "POST"}

    assert posts == {
        "/jobs/",
        "/jobs/tailor",
        "/jobs/cover-letter",
        "/api/v1/jobs/",
        "/api/v1/jobs/tailor",
        "/api/v1/jobs/cover-letter",
        "/api/v1/cv",
        "/api/v1/analyze-url",
    }


@pytest.mark.parametrize("method, path", every_protected_route())
@pytest.mark.parametrize("header", [None, "Bearer ", "Bearer nonsense", "Basic abc"])
def test_protected_routes_refuse_callers_without_a_token(
    analyzer, method, path, header
):
    client = anonymous(make_app(analyzer))
    headers = {"Authorization": header} if header else {}

    assert_unauthorized(client.request(method, path, json={}, headers=headers))
    analyzer.assert_not_called()


def test_a_new_token_opens_the_paid_endpoints(analyzer):
    client = anonymous(make_app(analyzer))

    assert analyse(client, get_token(client)).status_code == 200


@pytest.mark.parametrize(
    "change",
    [
        lambda token: token[:-1] + ("A" if token[-1] != "A" else "B"),
        lambda token: token.replace("v1.", "v2.", 1),
        lambda token: ".".join([*token.split(".")[:3], "9999999999", token[-43:]]),
        lambda token: token + "é",
    ],
)
def test_a_changed_token_is_refused(change):
    token = auth.issue()[0]

    assert auth.verify(token)
    assert auth.verify(change(token)) is None


def test_tokens_expire(analyzer, now):
    client = anonymous(make_app(analyzer))
    token = get_token(client)
    now[0] += AuthSettings().token_ttl_seconds - 1
    assert analyse(client, token).status_code == 200

    now[0] += 1

    assert_unauthorized(analyse(client, token))


def test_renewing_keeps_the_session_for_a_limited_time(analyzer, now):
    client = anonymous(make_app(analyzer))
    first = get_token(client)
    started = now[0]
    token = first
    while now[0] + 80_000 < started + auth.SESSION_MAX_AGE_SECONDS:
        now[0] += 80_000
        token = get_token(client, token)
        assert auth.verify(token).caller == first.split(".")[1]

    assert auth.verify(token).expires <= started + auth.SESSION_MAX_AGE_SECONDS
    now[0] = started + auth.SESSION_MAX_AGE_SECONDS
    assert auth.verify(get_token(client, token)).caller != first.split(".")[1]


def test_an_expired_token_gets_a_new_session(analyzer, now):
    client = anonymous(make_app(analyzer))
    first = get_token(client)
    now[0] += 90_000

    assert get_token(client, first).split(".")[1] != first.split(".")[1]


def test_revoking_rejects_every_token_of_the_session(analyzer, now):
    client = anonymous(make_app(analyzer))
    first = get_token(client)
    now[0] += 10
    renewed = get_token(client, first)
    other = get_token(client)

    assert client.delete(SESSION, headers=bearer(renewed)).status_code == 204

    for token in (first, renewed):
        assert_unauthorized(analyse(client, token))
    assert analyse(client, other).status_code == 200
    assert get_token(client, renewed).split(".")[1] != first.split(".")[1]


def test_without_a_configured_key_tokens_end_with_the_process(monkeypatch):
    token = auth.issue()[0]
    monkeypatch.setattr(auth, "_process_key", b"another process")

    assert auth.verify(token) is None


def test_with_a_key_tokens_and_revocations_survive_a_restart(monkeypatch, tmp_path):
    file = tmp_path / "revoked"
    monkeypatch.setenv("TOKEN_SIGNING_KEY", KEY)
    monkeypatch.setenv("REVOKED_TOKENS_FILE", str(file))
    kept, revoked = auth.issue()[0], auth.issue()[0]
    session = auth.verify(revoked)
    auth.revoke(session)

    # a new process: another random key, nothing in memory
    monkeypatch.setattr(auth, "_process_key", b"another process")
    auth.revocations.clear()

    assert auth.verify(kept)
    assert auth.verify(revoked) is None
    stored = file.read_text()
    for secret in (revoked, session.caller, kept):
        assert secret not in stored


@pytest.mark.parametrize(
    "env, message",
    [
        ({"TOKEN_SIGNING_KEY": KEY}, "REVOKED_TOKENS_FILE is required"),
        (
            {"TOKEN_SIGNING_KEY": "short-secret", "REVOKED_TOKENS_FILE": "x"},
            "TOKEN_SIGNING_KEY",
        ),
        ({"REVOKED_TOKENS_FILE": "/no/such/folder/file"}, "cannot be written"),
    ],
)
def test_startup_refuses_a_bad_token_configuration(monkeypatch, env, message):
    for name, value in env.items():
        monkeypatch.setenv(name, value)

    with pytest.raises(ConfigurationError, match=message) as error:
        active_configuration()

    assert KEY not in str(error.value)
    assert "short-secret" not in str(error.value)


def test_no_default_key_and_an_empty_value_counts_as_unset(monkeypatch):
    monkeypatch.setenv("TOKEN_SIGNING_KEY", "")

    assert AuthSettings().token_signing_key is None
    with pytest.raises(ValidationError):
        AuthSettings(token_signing_key="x" * 31, revoked_tokens_file="f")


def test_the_configured_key_is_masked(monkeypatch, tmp_path):
    monkeypatch.setenv("TOKEN_SIGNING_KEY", KEY)
    monkeypatch.setenv("REVOKED_TOKENS_FILE", str(tmp_path / "revoked"))

    assert KEY not in json.dumps(active_configuration())


def test_tokens_and_session_ids_are_not_logged(analyzer, caplog):
    caplog.set_level(logging.DEBUG)
    client = anonymous(make_app(analyzer))
    token = get_token(client)
    renewed = get_token(client, token)
    analyse(client, renewed)
    analyse(client, "leaked-nonsense")
    client.delete(SESSION, headers=bearer(renewed))
    analyse(client, renewed)

    logged = "\n".join(str(record.__dict__) for record in caplog.records)
    for secret in (token, renewed, token.split(".")[1], "leaked-nonsense"):
        assert secret not in logged


def test_another_web_page_cannot_get_a_token():
    client = anonymous(create_app())

    refused = client.post(SESSION, headers={"Origin": "https://evil.example"})
    allowed = client.post(SESSION, headers={"Origin": "http://allowed.test"})

    assert refused.status_code == 403
    assert allowed.status_code == 201
    assert allowed.headers["access-control-allow-origin"] == "http://allowed.test"


def test_the_preflight_allows_the_authorization_header():
    client = anonymous(create_app())

    response = client.options(
        "/api/v1/jobs/",
        headers={
            "Origin": "http://allowed.test",
            "Access-Control-Request-Method": "POST",
            "Access-Control-Request-Headers": "authorization,content-type",
        },
    )

    assert response.status_code == 200


def test_limits_follow_the_caller_across_addresses(monkeypatch, analyzer):
    monkeypatch.setenv("RATE_LIMIT_PER_MINUTE", "1")
    app = make_app(analyzer)
    here = anonymous(app, client=("10.0.0.1", 1))
    there = anonymous(app, client=("10.0.0.2", 1))
    first, second = get_token(here), get_token(here)

    assert analyse(here, first).status_code == 200
    assert analyse(there, first).status_code == 429
    # another person behind the same address has their own share
    assert analyse(here, second).status_code == 200
    # renewing does not reset the count
    assert analyse(here, get_token(here, first)).status_code == 429


def test_new_tokens_do_not_get_round_the_address_limit(monkeypatch, analyzer):
    monkeypatch.setenv("IP_RATE_LIMIT_PER_MINUTE", "2")
    client = anonymous(make_app(analyzer))

    statuses = [analyse(client, get_token(client)).status_code for _ in range(3)]

    assert statuses == [200, 200, 429]


def test_requests_without_a_token_are_limited_by_address(monkeypatch, analyzer):
    monkeypatch.setenv("RATE_LIMIT_PER_MINUTE", "1")
    client = anonymous(make_app(analyzer))

    assert analyse(client, "junk").status_code == 401
    assert analyse(client, "other junk").status_code == 429


def test_issuing_tokens_is_limited_by_address(monkeypatch):
    monkeypatch.setenv("SESSION_RATE_LIMIT_PER_MINUTE", "2")
    app = create_app()
    client = anonymous(app, client=("10.0.0.1", 1))
    get_token(client, get_token(client))

    response = client.post(SESSION)

    assert response.status_code == 429
    assert response.json()["error"]["code"] == "RATE_LIMITED"
    get_token(anonymous(app, client=("10.0.0.2", 1)))


def test_the_token_budget_is_per_caller(monkeypatch):
    monkeypatch.setenv("CALLER_DAILY_TOKEN_BUDGET", "100")

    def spend(**kwargs):
        # what deepseek_client records, from the request's worker thread
        budget_module.budget.add(100)
        return REPLY

    analyzer = Mock(side_effect=spend)
    client = anonymous(make_app(analyzer))
    first, second = get_token(client), get_token(client)

    assert analyse(client, first).status_code == 200
    refused = analyse(client, first)

    assert refused.status_code == 429
    assert refused.json()["error"]["code"] == "CALLER_BUDGET_REACHED"
    assert int(refused.headers["retry-after"]) > 0
    assert analyse(client, second).status_code == 200
    assert analyzer.call_count == 2
    assert budget_module.budget.snapshot()["total_tokens"] == 200


def test_usage_from_parallel_calls_counts_for_the_caller():
    """The two extractions run on their own threads; they must know the caller."""
    seen = []
    app = create_app()

    class Service:
        def analyze(self, **kwargs):
            from job_assistant.concurrency import run_both

            run_both(lambda _: seen.append(caller.get()), 1, 2)
            return json.loads(REPLY)

    app.dependency_overrides[get_analysis_service] = Service
    client = anonymous(app)
    token = get_token(client)

    assert analyse(client, token).status_code == 200
    assert seen == [token.split(".")[1]] * 2


def test_an_uploaded_cv_is_only_for_the_session_that_sent_it(analyzer):
    app = make_app(analyzer)
    service = Mock()
    app.dependency_overrides[get_cv_service] = lambda: service
    client = anonymous(app)
    owner, other = get_token(client), get_token(client)
    cv_id = cv_store.put(CV, owner.split(".")[1])
    url = f"/api/v1/cv/{cv_id}"
    by_id = {"text": PAYLOAD["text"], "cv_id": cv_id}

    for response in (
        client.get(url, headers=bearer(other)),
        analyse(client, other, by_id),
    ):
        assert response.status_code == 404
        assert response.json()["error"]["code"] == "CV_NOT_FOUND"
    assert client.delete(url, headers=bearer(other)).status_code == 204
    analyzer.assert_not_called()

    renewed = get_token(client, owner)
    assert client.get(url, headers=bearer(renewed)).json()["text"] == CV
    assert analyse(client, renewed, by_id).status_code == 200
    assert client.delete(url, headers=bearer(owner)).status_code == 204
    assert client.get(url, headers=bearer(owner)).status_code == 404
