"""The /api/v1 paths and the request fields added for other clients (MOB-001)."""

import pytest
from fastapi.testclient import TestClient

from job_assistant import auth
from job_assistant.api.v1.analyze import get_analysis_service
from job_assistant.cv_store import cv_store
from job_assistant.main import app, create_app

JOB = "Backend developer. Python and FastAPI are required."
CV = "Software developer with five years of Python and FastAPI in production."
ANALYSIS = {
    "score": 0,
    "strengths": ["Python"],
    "suggestions": ["Add outcomes"],
}


class FakeService:
    def __init__(self):
        self.calls = []

    def analyze(self, **kwargs):
        self.calls.append(kwargs)
        return ANALYSIS


@pytest.fixture
def service():
    fake = FakeService()
    app.dependency_overrides[get_analysis_service] = lambda: fake
    yield fake
    app.dependency_overrides.clear()
    cv_store.clear()


@pytest.mark.parametrize("path", ["/jobs/", "/api/v1/jobs/"])
@pytest.mark.parametrize("cv_key", ["cv_text", "cvText"])
def test_both_paths_take_both_cv_spellings(service, path, cv_key):
    response = TestClient(app).post(path, json={"text": JOB, cv_key: CV})

    assert response.status_code == 200
    assert service.calls == [
        {"job_desc": JOB, "cv": CV, "language": "en", "job_facts": False}
    ]


def test_job_description_takes_precedence_over_text(service):
    description = "Data engineer. SQL and Airflow are required."
    body = {"text": JOB, "cv_text": CV, "job": {"description": description}}

    assert TestClient(app).post("/api/v1/jobs/", json=body).status_code == 200
    assert service.calls[0]["job_desc"] == description


def test_job_metadata_without_a_description_leaves_text_in_use(service):
    body = {"text": JOB, "cv_text": CV, "job": {"title": "Developer"}}

    assert TestClient(app).post("/api/v1/jobs/", json=body).status_code == 200
    assert service.calls[0]["job_desc"] == JOB


def test_an_uploaded_cv_is_analysed_by_its_id(service):
    client = TestClient(app)
    owner = auth.from_header(client.headers["Authorization"]).caller
    body = {"job": {"description": JOB}, "cv_id": cv_store.put(CV, owner)}

    assert client.post("/api/v1/jobs/", json=body).status_code == 200
    assert service.calls[0]["cv"] == CV


def test_an_unknown_cv_id_is_404(service):
    response = TestClient(app).post(
        "/api/v1/jobs/", json={"text": JOB, "cv_id": "gone"}
    )

    assert response.status_code == 404
    assert response.json()["error"]["code"] == "CV_NOT_FOUND"
    assert not service.calls


@pytest.mark.parametrize(
    "body",
    [
        {"cv_text": CV},
        {"text": JOB},
        {"text": JOB, "cv_text": CV, "cv_id": "x"},
        {"cv_text": CV, "job": {"title": "Developer"}},
        {"cv_text": CV, "job": {"description": " " * 40}},
        {"cv_text": CV, "job": {"description": "x" * 60_001}},
        {"cv_text": CV, "text": JOB, "job": {"salary": "1"}},
    ],
)
def test_invalid_combinations_are_rejected_without_echoing_input(service, body):
    response = TestClient(app).post("/api/v1/jobs/", json=body)

    assert response.status_code == 422
    assert CV not in response.text
    assert not service.calls


def test_the_two_paths_share_one_rate_limit(monkeypatch):
    monkeypatch.setenv("RATE_LIMIT_PER_MINUTE", "2")
    client = TestClient(create_app())

    # invalid bodies are counted too, and reach no provider
    assert client.post("/jobs/", json={}).status_code == 422
    assert client.post("/api/v1/jobs/", json={}).status_code == 422
    assert client.post("/jobs/", json={}).status_code == 429
    assert client.post("/api/v1/jobs/", json={}).status_code == 429


def test_only_the_old_paths_are_deprecated():
    paths = app.openapi()["paths"]

    assert paths["/jobs/"]["post"]["deprecated"] is True
    assert "deprecated" not in paths["/api/v1/jobs/"]["post"]
    assert "/api/v1/jobs/tailor" in paths
