"""Requirement by requirement matching (JOB-001). Providers are fakes."""

import json
from types import SimpleNamespace
from unittest.mock import Mock

import pytest

from job_assistant.api.v1.analyze import get_analysis_service
from job_assistant.clients import deepseek_client
from job_assistant.main import app
from job_assistant.schemas.schemas import MAX_REQUIREMENTS, Requirement
from job_assistant.services.analyzer import AnalysisService
from job_assistant.services.requirements import (
    MAX_EVIDENCE_CHARS,
    check_evidence,
    score_requirements,
)

CV = "Five years of Python and\n  JavaScript services. BSc in Computer Science."
JOB = "We need a Python developer who speaks German."
PAYLOAD = {"text": JOB, "cv_text": CV}
INVENTED = "Fluent in German, certificate C1"


def requirement(text="Python", importance="must_have", status="met", evidence=None):
    return Requirement(
        text=text, importance=importance, status=status, evidence=evidence
    )


def reply(requirements, score=99):
    return {
        "score": score,
        "strengths": ["a"],
        "suggestions": ["b"],
        "requirements": requirements,
    }


def use_analyzer(analyzer):
    service = AnalysisService(guard=Mock(return_value=False), analyzer=analyzer)
    app.dependency_overrides[get_analysis_service] = lambda: service


def use_model(monkeypatch, extracted, comparison):
    """The real analyzer; returns the user messages sent to the comparison."""
    compared = []

    def create(messages, **kwargs):
        system, user = messages[0]["content"], messages[1]["content"]
        if "Uporedi" in system:
            compared.append(json.loads(user))
            content = comparison
        elif user == JOB:
            content = {"requirements": extracted}
        else:
            content = {"skills": ["Python"]}
        message = SimpleNamespace(content=json.dumps(content))
        return SimpleNamespace(choices=[SimpleNamespace(message=message)])

    fake = SimpleNamespace(
        chat=SimpleNamespace(completions=SimpleNamespace(create=create))
    )
    monkeypatch.setattr(deepseek_client, "_client", lambda: fake)
    monkeypatch.setattr(deepseek_client, "are_suggestions_concrete", lambda *a: True)
    use_analyzer(deepseek_client.ai_response)
    return compared


@pytest.mark.parametrize("status", ["met", "partial", "missing"])
def test_invented_quote_is_never_shown_and_never_met(client, status):
    answer = reply(
        [requirement("German", status=status, evidence=INVENTED).model_dump()]
    )
    use_analyzer(Mock(return_value=json.dumps(answer)))

    response = client.post("/jobs/", json=PAYLOAD)

    (result,) = response.json()["requirements"]
    assert result["evidence"] is None
    assert result["status"] == ("missing" if status == "missing" else "partial")
    assert INVENTED not in response.text


@pytest.mark.parametrize(
    "quote, found",
    [
        ("Python and JavaScript services", "Python and JavaScript services"),
        ("  Python\nand\tJavaScript ", "Python and JavaScript"),
        ("BSc in Computer Science.", "BSc in Computer Science."),
        ("Java", None),  # only inside "JavaScript"
        ("python and javascript", None),
        ("Python and Java services", None),
        (".", None),
        ("  ", None),
        (None, None),
    ],
)
def test_quote_must_be_in_the_cv(quote, found):
    (result,) = check_evidence([requirement(evidence=quote)], CV)

    assert result.evidence == found
    assert result.status == ("met" if found else "partial")


def test_long_quote_is_cut_and_still_from_the_cv():
    cv = "word " * 100

    (result,) = check_evidence([requirement(evidence=cv)], cv)

    assert len(result.evidence) <= MAX_EVIDENCE_CHARS
    assert result.evidence in cv
    assert result.evidence.endswith("word")


@pytest.mark.parametrize(
    "statuses, score",
    [
        ([("must_have", "met")], 100),
        ([("must_have", "missing"), ("nice_to_have", "met")], 25),
        ([("must_have", "met"), ("nice_to_have", "missing")], 75),
        ([("must_have", "partial")], 50),
        # 100 * 3 / 8 = 37.5, rounded half up
        (
            [("must_have", "partial"), ("must_have", "missing")]
            + [("nice_to_have", "missing")] * 2,
            19,
        ),
        ([], 0),
    ],
)
def test_score_formula(statuses, score):
    items = [requirement(importance=i, status=s) for i, s in statuses]

    assert score_requirements(items) == score
    assert score_requirements(items[::-1]) == score


def test_same_statuses_give_the_same_score_whatever_the_model_says(client):
    items = [requirement(evidence="Python").model_dump()]
    scores = []
    for model_score in (10, 90):
        use_analyzer(Mock(return_value=json.dumps(reply(items, model_score))))
        scores.append(client.post("/jobs/", json=PAYLOAD).json()["score"])

    assert scores == [100, 100]


def test_comparison_sees_the_cv_and_cannot_change_the_requirements(client, monkeypatch):
    extracted = [
        {"text": "German", "importance": "nice_to_have"},
        {"text": "Python", "importance": "must_have"},
    ]
    answer = [
        requirement("python", "nice_to_have", "met", "Python").model_dump(),
        requirement("Invented requirement").model_dump(),
        requirement("Another one").model_dump(),
    ]
    compared = use_model(monkeypatch, extracted, reply(answer))

    body = client.post("/jobs/", json=PAYLOAD).json()

    assert compared[0]["cv"] == CV
    assert body["requirements"] == [
        requirement(evidence="Python").model_dump(),
        requirement("German", "nice_to_have", "missing").model_dump(),
    ]
    assert body["score"] == 75


def test_reworded_requirements_are_matched_by_position(client, monkeypatch):
    extracted = [{"text": "Python", "importance": "must_have"}]
    answer = [requirement("Python skills", evidence="Python").model_dump()]
    use_model(monkeypatch, extracted, reply(answer))

    (result,) = client.post("/jobs/", json=PAYLOAD).json()["requirements"]

    assert (result["text"], result["status"]) == ("Python", "met")


def test_a_reordered_reply_is_not_lent_to_another_requirement(client, monkeypatch):
    extracted = [
        {"text": "German", "importance": "must_have"},
        {"text": "Python", "importance": "must_have"},
    ]
    answer = [
        requirement("Python", evidence="Python").model_dump(),
        requirement("Knows German", evidence="Python").model_dump(),
    ]
    use_model(monkeypatch, extracted, reply(answer))

    body = client.post("/jobs/", json=PAYLOAD).json()

    assert [r["status"] for r in body["requirements"]] == ["missing", "met"]


def test_comparison_that_assesses_nothing_is_502(client, monkeypatch):
    extracted = [{"text": "Python", "importance": "must_have"}]
    use_model(monkeypatch, extracted, reply([]))

    response = client.post("/jobs/", json=PAYLOAD)

    assert response.status_code == 502


def test_job_without_requirements_gets_none_made_up(client, monkeypatch):
    use_model(monkeypatch, [], reply([requirement().model_dump()]))

    body = client.post("/jobs/", json=PAYLOAD).json()

    assert body["requirements"] == []
    assert body["score"] == 0


def test_must_haves_survive_the_limit():
    items = [{"text": f"n{n}", "importance": "nice_to_have"} for n in range(40)]
    items += [{"text": " ", "importance": "must_have"}]
    items += [{"text": "Python", "importance": "must_have"}]

    parsed = deepseek_client.RequirementsResponse(requirements=items).requirements

    assert len(parsed) == MAX_REQUIREMENTS
    assert parsed[0].text == "Python"
