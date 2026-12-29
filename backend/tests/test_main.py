import re
from pathlib import Path

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from job_assistant import __version__
from job_assistant.api.openapi import ANALYSIS_EXAMPLE
from job_assistant.main import create_app
from job_assistant.schemas.schemas import AnalysisResponse, JobContext
from job_assistant.services.requirements import score_requirements


@pytest.fixture
def client():
    return TestClient(create_app())


@pytest.fixture
def schema(client):
    return client.get("/openapi.json").json()


def test_create_app_returns_app_without_the_scaffold_route():
    app = create_app()

    assert isinstance(app, FastAPI)
    assert TestClient(app).get("/").status_code == 404


def test_health_reports_configured_providers(client):
    response = client.get("/health")

    body = response.json()
    assert response.status_code == 200
    assert body.pop("uptime_seconds") >= 0
    assert body == {
        "status": "ok",
        "version": __version__,
        "configured": {"deepseek": True, "typesafe": True},
    }
    assert "dummy" not in response.text


@pytest.mark.parametrize("value", ["", None])
def test_health_is_degraded_without_a_key(client, monkeypatch, value):
    if value is None:
        monkeypatch.delenv("TYPESAFE_API_KEY")
    else:
        monkeypatch.setenv("TYPESAFE_API_KEY", value)

    response = client.get("/health")

    assert response.status_code == 200
    assert response.json()["status"] == "degraded"
    assert response.json()["configured"] == {"deepseek": True, "typesafe": False}
    assert "dummy" not in response.text


def test_health_counts_uptime(monkeypatch):
    now = [100.0]
    monkeypatch.setattr("time.monotonic", lambda: now[0])
    client = TestClient(create_app())
    now[0] = 165.9

    assert client.get("/health").json()["uptime_seconds"] == 65


def test_version_matches_pyproject():
    pyproject = (Path(__file__).parent.parent / "pyproject.toml").read_text()

    assert re.search(r'^version = "(.+)"$', pyproject, re.M)[1] == __version__


def test_docs_are_served(client):
    assert client.get("/docs").status_code == 200


def test_schema_has_metadata_descriptions_and_examples(schema):
    info = schema["info"]
    assert info["title"] == "Job Assistant API"
    assert info["version"] == __version__
    assert info["description"] and info["contact"]
    assert [tag["name"] for tag in schema["tags"]] == [
        "Job analysis",
        "CV upload",
        "Session",
        "Plan",
        "Service",
    ]

    operation = schema["paths"]["/jobs/"]["post"]
    assert operation["summary"] and operation["description"]
    example = operation["responses"]["200"]["content"]["application/json"]["example"]
    # FastAPI leaves null values out of the schema, so compare the parsed forms
    parsed = AnalysisResponse.model_validate(example)
    assert parsed == AnalysisResponse.model_validate(ANALYSIS_EXAMPLE)
    assert schema["components"]["schemas"]["AnalyzeRequest"]["examples"]


def test_schema_declares_the_error_responses(schema):
    responses = schema["paths"]["/jobs/"]["post"]["responses"]

    for status in ("400", "413", "422", "429", "500", "502", "503", "504"):
        content = responses[status]["content"]["application/json"]
        assert content["schema"] == {"$ref": "#/components/schemas/ErrorResponse"}
        assert content["examples"]


def test_examples_are_valid():
    request = JobContext.model_json_schema()["examples"][0]
    JobContext.model_validate(request)

    analysis = AnalysisResponse.model_validate(ANALYSIS_EXAMPLE)
    assert analysis.score == score_requirements(analysis.requirements)
    for item in analysis.requirements:
        assert item.evidence is None or item.evidence in request["cv_text"]
