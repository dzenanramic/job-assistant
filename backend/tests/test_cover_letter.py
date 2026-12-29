"""Cover letter drafts (JOB-004). Providers are fakes."""

import json
import logging
from types import SimpleNamespace
from unittest.mock import Mock

import pytest
from fastapi.testclient import TestClient

from job_assistant import config
from job_assistant.api.v1.cover_letter import get_cover_letter_service
from job_assistant.budget import budget
from job_assistant.clients import deepseek_client
from job_assistant.main import app, create_app
from job_assistant.schemas.schemas import (
    MAX_SHORT_LETTER_CHARS,
    TailorRequirement,
)
from job_assistant.services.cover_letter import CoverLetterService, check_letter


def requirement(text, status="met"):
    return {"text": text, "importance": "must_have", "status": status}


# (CV, job ad, requirements, a true sentence, invented sentences)
SAMPLES = [
    (
        "Software developer at Acme since 2019. Built REST services in Python.",
        "Globex needs a Python developer with 5 years of Docker.",
        [requirement("Python"), requirement("5 years of Docker", "missing")],
        "At Acme I built REST services in Python.",
        [
            "I have 5 years of experience.",
            "I deploy with docker every day.",
            "I made the services 40% faster.",
        ],
    ),
    (
        "Medicinska sestra u bolnici od 2015. Rad na odjelu kardiologije.",
        "Klinici treba sestra s iskustvom u pedijatriji i njemački jezik B2.",
        [
            requirement("kardiologije"),
            requirement("Iskustvo u pedijatriji", "missing"),
            requirement("njemački jezik B2", "missing"),
        ],
        "Od 2015 radim na odjelu kardiologije.",
        [
            "Imam bogato iskustvo u pedijatriji.",
            "Govorim njemački.",
            "Vodila sam tim od 12 sestara.",
        ],
    ),
    (
        "Accountant. Prepared monthly reports in Excel for two subsidiaries.",
        "We need an accountant who knows SAP and manages a team.",
        [requirement("Excel reporting"), requirement("SAP", "missing")],
        "I prepared monthly reports in Excel.",
        ["I have used SAP.", "I closed the books in 3 days."],
    ),
]


@pytest.mark.parametrize("cv, job, requirements, true, invented", SAMPLES)
def test_invented_claims_are_removed_from_sample_drafts(
    cv, job, requirements, true, invented
):
    parsed = [TailorRequirement.model_validate(r) for r in requirements]

    result = check_letter(f"{true} {' '.join(invented)}", cv, parsed)

    assert result.letter == true
    assert result.removed == invented
    assert result.flagged == []


CV, JOB = SAMPLES[0][0], SAMPLES[0][1]
REQUIREMENTS = SAMPLES[0][2]
PAYLOAD = {"text": JOB, "cv_text": CV, "requirements": REQUIREMENTS}
DRAFT = "Dear Hiring Manager,\n\nI built REST services in Python.\n\n[why Globex]"


def checked(letter):
    parsed = [TailorRequirement.model_validate(r) for r in REQUIREMENTS]
    return check_letter(letter, CV, parsed)


def test_new_names_are_listed_but_kept():
    letter = "I want to join Globex. At Initech I used GraphQL and C++."

    result = checked(letter)

    assert result.letter == letter
    assert result.flagged == ["Globex", "Initech", "GraphQL", "C++"]


def test_placeholders_and_paragraphs_are_kept():
    result = checked(DRAFT + "\n[when you can start, e.g. in 2 weeks]")

    assert result.letter == DRAFT + "\n[when you can start, e.g. in 2 weeks]"
    assert result.removed == [] and result.flagged == []


def test_a_removed_paragraph_leaves_no_gap():
    result = checked("Hello.\n\nI know Docker.\n\nBye.")

    assert result.letter == "Hello.\n\nBye."


def use(writer, guard=None):
    guard = guard or Mock(return_value=False)
    service = CoverLetterService(guard=guard, writer=writer)
    app.dependency_overrides[get_cover_letter_service] = lambda: service
    return guard


@pytest.mark.parametrize("path", ["/jobs/cover-letter", "/api/v1/jobs/cover-letter"])
def test_endpoint_returns_the_checked_draft(client, path):
    writer = Mock(return_value=DRAFT + "\nI know Docker.")
    guard = use(writer)

    response = client.post(
        path, json={**PAYLOAD, "tone": "friendly", "length": "short"}
    )

    assert response.status_code == 200
    assert response.json() == {
        "letter": DRAFT,
        "removed": ["I know Docker."],
        "flagged": [],
    }
    # only met requirements reach the model
    assert writer.call_args.args[2:] == (["Python"], "en", "friendly", "short")
    assert sorted(c.args[0] for c in guard.call_args_list) == sorted(
        [CV, JOB, "Python\n5 years of Docker"]
    )


@pytest.mark.parametrize("injected", [CV, JOB, "Python\n5 years of Docker"])
def test_injection_in_any_input_is_400(client, injected):
    writer = Mock()
    use(writer, Mock(side_effect=lambda text: text == injected))

    response = client.post("/jobs/cover-letter", json=PAYLOAD)

    assert response.status_code == 400
    assert response.json()["error"]["code"] == "PROMPT_INJECTION"
    writer.assert_not_called()


def test_nothing_is_paid_for_when_no_requirement_is_met(client):
    writer = Mock()
    guard = use(writer)

    response = client.post(
        "/jobs/cover-letter",
        json={**PAYLOAD, "requirements": [requirement("Python", "partial")]},
    )

    assert response.json() == {"letter": "", "removed": [], "flagged": []}
    guard.assert_not_called()
    writer.assert_not_called()


@pytest.mark.parametrize(
    "change",
    [
        {"requirements": []},
        {"tone": "rude"},
        {"length": "long"},
        {"language": "de"},
        {"extra": 1},
    ],
)
def test_invalid_options_are_422(client, change):
    guard = use(Mock())

    response = client.post("/jobs/cover-letter", json={**PAYLOAD, **change})

    assert response.status_code == 422
    guard.assert_not_called()


def test_size_limits_apply(client):
    guard = use(Mock())
    long = {**PAYLOAD, "text": "a" * 59_000, "cv_text": "b" * 59_000}
    huge = {**PAYLOAD, "text": "a" * config.MAX_BODY_BYTES}

    assert client.post("/jobs/cover-letter", json=long).status_code == 413
    assert client.post("/jobs/cover-letter", json=huge).status_code == 413
    guard.assert_not_called()


def test_spent_budget_stops_every_call(client, monkeypatch):
    guard = use(Mock())
    monkeypatch.setenv("DAILY_TOKEN_BUDGET", "0")

    response = client.post("/jobs/cover-letter", json=PAYLOAD)

    assert response.status_code == 503
    assert response.json()["error"]["code"] == "DAILY_BUDGET_REACHED"
    guard.assert_not_called()


def test_requests_are_rate_limited(monkeypatch):
    monkeypatch.setenv("RATE_LIMIT_PER_MINUTE", "1")
    limited = TestClient(create_app())

    assert limited.post("/jobs/cover-letter", json={}).status_code == 422
    response = limited.post("/api/v1/jobs/cover-letter", json={})

    assert response.status_code == 429
    assert response.json()["error"]["code"] == "RATE_LIMITED"


def use_model(monkeypatch, content, sent):
    def create(messages, **kwargs):
        sent.append(messages)
        message = SimpleNamespace(content=content)
        usage = SimpleNamespace(prompt_tokens=10, completion_tokens=5, total_tokens=15)
        return SimpleNamespace(choices=[SimpleNamespace(message=message)], usage=usage)

    fake = SimpleNamespace(
        chat=SimpleNamespace(completions=SimpleNamespace(create=create))
    )
    monkeypatch.setattr(deepseek_client, "_client", lambda: fake)
    use(deepseek_client.write_cover_letter)


@pytest.mark.parametrize(
    "options, expected",
    [
        ({}, ("engleskom", "formalan", "cijelo pismo")),
        (
            {"language": "hr", "tone": "friendly", "length": "short"},
            ("hrvatskom", "srdačan", "kratka poruka"),
        ),
    ],
)
def test_options_reach_the_prompt_and_no_content_is_logged(
    client, monkeypatch, caplog, options, expected
):
    sent = []
    use_model(monkeypatch, json.dumps({"letter": DRAFT}), sent)
    before = budget.snapshot()

    with caplog.at_level(logging.DEBUG, logger="job_assistant"):
        response = client.post("/jobs/cover-letter", json={**PAYLOAD, **options})

    assert response.status_code == 200
    system, user = sent[0][0]["content"], sent[0][1]["content"]
    for words in expected:
        assert words in system
    assert CV not in system and JOB not in system
    assert json.loads(user)["met_requirements"] == ["Python"]
    after = budget.snapshot()
    assert after["total_tokens"] - before["total_tokens"] == 15
    assert after["requests"] - before["requests"] == 1
    logged = " ".join(f"{r.getMessage()} {r.__dict__}" for r in caplog.records)
    for content in ("REST services", "Acme", "Globex", "Docker"):
        assert content not in logged


def test_a_short_letter_that_is_too_long_is_asked_again_then_502(client, monkeypatch):
    sent = []
    long = "a" * (MAX_SHORT_LETTER_CHARS + 1)
    use_model(monkeypatch, json.dumps({"letter": long}), sent)

    response = client.post("/jobs/cover-letter", json={**PAYLOAD, "length": "short"})

    assert response.status_code == 502
    assert response.json()["error"]["code"] == "UPSTREAM_INVALID_RESPONSE"
    assert len(sent) == 2
