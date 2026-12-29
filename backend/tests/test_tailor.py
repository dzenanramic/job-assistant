"""CV edits for a job ad (JOB-003). Providers are fakes."""

import json
import logging
from types import SimpleNamespace
from unittest.mock import Mock

import pytest
from fastapi.testclient import TestClient

from job_assistant import config
from job_assistant.api.v1.tailor import get_tailor_service
from job_assistant.budget import budget
from job_assistant.clients import deepseek_client
from job_assistant.main import app, create_app
from job_assistant.schemas.schemas import MAX_EDITS, TailorRequirement
from job_assistant.services.tailor import TailorService, check_edits, unsupported_terms

CV = (
    "Software developer at Acme since 2019.\n"
    "Built REST services in   Python for 3 teams.\n"
    "Maintained C and Java code."
)
LINE = "Built REST services in Python for 3 teams."
JOB = "Python developer wanted. Docker is required."
REQUIREMENTS = [
    {"text": "Python", "importance": "must_have", "status": "met", "evidence": None},
    {"text": "Docker", "importance": "must_have", "status": "missing"},
]
PAYLOAD = {"text": JOB, "cv_text": CV, "requirements": REQUIREMENTS}


def edit(original=LINE, suggested="Built Python REST services for 3 teams.", **other):
    return {
        "original": original,
        "suggested": suggested,
        "reason": "r",
        "requirement": "Python",
        **other,
    }


def checked(*edits):
    requirements = [TailorRequirement.model_validate(r) for r in REQUIREMENTS]
    return check_edits(list(edits), CV, requirements)


def use(proposer, guard=None):
    guard = guard or Mock(return_value=False)
    service = TailorService(guard=guard, proposer=proposer)
    app.dependency_overrides[get_tailor_service] = lambda: service
    return guard


def test_reordering_the_cv_is_not_flagged():
    assert unsupported_terms("Built Python REST services for 3 teams.", CV) == []
    assert unsupported_terms("In Java and C, maintained the code.", CV) == []


@pytest.mark.parametrize(
    "suggested, new",
    [
        # numbers
        ("Built REST services for 12 teams.", "12"),
        ("Built REST services for 3+ teams.", "3+"),
        ("Built REST services, 40% faster.", "40%"),
        ("Built REST services in Python for three teams.", "three"),
        # employers, also at the start of a sentence and in lower case
        ("Built REST services at Globex.", "Globex"),
        ("Globex services built in Python.", "Globex"),
        ("Built REST services at globex.", "globex"),
        # technologies
        ("Built Docker REST services.", "Docker"),
        ("Docker services in Python.", "Docker"),
        ("Built REST services with kubernetes.", "kubernetes"),
        ("Maintained C++ code.", "C++"),
        ("Maintained C# code.", "C#"),
        ("Maintained .NET code.", ".NET"),
        ("Maintained JavaScript code.", "JavaScript"),
        ("Built REST services in Go.", "Go"),
        ("Built REST services for IT teams.", "IT"),
        ("Built REST/GraphQL services.", "GraphQL"),
    ],
)
def test_new_number_employer_or_technology_is_flagged(suggested, new):
    assert new in unsupported_terms(suggested, CV)
    requirements = [TailorRequirement.model_validate(REQUIREMENTS[0])]
    (result,) = check_edits([edit(suggested=suggested)], CV, requirements)
    assert new in result.flagged


@pytest.mark.parametrize(
    "original",
    [
        "Led a team of ten Python developers.",  # not in the CV
        "uilt REST services in Python",  # starts inside a word
        "Python",  # too short to be a line
        "",
    ],
)
def test_edit_of_text_not_in_the_cv_is_dropped(original):
    assert checked(edit(original=original)) == []


def test_original_ignores_only_whitespace():
    (result,) = checked(edit(original="Built REST services\nin Python"))
    assert result.original == "Built REST services in Python"


@pytest.mark.parametrize(
    "change",
    [
        {"requirement": "Docker"},  # missing: a question, never a rewrite
        {"requirement": "Something else"},
        {"suggested": "Built REST services in Python with Docker."},  # claims it
        {"suggested": LINE},
        {"suggested": "  "},
        {"suggested": "x" * 900},
    ],
)
def test_unusable_edits_are_dropped(change):
    assert checked(edit(**change)) == []


def test_one_edit_per_line_and_at_most_eight():
    assert len(checked(edit(), edit(suggested="Python services."))) == 1
    cv = " ".join(f"Line number {i} of the CV." for i in range(20))
    proposed = [
        edit(original=f"Line number {i} of the CV.", suggested=f"CV line {i}.")
        for i in range(20)
    ]
    requirements = [TailorRequirement.model_validate(REQUIREMENTS[0])]
    assert len(check_edits(proposed, cv, requirements)) == MAX_EDITS


def test_endpoint_returns_checked_edits_and_missing_requirements(client):
    proposer = Mock(return_value=[edit(), edit(original="Invented line of the CV")])
    guard = use(proposer)

    response = client.post("/jobs/tailor", json=PAYLOAD)

    assert response.status_code == 200
    assert response.json() == {
        "edits": [{**edit(), "flagged": []}],
        "missing": ["Docker"],
    }
    # a missing skill is not even offered to the model
    assert [r["text"] for r in proposer.call_args.args[2]] == ["Python"]
    assert sorted(c.args[0] for c in guard.call_args_list) == sorted(
        [CV, JOB, "Python\nDocker"]
    )


@pytest.mark.parametrize("injected", [CV, JOB, "Python\nDocker"])
def test_injection_in_any_input_is_400(client, injected):
    proposer = Mock()
    use(proposer, Mock(side_effect=lambda text: text == injected))

    response = client.post("/jobs/tailor", json=PAYLOAD)

    assert response.status_code == 400
    assert response.json()["error"]["code"] == "PROMPT_INJECTION"
    proposer.assert_not_called()


def test_nothing_is_paid_for_when_every_requirement_is_missing(client):
    proposer = Mock()
    guard = use(proposer)

    response = client.post(
        "/jobs/tailor", json={**PAYLOAD, "requirements": REQUIREMENTS[1:]}
    )

    assert response.json() == {"edits": [], "missing": ["Docker"]}
    guard.assert_not_called()
    proposer.assert_not_called()


@pytest.mark.parametrize(
    "requirements",
    [
        None,
        [],
        [REQUIREMENTS[0]] * 31,
        [{**REQUIREMENTS[0], "text": "x" * 501}],
        [{**REQUIREMENTS[0], "status": "maybe"}],
    ],
)
def test_invalid_requirements_are_422(client, requirements):
    guard = use(Mock())

    response = client.post(
        "/jobs/tailor", json={**PAYLOAD, "requirements": requirements}
    )

    assert response.status_code == 422
    guard.assert_not_called()


def test_inputs_over_the_limit_are_413(client):
    guard = use(Mock())
    body = {**PAYLOAD, "text": "a" * 59_000, "cv_text": "b" * 59_000}

    response = client.post("/jobs/tailor", json=body)

    assert response.status_code == 413
    guard.assert_not_called()


def test_body_size_limit_applies(client):
    body = {**PAYLOAD, "text": "a" * config.MAX_BODY_BYTES}
    assert client.post("/jobs/tailor", json=body).status_code == 413


def test_spent_budget_stops_every_call(client, monkeypatch):
    guard = use(Mock())
    monkeypatch.setenv("DAILY_TOKEN_BUDGET", "0")

    response = client.post("/jobs/tailor", json=PAYLOAD)

    assert response.status_code == 503
    assert response.json()["error"]["code"] == "DAILY_BUDGET_REACHED"
    guard.assert_not_called()


def use_model(monkeypatch, content, sent=None):
    def create(messages, **kwargs):
        if sent is not None:
            sent.extend(messages)
        message = SimpleNamespace(content=content)
        usage = SimpleNamespace(prompt_tokens=10, completion_tokens=5, total_tokens=15)
        return SimpleNamespace(choices=[SimpleNamespace(message=message)], usage=usage)

    fake = SimpleNamespace(
        chat=SimpleNamespace(completions=SimpleNamespace(create=create))
    )
    monkeypatch.setattr(deepseek_client, "_client", lambda: fake)
    use(deepseek_client.propose_edits)


def test_model_call_counts_tokens_and_logs_no_content(client, monkeypatch, caplog):
    sent = []
    use_model(monkeypatch, json.dumps({"edits": [edit()]}), sent)
    before = budget.snapshot()

    with caplog.at_level(logging.DEBUG, logger="job_assistant"):
        response = client.post("/jobs/tailor", json={**PAYLOAD, "language": "hr"})

    assert response.status_code == 200
    system, user = sent[0]["content"], sent[1]["content"]
    assert "hrvatskom" in system
    assert CV not in system and JOB not in system
    assert json.loads(user)["cv"] == CV
    after = budget.snapshot()
    assert after["total_tokens"] - before["total_tokens"] == 15
    assert after["requests"] - before["requests"] == 1
    logged = " ".join(f"{r.getMessage()} {r.__dict__}" for r in caplog.records)
    for content in ("Built REST", "Acme", "Docker"):
        assert content not in logged


def test_unusable_model_reply_is_502(client, monkeypatch):
    use_model(monkeypatch, "not json")

    response = client.post("/jobs/tailor", json=PAYLOAD)

    assert response.status_code == 502
    assert response.json()["error"]["code"] == "UPSTREAM_INVALID_RESPONSE"


def test_requests_are_rate_limited(monkeypatch):
    monkeypatch.setenv("RATE_LIMIT_PER_MINUTE", "1")
    limited = TestClient(create_app())

    assert limited.post("/jobs/tailor", json={}).status_code == 422
    response = limited.post("/jobs/tailor", json={})

    assert response.status_code == 429
    assert response.json()["error"]["code"] == "RATE_LIMITED"
    assert "Retry-After" in response.headers
