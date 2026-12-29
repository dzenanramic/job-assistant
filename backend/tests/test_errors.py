"""The error contract (BE-002). Every provider is stubbed, so nothing uses the network."""

import json
from types import SimpleNamespace
from unittest.mock import Mock
from uuid import UUID

import httpx2
import openai
import pytest
import typesafe_sdk

from job_assistant.api.v1.analyze import get_analysis_service
from job_assistant.clients import deepseek_client
from job_assistant.main import app
from job_assistant.schemas.schemas import (
    MAX_ITEMS,
    AnalysisResponse,
    SuggestionsResponse,
)
from job_assistant.services.analyzer import AnalysisService

PAYLOAD = {
    "text": "We need a Python developer.",
    "cvText": "I have written Python services for the last five years.",
}
SECRET = "account-1234 is out of credit"
REQUEST = httpx2.Request("POST", "https://provider.invalid")

SKILLS = '{"skills": ["Python"], "requirements": []}'
COMPARISON = (
    '{"score": 70, "strengths": ["Python"], "suggestions": ["Add a FastAPI project"]}'
)


def use_service(guard=None, analyzer=None):
    service = AnalysisService(
        guard=guard or Mock(return_value=False), analyzer=analyzer or Mock()
    )
    app.dependency_overrides[get_analysis_service] = lambda: service


def use_model(monkeypatch, *replies):
    """Run the real analyzer against a fake DeepSeek client and suggestion judge."""
    create = Mock(
        side_effect=[
            reply
            if isinstance(reply, Exception)
            else SimpleNamespace(
                choices=[SimpleNamespace(message=SimpleNamespace(content=reply))]
            )
            for reply in replies
        ]
    )
    fake = SimpleNamespace(
        chat=SimpleNamespace(completions=SimpleNamespace(create=create))
    )
    monkeypatch.setattr(deepseek_client, "_client", lambda: fake)
    monkeypatch.setattr(deepseek_client, "are_suggestions_concrete", lambda *a: True)
    use_service(analyzer=deepseek_client.ai_response)
    return create


def assert_error(response, status, code):
    assert response.status_code == status
    body = response.json()
    assert set(body) == {"error"}
    assert set(body["error"]) == {"code", "message", "requestId"}
    assert body["error"]["code"] == code
    UUID(body["error"]["requestId"])
    assert "Traceback" not in response.text
    assert SECRET not in response.text


def status_error(cls, status, headers=None):
    response = httpx2.Response(status, request=REQUEST, headers=headers)
    return cls(SECRET, response=response, body=None)


def test_non_json_reply_is_retried_once_then_502(client, monkeypatch):
    create = use_model(monkeypatch, SKILLS, SKILLS, "not json", "not json")

    assert_error(client.post("/jobs/", json=PAYLOAD), 502, "UPSTREAM_INVALID_RESPONSE")
    assert create.call_count == 4
    retry = create.call_args.kwargs["messages"]
    assert [m["role"] for m in retry] == ["system", "user", "assistant", "user"]
    assert retry[-1]["content"] == deepseek_client.CORRECTION


def test_corrected_reply_succeeds(client, monkeypatch):
    create = use_model(monkeypatch, "not json", SKILLS, SKILLS, COMPARISON)

    response = client.post("/jobs/", json=PAYLOAD)

    assert response.status_code == 200
    assert response.json()["strengths"] == ["Python"]
    assert create.call_count == 4


@pytest.mark.parametrize(
    "comparison",
    [
        "{}",
        "[]",
        None,
        '{"strengths": ["Python"]}',
        '{"score": "high"}',
        '{"score": null}',
        '{"score": true}',
        '{"score": NaN}',
    ],
)
def test_bad_comparison_shape_is_502(client, monkeypatch, comparison):
    use_model(monkeypatch, SKILLS, SKILLS, comparison, comparison)

    assert_error(client.post("/jobs/", json=PAYLOAD), 502, "UPSTREAM_INVALID_RESPONSE")


@pytest.mark.parametrize("reply", ["not json", '{"strengths": []}'])
def test_service_rejects_bad_output_from_any_analyzer(client, reply):
    use_service(analyzer=Mock(return_value=reply))

    assert_error(client.post("/jobs/", json=PAYLOAD), 502, "UPSTREAM_INVALID_RESPONSE")


@pytest.mark.parametrize(
    "score, expected", [(-5, 0), (150, 100), ("85", 85), (72.6, 73)]
)
def test_score_is_clamped(client, score, expected):
    reply = {"score": score, "strengths": ["a"], "suggestions": ["b"]}
    use_service(analyzer=Mock(return_value=json.dumps(reply)))

    assert client.post("/jobs/", json=PAYLOAD).json()["score"] == expected


@pytest.mark.parametrize(
    "exc, status, code",
    [
        (openai.APITimeoutError(REQUEST), 504, "UPSTREAM_TIMEOUT"),
        (
            openai.APIConnectionError(message=SECRET, request=REQUEST),
            503,
            "UPSTREAM_UNAVAILABLE",
        ),
        (status_error(openai.RateLimitError, 429), 429, "UPSTREAM_RATE_LIMITED"),
        (status_error(openai.InternalServerError, 500), 503, "UPSTREAM_UNAVAILABLE"),
        (status_error(openai.AuthenticationError, 401), 502, "UPSTREAM_ERROR"),
        (openai.APIError(SECRET, REQUEST, body=None), 502, "UPSTREAM_ERROR"),
    ],
)
def test_model_provider_errors(client, monkeypatch, exc, status, code):
    use_model(monkeypatch, exc, exc)  # the two extractions run at once

    assert_error(client.post("/jobs/", json=PAYLOAD), status, code)


@pytest.mark.parametrize(
    "exc, status, code",
    [
        (typesafe_sdk.TypeSafeAPITimeoutError(5.0), 504, "UPSTREAM_TIMEOUT"),
        (typesafe_sdk.TypeSafeAPIConnectionError(SECRET), 503, "UPSTREAM_UNAVAILABLE"),
        (
            typesafe_sdk.TypeSafeRateLimitError(429, SECRET, httpx2.Headers()),
            429,
            "UPSTREAM_RATE_LIMITED",
        ),
        (
            typesafe_sdk.TypeSafeInternalServerError(500, SECRET, httpx2.Headers()),
            503,
            "UPSTREAM_UNAVAILABLE",
        ),
        (typesafe_sdk.TypeSafeError(SECRET), 502, "UPSTREAM_ERROR"),
    ],
)
def test_guard_errors_fail_closed(client, exc, status, code):
    analyzer = Mock()
    use_service(guard=Mock(side_effect=exc), analyzer=analyzer)

    assert_error(client.post("/jobs/", json=PAYLOAD), status, code)
    analyzer.assert_not_called()


def test_rate_limit_passes_on_retry_after(client, monkeypatch):
    exc = status_error(openai.RateLimitError, 429, {"retry-after": "7"})
    use_model(monkeypatch, exc, exc)

    assert client.post("/jobs/", json=PAYLOAD).headers["retry-after"] == "7"


def test_unhandled_exception_has_the_same_shape(client, caplog):
    use_service(analyzer=Mock(side_effect=RuntimeError(SECRET)))

    response = client.post(
        "/jobs/", json=PAYLOAD, headers={"Origin": "http://allowed.test"}
    )

    assert_error(response, 500, "INTERNAL_ERROR")
    assert response.headers["access-control-allow-origin"] == "http://allowed.test"
    assert response.json()["error"]["requestId"] in caplog.text
    assert SECRET not in caplog.text


def test_validation_error_does_not_echo_the_input(client):
    response = client.post("/jobs/", json={"text": SECRET})

    assert_error(response, 422, "INVALID_REQUEST")
    assert "cv_text" in response.json()["error"]["message"]


def test_unknown_route_has_the_same_shape(client):
    assert_error(client.get("/nope"), 404, "HTTP_ERROR")


def system_prompt(create):
    return create.call_args.kwargs["messages"][0]["content"]


def test_prompts_carry_the_schema_of_the_models(monkeypatch):
    reply = '{"score": 1, "strengths": ["a"], "suggestions": ["b"]}'
    create = use_model(monkeypatch, reply, reply)

    deepseek_client.compare("", [], [])
    schema = json.dumps(AnalysisResponse.model_json_schema(), ensure_ascii=False)
    assert schema in system_prompt(create)

    deepseek_client.generate_suggestions("cv", [], [])
    schema = json.dumps(SuggestionsResponse.model_json_schema(), ensure_ascii=False)
    assert schema in system_prompt(create)


def test_an_added_field_reaches_the_prompt_and_the_result(monkeypatch):
    class Extended(AnalysisResponse):
        seniority: str

    reply = '{"score": 1, "strengths": ["a"], "suggestions": ["b"], "seniority": "mid"}'
    create = use_model(monkeypatch, reply)
    monkeypatch.setattr(deepseek_client, "AnalysisResponse", Extended)

    result = deepseek_client.compare("", [], [])

    assert '"seniority"' in system_prompt(create)
    assert result["seniority"] == "mid"


@pytest.mark.parametrize("field", ["strengths", "gaps", "suggestions", "flags"])
def test_extra_and_blank_list_items_are_dropped(field):
    items = ["", "  "] + [str(n) for n in range(MAX_ITEMS + 1)]

    result = AnalysisResponse.model_validate(
        {"score": 1, "strengths": ["a"], "suggestions": ["b"], field: items}
    )

    assert getattr(result, field) == items[2:-1]


@pytest.mark.parametrize("field", ["strengths", "suggestions"])
@pytest.mark.parametrize("items", [[], [" "]], ids=["empty", "blank"])
def test_too_few_list_items_are_retried_once_then_502(
    client, monkeypatch, field, items
):
    bad = json.dumps(
        {"score": 1, "strengths": ["a"], "suggestions": ["b"], field: items}
    )
    create = use_model(monkeypatch, SKILLS, SKILLS, bad, bad)

    assert_error(client.post("/jobs/", json=PAYLOAD), 502, "UPSTREAM_INVALID_RESPONSE")
    assert create.call_count == 4
