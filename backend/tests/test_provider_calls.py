"""Concurrency, bounded calls, client reuse and the CV skills cache (BE-013).

Providers are fakes or have their HTTP transport replaced, so nothing uses the network.
"""

import json
import logging
import threading
from functools import partial
from types import SimpleNamespace
from unittest.mock import Mock

import httpx2
import openai
import pytest

from job_assistant import skills_cache
from job_assistant.clients import deepseek_client, jev_client
from job_assistant.logs import JsonFormatter

CV = "CV-MARKER: I have written Python services for the last five years."
JOB = "JOB-MARKER: we need a Python developer."
PAYLOAD = {"text": JOB, "cv_text": CV}
SKILLS = '{"skills": ["Python"], "requirements": []}'
COMPARISON = (
    '{"score": 70, "strengths": ["Python"], "suggestions": ["Add a FastAPI project"]}'
)
WAIT = 5  # only reached if the calls are not concurrent


def reply(content):
    return SimpleNamespace(
        choices=[SimpleNamespace(message=SimpleNamespace(content=content))],
        usage=SimpleNamespace(total_tokens=10),
    )


def use_deepseek(monkeypatch, on_extract=lambda text: None):
    """A fake DeepSeek that records the text of every skill extraction."""
    extracted = []

    def create(messages, **kwargs):
        if "Izvuci" not in messages[0]["content"]:
            return reply(COMPARISON)
        text = messages[1]["content"]
        extracted.append(text)
        on_extract(text)
        return reply(SKILLS)

    create = Mock(side_effect=create)
    fake = SimpleNamespace(
        chat=SimpleNamespace(completions=SimpleNamespace(create=create))
    )
    monkeypatch.setattr(deepseek_client, "_client", lambda: fake)
    monkeypatch.setattr(deepseek_client, "are_suggestions_concrete", lambda *a: True)
    return create, extracted


def use_guard(monkeypatch, guard):
    monkeypatch.setattr("job_assistant.api.v1.analyze.looks_like_injection", guard)


def test_both_guards_and_both_extractions_run_at_once(client, monkeypatch):
    # a barrier only opens when both calls of a pair are waiting at it
    guards = threading.Barrier(2, timeout=WAIT)
    extractions = threading.Barrier(2, timeout=WAIT)
    use_deepseek(monkeypatch, lambda text: extractions.wait())
    use_guard(monkeypatch, lambda text: guards.wait() < 0)

    assert client.post("/jobs/", json=PAYLOAD).status_code == 200


@pytest.mark.parametrize("unsafe", [CV, JOB], ids=["cv", "job ad"])
def test_no_deepseek_call_while_or_after_a_guard_rejects(client, monkeypatch, unsafe):
    """The other guard has already passed by the time this one rejects."""
    create, _ = use_deepseek(monkeypatch)
    passed = threading.Event()

    def guard(text):
        if text != unsafe:
            passed.set()
            return False
        assert passed.wait(WAIT)
        create.assert_not_called()
        return True

    use_guard(monkeypatch, guard)

    response = client.post("/jobs/", json=PAYLOAD)

    assert response.json()["error"]["code"] == "PROMPT_INJECTION"
    create.assert_not_called()


def test_hung_deepseek_is_a_bounded_504(client, monkeypatch):
    """The real OpenAI client, with only its HTTP transport replaced."""
    timeouts = []

    def handler(request):
        timeouts.append(request.extensions["timeout"])
        raise httpx2.ReadTimeout("hung", request=request)

    transport = httpx2.MockTransport(handler)
    monkeypatch.setattr(
        deepseek_client,
        "OpenAI",
        partial(openai.OpenAI, http_client=httpx2.Client(transport=transport)),
    )
    use_guard(monkeypatch, lambda text: False)

    response = client.post("/jobs/", json=PAYLOAD)

    assert response.status_code == 504
    assert response.json()["error"]["code"] == "UPSTREAM_TIMEOUT"
    assert len(timeouts) == 4  # both extractions: the first attempt and one retry
    assert all(set(timeout.values()) == {60.0} for timeout in timeouts)


@pytest.mark.parametrize("module", [deepseek_client, jev_client])
def test_provider_clients_are_reused_until_settings_change(monkeypatch, module):
    first = module._client()

    assert module._client() is first

    monkeypatch.setenv("DEEPSEEK_TIMEOUT_SECONDS", "9")
    monkeypatch.setenv("TYPESAFE_TIMEOUT_SECONDS", "9")
    assert module._client() is not first


def test_same_cv_is_extracted_once(client, monkeypatch):
    _, extracted = use_deepseek(monkeypatch)
    guard = Mock(return_value=False)
    use_guard(monkeypatch, guard)

    first = client.post("/jobs/", json=PAYLOAD)
    second = client.post("/jobs/", json={**PAYLOAD, "text": JOB + " Remote."})

    assert first.json() == second.json()
    assert extracted.count(CV) == 1
    assert len(extracted) == 3  # the CV once and each job ad
    assert guard.call_count == 4  # a cached CV is still checked


def test_cv_skills_are_kept_when_the_job_extraction_fails(client, monkeypatch):
    def fail_on_the_job(text):
        if text == JOB:
            raise openai.APITimeoutError(httpx2.Request("POST", "https://x.invalid"))

    _, extracted = use_deepseek(monkeypatch, fail_on_the_job)
    use_guard(monkeypatch, lambda text: False)

    assert client.post("/jobs/", json=PAYLOAD).status_code == 504
    assert client.post("/jobs/", json=PAYLOAD).status_code == 504

    assert extracted.count(CV) == 1


def test_cache_holds_no_cv_text():
    skills_cache.cv_skills_cache.put(CV, ["Python"])

    assert "CV-MARKER" not in repr(skills_cache.cv_skills_cache._entries)


def test_cache_entries_expire_and_are_limited(monkeypatch):
    now = 1000.0
    monkeypatch.setattr(skills_cache, "clock", lambda: now)
    monkeypatch.setattr(skills_cache, "MAX_ENTRIES", 2)
    cache = skills_cache.SkillsCache()

    for name in ("a", "b", "c"):
        cache.put(name, [name])

    assert cache.get("a") is None  # the oldest made room
    assert cache.get("c") == ["c"]
    now += skills_cache.TTL_SECONDS
    assert cache.get("c") is None
    assert not cache._entries


def test_failed_suggestion_check_is_logged_without_content(monkeypatch, caplog):
    use_deepseek(monkeypatch)
    monkeypatch.setattr(
        deepseek_client,
        "are_suggestions_concrete",
        Mock(side_effect=RuntimeError(f"{CV} {JOB}")),
    )
    caplog.set_level(logging.DEBUG, logger="job_assistant")

    result = json.loads(deepseek_client.ai_response(job_desc=JOB, cv=CV))

    assert result["suggestions"] == ["Add a FastAPI project"]
    assert "suggestion check failed: exception=RuntimeError" in caplog.messages
    written = "".join(JsonFormatter().format(record) for record in caplog.records)
    assert "MARKER" not in written
