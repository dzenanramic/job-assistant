"""The job's conditions read for the user's preferences (JOB-007)."""

import json
from unittest.mock import Mock

import openai
import pytest
from fastapi.testclient import TestClient

from job_assistant.api.v1.analyze import get_analysis_service
from job_assistant.clients import deepseek_client
from job_assistant.main import app
from job_assistant.schemas.schemas import AnalysisResponse, JobFacts
from job_assistant.services.analyzer import AnalysisService
from job_assistant.services.job_facts import check_facts

AD = (
    "Backend developer in Belgrade. Work on site, five days a week. "
    "Salary 3.000 - 4.000 EUR gross per month. Permanent contract. "
    "Fluent German is required."
)
CV = "Software developer with five years of Python and FastAPI in production."
ANALYSIS = json.dumps(
    {"score": 70, "strengths": ["Python"], "suggestions": ["Add outcomes"]}
)
SALARY_QUOTE = "Salary 3.000 - 4.000 EUR gross per month."


def salary(quote=SALARY_QUOTE, **values):
    fields = {
        "min": 3000,
        "max": 4000,
        "currency": "EUR",
        "period": "month",
        "basis": "gross",
        **values,
    }
    return JobFacts(salary={**fields, "quote": quote})


def facts():
    return JobFacts(
        work_model={"values": ["on_site", "on_site"], "quote": "Work on site"},
        locations=[{"name": "Belgrade", "aliases": ["Beograd"], "quote": AD[:30]}],
        salary={**salary().salary.model_dump()},
        contract={"values": ["permanent"], "quote": "Permanent  contract"},
        seniority={"values": ["senior"], "quote": "We want a senior"},
        languages=[{"code": "DE", "quote": "Fluent German is required"}],
    )


def test_facts_without_a_quote_from_the_ad_are_dropped():
    checked = check_facts(facts(), AD)

    assert checked.work_model.values == ["on_site"]
    assert checked.locations[0].name == "Belgrade"
    assert checked.contract.quote == "Permanent contract"
    assert checked.seniority is None  # the quote is made up
    assert [language.code for language in checked.languages] == ["de"]
    assert checked.salary.model_dump() == salary().salary.model_dump()


def test_a_location_must_be_named_by_its_quote():
    given = JobFacts(locations=[{"name": "Berlin", "quote": "Work on site"}])

    assert check_facts(given, AD).locations == []


@pytest.mark.parametrize(
    "values",
    [{"min": 5000, "max": None}, {"max": 9000}, {"min": 4000, "max": 3000}],
)
def test_a_salary_whose_amounts_are_not_in_the_quote_is_dropped(values):
    assert check_facts(salary(**values), AD).salary is None


@pytest.mark.parametrize(
    ("quote", "expected"),
    [
        ("Salary 3000 - 4000", (None, None, None)),
        ("Plata 3 000 - 4 000 € neto mjesečno", ("EUR", "month", None)),
        ("3-4k EUR per year, gross or net", ("EUR", "year", None)),
        ("EUR 3,000.00 - 4,000.00 bruto monthly", ("EUR", "month", "gross")),
    ],
)
def test_currency_period_and_basis_must_be_named_by_the_quote(quote, expected):
    period = "year" if "year" in quote else "month"
    checked = check_facts(salary(quote, period=period), quote).salary

    assert (checked.min, checked.max) == (3000, 4000)
    assert (checked.currency, checked.period, checked.basis) == expected


def test_the_facts_are_not_in_the_format_the_comparison_is_asked_for():
    assert "facts" not in AnalysisResponse.model_json_schema()["properties"]


def test_long_lists_are_cut():
    location = {"name": "a", "quote": "a", "aliases": ["b"] * 20}
    given = JobFacts(locations=[location] * 20)

    assert len(given.locations) == 5
    assert len(given.locations[0].aliases) == 6


def test_extraction_sends_the_ad_as_data(monkeypatch):
    complete = Mock(return_value=facts().model_dump_json())
    monkeypatch.setattr(deepseek_client, "_complete", complete)

    assert deepseek_client.extract_job_facts(AD) == facts()
    system, user = complete.call_args.args[0]
    assert AD not in system["content"]
    assert user["content"] == AD


def post(reader, **extra):
    analyzer = Mock(return_value=ANALYSIS)
    app.dependency_overrides[get_analysis_service] = lambda: AnalysisService(
        guard=Mock(return_value=False), analyzer=analyzer, facts_reader=reader
    )
    try:
        return TestClient(app).post(
            "/api/v1/jobs/", json={"text": AD, "cv_text": CV, **extra}
        )
    finally:
        app.dependency_overrides.clear()


def test_facts_are_read_only_when_asked_for():
    reader = Mock(return_value=facts())

    body = post(reader).json()

    assert body["facts"] is None
    reader.assert_not_called()


def test_the_facts_come_with_the_same_analysis():
    without = post(Mock()).json()
    body = post(Mock(return_value=facts()), job_facts=True).json()

    assert body["facts"]["salary"]["quote"] == SALARY_QUOTE
    assert {**body, "facts": None} == without


@pytest.mark.parametrize(
    "error", [openai.APIConnectionError(request=Mock()), RuntimeError(AD)]
)
def test_failing_to_read_the_facts_keeps_the_analysis(error, caplog):
    response = post(Mock(side_effect=error), job_facts=True)

    assert response.status_code == 200
    assert response.json()["facts"] is None
    assert response.json()["score"] == 70
    assert "Belgrade" not in caplog.text
