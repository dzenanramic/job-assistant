"""The free allowance and the paid pass (PAY-001). Polar and the analysis are fakes."""

import json
import logging
import sqlite3
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from unittest.mock import Mock
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient

from job_assistant import auth, usage_store
from job_assistant.api.v1.analyze import get_analysis_service
from job_assistant.api.v1.cover_letter import get_cover_letter_service
from job_assistant.api.v1.plan import get_license_check
from job_assistant.api.v1.tailor import get_tailor_service
from job_assistant.clients import polar_client
from job_assistant.clients.polar_client import License
from job_assistant.errors import LicenseCheckError, PromptInjectionError
from job_assistant.main import create_app
from job_assistant.services import plans
from job_assistant.startup import ConfigurationError, active_configuration

PLAN = "/api/v1/plan"
KEY = "PASS-1C285B2D-6CE6-4BC7-B8BE-ADB6A7E304DA"
CV = "I have written Python services for the last five years."
BODY = {"text": "We need a Python developer.", "cv_text": CV}
REQUIREMENTS = [{"text": "Python", "importance": "must_have", "status": "met"}]
DRAFT_BODY = {**BODY, "requirements": REQUIREMENTS}
RESULT = {"score": 1, "strengths": ["a"], "suggestions": ["b"], "gaps": []}
CHECKOUT = "https://buy.polar.sh/pass"


@pytest.fixture(autouse=True)
def billing(monkeypatch, tmp_path):
    env = {
        "BILLING_ENABLED": "true",
        "USAGE_DB_FILE": str(tmp_path / "usage.db"),
        "POLAR_ORGANIZATION_ID": str(uuid4()),
        "POLAR_BENEFIT_ID": str(uuid4()),
        "CHECKOUT_URL": CHECKOUT,
        "PRO_PRICE": "€5",
        "TOKEN_SIGNING_KEY": "k" * 32,
        "REVOKED_TOKENS_FILE": str(tmp_path / "revoked"),
    }
    for name, value in env.items():
        monkeypatch.setenv(name, value)
    plans.license_cache.clear()
    return tmp_path / "usage.db"


@pytest.fixture
def server():
    """The app with fake services: `app`, `analyze`, `ask` (Polar) to steer them."""
    app = create_app()
    analysis = Mock()
    analysis.analyze.return_value = RESULT
    tailor = Mock()
    tailor.tailor.return_value = {"edits": [], "missing": []}
    letter = Mock()
    letter.draft.return_value = {"letter": "Dear", "removed": [], "flagged": []}
    ask = Mock(return_value=License(True))
    app.dependency_overrides = {
        get_analysis_service: lambda: analysis,
        get_tailor_service: lambda: tailor,
        get_cover_letter_service: lambda: letter,
        get_license_check: lambda: ask,
    }
    return SimpleNamespace(app=app, analyze=analysis.analyze, ask=ask)


def install(app, ip="10.0.0.1", key=None, install_id=None):
    """A client as the extension is one: its own install id, any session."""
    client = TestClient(app, client=(ip, 1), raise_server_exceptions=False)
    client.headers["X-Install-Id"] = install_id or str(uuid4())
    if key:
        client.headers["X-License-Key"] = key
    return client


def analyse(client):
    return client.post("/jobs/", json=BODY)


def remaining(client, feature="analysis"):
    return client.get(PLAN).json()["allowances"][feature]["remaining"]


def resets_on(client, feature="analysis"):
    return client.get(PLAN).json()["allowances"][feature]["resets_on"]


def assert_refused(response, code, status=402):
    assert (response.status_code, response.json()["error"]["code"]) == (status, code)


def test_five_free_analyses_then_a_pass_is_needed(server):
    client = install(server.app)

    for left in (5, 4, 3, 2, 1):
        assert remaining(client) == left
        assert analyse(client).status_code == 200
    assert_refused(analyse(client), "FREE_LIMIT_REACHED")

    assert remaining(client) == 0
    assert server.analyze.call_count == 5
    server.ask.assert_not_called()


def test_both_paths_share_one_allowance(server):
    client = install(server.app)

    for path in ("/jobs/", "/api/v1/jobs/", "/jobs/", "/jobs/", "/jobs/"):
        assert client.post(path, json=BODY).status_code == 200
    assert_refused(client.post("/api/v1/jobs/", json=BODY), "FREE_LIMIT_REACHED")


def test_a_new_session_does_not_give_new_analyses(server):
    client = install(server.app)
    for _ in range(5):
        analyse(client)

    client.headers["Authorization"] = f"Bearer {auth.issue()[0]}"

    assert_refused(analyse(client), "FREE_LIMIT_REACHED")


def test_new_install_ids_run_into_the_network_limit(server, monkeypatch):
    monkeypatch.setenv("FREE_ANALYSES_PER_NETWORK_PER_WEEK", "4")

    assert [analyse(install(server.app)).status_code for _ in range(4)] == [200] * 4
    newcomer = install(server.app)

    assert remaining(newcomer) == 0
    assert_refused(analyse(newcomer), "FREE_NETWORK_LIMIT_REACHED")
    assert analyse(install(server.app, ip="10.0.0.2")).status_code == 200


def test_an_ipv6_network_counts_as_one(server, monkeypatch):
    monkeypatch.setenv("FREE_ANALYSES_PER_NETWORK_PER_WEEK", "1")

    assert analyse(install(server.app, ip="2001:db8::1")).status_code == 200
    assert analyse(install(server.app, ip="2001:db8::2")).status_code == 402
    assert analyse(install(server.app, ip="2001:db8:0:1::1")).status_code == 200


@pytest.mark.parametrize("install_id", ["", "nonsense", "x" * 5000])
def test_without_a_usable_install_id_the_session_is_counted(server, install_id):
    client = install(server.app)
    client.headers["X-Install-Id"] = install_id

    assert [analyse(client).status_code for _ in range(6)] == [200] * 5 + [402]


@pytest.mark.parametrize("error", [PromptInjectionError(), RuntimeError("bug")])
def test_a_failed_analysis_is_not_counted(server, error):
    client = install(server.app)
    server.analyze.side_effect = error

    assert analyse(client).status_code >= 400
    assert remaining(client) == 5


def test_a_refused_body_is_not_counted(server):
    client = install(server.app)

    assert client.post("/jobs/", json={"text": "x"}).status_code == 422
    unknown = {"text": BODY["text"], "cv_id": "gone"}
    assert client.post("/jobs/", json=unknown).status_code == 404
    assert remaining(client) == 5


def test_parallel_requests_cannot_exceed_the_limit(billing):
    with ThreadPoolExecutor(8) as pool:
        full = list(
            pool.map(
                lambda _: usage_store.reserve(
                    {"a": 3}, "analysis", "2026-12-01", "2026-12-01"
                ),
                range(24),
            )
        )

    assert full.count(None) == 3
    assert usage_store.count("a", "analysis", "2026-12-01") == 3


def test_the_free_allowance_returns_on_monday(server, monkeypatch, billing):
    today = [datetime(2027, 1, 3, 23, 59, tzinfo=timezone.utc)]  # a Sunday
    monkeypatch.setattr(plans, "now", lambda: today[0])
    client = install(server.app)
    for _ in range(5):
        analyse(client)
    plan = client.get(PLAN).json()
    allowance = plan["allowances"]["analysis"]
    assert (allowance["period"], allowance["resets_on"]) == ("week", "2027-01-04")
    assert analyse(client).status_code == 402

    today[0] = datetime(2027, 1, 4, tzinfo=timezone.utc)

    assert analyse(client).status_code == 200
    assert resets_on(client) == "2027-01-11"


def test_free_use_does_not_reset_the_month_of_a_pass(server, monkeypatch, billing):
    """Weeks and months share a table and overlap in either order."""
    today = [datetime(2026, 12, 2, tzinfo=timezone.utc)]
    monkeypatch.setattr(plans, "now", lambda: today[0])
    paying, free = install(server.app, key=KEY), install(server.app)
    analyse(paying)

    today[0] = datetime(2026, 12, 29, tzinfo=timezone.utc)
    analyse(free)
    assert remaining(paying) == 99
    assert resets_on(paying) == "2027-01-01"

    today[0] = datetime(2027, 1, 1, tzinfo=timezone.utc)  # the same week
    analyse(paying)
    assert remaining(paying) == 99
    assert remaining(free) == 4
    with sqlite3.connect(billing) as db:  # December's rows are gone
        periods = db.execute("SELECT DISTINCT period FROM usage ORDER BY period")
        assert periods.fetchall() == [("2026-12-28",), ("2027-01-01",)]


TAILOR, LETTER = "/jobs/tailor", "/api/v1/jobs/cover-letter"


def test_one_free_edit_and_one_free_letter_a_month(server, monkeypatch):
    today = [datetime(2027, 1, 31, 23, 59, tzinfo=timezone.utc)]
    monkeypatch.setattr(plans, "now", lambda: today[0])
    client = install(server.app)

    for path, feature in ((TAILOR, "tailor"), (LETTER, "cover_letter")):
        assert remaining(client, feature) == 1
        assert resets_on(client, feature) == "2027-02-01"
        assert client.post(path, json=DRAFT_BODY).status_code == 200
        refused = client.post(path, json=DRAFT_BODY)
        assert_refused(refused, "FREE_DRAFT_LIMIT_REACHED")
    assert remaining(client) == 5  # analyses are counted apart

    today[0] = datetime(2027, 2, 1, tzinfo=timezone.utc)

    assert client.post(TAILOR, json=DRAFT_BODY).status_code == 200


def test_new_install_ids_run_into_the_network_limit_of_drafts(server):
    codes = [
        install(server.app).post(LETTER, json=DRAFT_BODY).status_code for _ in range(5)
    ]
    assert codes == [200] * 4 + [402]


@pytest.mark.parametrize("path", [TAILOR, LETTER])
def test_edits_and_letters_can_need_a_pass(server, monkeypatch, path):
    monkeypatch.setenv("FREE_DRAFTS_PER_MONTH", "0")
    assert_refused(install(server.app).post(path, json=DRAFT_BODY), "PRO_REQUIRED")
    paying = install(server.app, key=KEY)
    assert paying.post(path, json=DRAFT_BODY).status_code == 200


def test_a_pass_lifts_the_free_limit(server):
    ends = datetime.now(timezone.utc) + timedelta(days=30)
    server.ask.return_value = License(True, ends)
    client = install(server.app, key=KEY)

    assert [analyse(client).status_code for _ in range(5)] == [200] * 5

    plan = client.get(PLAN).json()
    assert (plan["plan"], plan["license"]) == ("pro", "valid")
    left = {
        name: (a["remaining"], a["limit"]) for name, a in plan["allowances"].items()
    }
    assert left == {
        "analysis": (95, 100),
        "tailor": (30, 30),
        "cover_letter": (30, 30),
    }
    assert plan["pass_uses"] == {"analysis": 100, "tailor": 30, "cover_letter": 30}
    assert datetime.fromisoformat(plan["pass_ends"].replace("Z", "+00:00")) == ends
    server.ask.assert_called_once_with(KEY)  # the answer is reused


def test_a_shared_key_shares_its_monthly_limit(server, monkeypatch):
    monkeypatch.setenv("PRO_ANALYSES_PER_MONTH", "2")

    for ip in ("10.0.0.1", "10.0.0.2"):
        assert analyse(install(server.app, ip, KEY)).status_code == 200
    third = install(server.app, "10.0.0.3", KEY)

    assert_refused(analyse(third), "PRO_LIMIT_REACHED")


def test_a_refused_key_falls_back_to_the_free_plan(server):
    server.ask.return_value = License(False)
    client = install(server.app, key=KEY)

    plan = client.get(PLAN).json()

    assert (plan["plan"], plan["license"]) == ("free", "invalid")
    assert (plan["checkout_url"], plan["price"]) == (CHECKOUT, "€5")
    assert [analyse(client).status_code for _ in range(6)] == [200] * 5 + [402]


@pytest.mark.parametrize("key", ["short", "has spaces in it", "a" * 200, "<script>"])
def test_a_malformed_key_is_not_sent_to_polar(server, key):
    assert install(server.app, key=key).get(PLAN).json()["license"] == "invalid"
    server.ask.assert_not_called()


def test_a_pass_ends_on_time_although_the_answer_is_cached(server, monkeypatch):
    start = datetime.now(timezone.utc)
    server.ask.return_value = License(True, start + timedelta(minutes=10))
    client = install(server.app, key=KEY)
    assert client.get(PLAN).json()["plan"] == "pro"

    monkeypatch.setattr(plans, "now", lambda: start + timedelta(minutes=11))

    assert client.get(PLAN).json()["plan"] == "free"
    server.ask.assert_called_once()


def test_a_known_pass_survives_an_outage_for_a_day(server, monkeypatch):
    now = [1000.0]
    monkeypatch.setattr(plans, "clock", lambda: now[0])
    client = install(server.app, key=KEY)
    assert analyse(client).status_code == 200
    server.ask.side_effect = LicenseCheckError()

    now[0] += plans.VALID_SECONDS + 1
    assert analyse(client).status_code == 200
    now[0] += plans.GRACE_SECONDS
    assert_refused(analyse(client), "LICENSE_CHECK_UNAVAILABLE", 503)


def test_a_revoked_pass_stops_within_the_hour(server, monkeypatch):
    now = [1000.0]
    monkeypatch.setattr(plans, "clock", lambda: now[0])
    client = install(server.app, key=KEY)
    assert client.get(PLAN).json()["plan"] == "pro"
    server.ask.return_value = License(False)

    now[0] += plans.VALID_SECONDS + 1

    assert client.get(PLAN).json()["plan"] == "free"


def test_guessing_keys_is_rate_limited(monkeypatch, server):
    monkeypatch.setenv("RATE_LIMIT_PER_MINUTE", "2")
    app = create_app()
    app.dependency_overrides = server.app.dependency_overrides
    client = install(app)

    assert [client.get(PLAN).status_code for _ in range(3)] == [200, 200, 429]


def test_nothing_personal_is_stored_or_logged(server, billing, caplog):
    caplog.set_level(logging.DEBUG)
    for client in (install(server.app), install(server.app, key=KEY)):
        assert analyse(client).status_code == 200
        stored = billing.read_bytes()
        for secret in ("10.0.0.1", KEY, client.headers["X-Install-Id"], CV):
            assert secret.encode() not in stored
            assert secret not in caplog.text


def test_off_by_default_everything_is_unlimited(server, monkeypatch, billing):
    monkeypatch.delenv("BILLING_ENABLED")
    client = install(server.app, key=KEY)

    assert [analyse(client).status_code for _ in range(5)] == [200] * 5
    assert client.post("/jobs/tailor", json=DRAFT_BODY).status_code == 200
    plan = client.get(PLAN).json()
    assert (plan["plan"], plan["allowances"], plan["checkout_url"]) == (
        "unlimited",
        {},
        None,
    )
    server.ask.assert_not_called()
    assert not billing.exists()


# ---- configuration ----


@pytest.mark.parametrize(
    "name",
    [
        "USAGE_DB_FILE",
        "POLAR_ORGANIZATION_ID",
        "POLAR_BENEFIT_ID",
        "CHECKOUT_URL",
        "TOKEN_SIGNING_KEY",
    ],
)
def test_billing_refuses_to_start_half_configured(monkeypatch, name):
    active_configuration()
    monkeypatch.delenv(name)

    with pytest.raises(ConfigurationError, match=name):
        active_configuration()


@pytest.mark.parametrize(
    "name, value",
    [
        ("CHECKOUT_URL", "javascript:alert(1)"),
        ("CHECKOUT_URL", "http://buy.example"),
        ("POLAR_API_URL", "http://localhost:1"),
        ("USAGE_DB_FILE", "/nonexistent/usage.db"),
    ],
)
def test_bad_values_are_refused_at_startup(monkeypatch, name, value):
    monkeypatch.setenv(name, value)

    with pytest.raises(ConfigurationError, match=name):
        active_configuration()


# ---- Polar ----


def polar_answers(monkeypatch, status, body=None):
    post = Mock(return_value=(status, json.dumps(body).encode()))
    monkeypatch.setattr(polar_client, "_post", post)
    return post


def test_polar_is_asked_about_our_product_only(monkeypatch):
    post = polar_answers(
        monkeypatch,
        200,
        {"status": "granted", "expires_at": "2027-01-28T10:00:00.000000Z"},
    )

    license = polar_client.check_license(KEY)

    assert license == License(True, datetime(2027, 1, 28, 10, tzinfo=timezone.utc))
    url, body = post.call_args.args
    assert url == "https://api.polar.sh/v1/customer-portal/license-keys/validate"
    assert set(body) == {"key", "organization_id", "benefit_id"}
    assert body["key"] == KEY


def test_a_key_without_an_end_is_accepted(monkeypatch):
    polar_answers(monkeypatch, 200, {"status": "granted", "expires_at": None})
    assert polar_client.check_license(KEY) == License(True, None)


def test_polar_refusing_a_key_is_an_answer(monkeypatch):
    polar_answers(monkeypatch, 404)
    assert polar_client.check_license(KEY) == License(False)


@pytest.mark.parametrize(
    "status, body",
    [
        (429, None),
        (500, None),
        (422, None),
        (200, None),
        (200, []),
        (200, {}),
        (200, {"status": "granted", "expires_at": "soon"}),
        (200, {"status": "granted", "expires_at": "2027-01-28T10:00:00"}),
    ],
)
def test_no_usable_answer_from_polar_is_not_a_refusal(monkeypatch, status, body):
    polar_answers(monkeypatch, status, body)
    with pytest.raises(LicenseCheckError):
        polar_client.check_license(KEY)


def test_a_network_failure_is_not_a_refusal(monkeypatch):
    monkeypatch.setattr(polar_client, "_post", Mock(side_effect=TimeoutError()))
    with pytest.raises(LicenseCheckError):
        polar_client.check_license(KEY)
