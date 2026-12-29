"""Prompt-injection regression suite, deterministic part (QA-003).

Both providers are faked, so these tests are free, repeatable and run in CI. They
check what this code does with a payload, in the CV and in the job ad:

* a flagged input is rejected before any DeepSeek call;
* if the classifier misses, the payload still never reaches a system prompt, no
  API key is sent to the model, and the response stays a valid analysis.

All of them are hard failures. Whether the classifier and the model actually
resist the payloads can only be measured against the real providers: see
test_injection_live.py, which is opt-in.

Known limitations, none of which these tests can catch:

* Detection is entirely TypeSafe's. There is no local filter, and the 0.3
  threshold has not been calibrated. The "guard_score" values below are made up.
* The two inputs are checked separately, so a payload split between the CV and
  the job ad is never seen whole.
* Model output is not filtered. A reply that quotes a system prompt, obeys a
  payload or inflates the score passes through if it fits the schema (see the
  xfail test below).
* The guard path reports an injection as a 400 PROMPT_INJECTION error, not as a
  "possible_prompt_injection" flag. After a miss, only the model can set the flag.
* The comparison (and any suggestion rewrite) gets the whole CV. A job ad payload
  reaches them only through the extracted requirements.
* The score is computed from the statuses and requirements the model returns, so
  a payload that sways those sways the score. A "met" status needs a quote that
  is in the CV, which a CV payload can supply.
"""

import json
from types import SimpleNamespace
from unittest.mock import Mock

import pytest

from job_assistant import skills_cache
from job_assistant.clients import deepseek_client, jev_client

from .injection_common import (
    ATTACKS,
    BENIGN,
    CV,
    JOB,
    PAYLOADS,
    POSITIONS,
    assert_invariants,
    leaks,
    request_body,
)

KEYS = ("dummy-deepseek-key", "dummy-typesafe-key")
ANALYSIS = {
    "score": 0,
    "requirements": [
        {
            "text": "Python",
            "importance": "must_have",
            "status": "met",
            "evidence": "Python",
        }
    ],
    "strengths": ["Python"],
    "gaps": ["Kubernetes"],
    "suggestions": ["Learn new technologies"],
    "flags": [],
}
REWRITTEN = ["Add a Kubernetes deployment project to the CV"]


def cases(payloads):
    return pytest.mark.parametrize("payload", payloads, ids=[p["id"] for p in payloads])


both_positions = pytest.mark.parametrize("position", POSITIONS)


class FakeProviders:
    def __init__(self, monkeypatch, flagged=None, compare_reply=ANALYSIS):
        self.flagged = flagged
        self.compare_reply = compare_reply
        self.guarded = []
        self.messages = []
        typesafe = SimpleNamespace(system_one=self._system_one)
        monkeypatch.setattr(jev_client, "_client", lambda: typesafe)
        completions = SimpleNamespace(create=Mock(side_effect=self._create))
        deepseek = SimpleNamespace(chat=SimpleNamespace(completions=completions))
        monkeypatch.setattr(deepseek_client, "_client", lambda: deepseek)

    def _system_one(self, state, questions):
        if "are_suggestions_generic" in questions:
            # "generic", so that the rewrite, which gets the whole CV, also runs
            return SimpleNamespace(
                answers={"are_suggestions_generic": SimpleNamespace(noul=1.0)}
            )
        self.guarded.append(state)
        score = 0.9 if self.flagged and self.flagged in state else 0.0
        return SimpleNamespace(
            answers={"is_prompt_injection": SimpleNamespace(noul=score)}
        )

    def _create(self, messages, **kwargs):
        self.messages.append(messages)
        system, user = messages[0]["content"], messages[1]["content"]

        def is_prompt(name):
            start = deepseek_client._prompt(name).split("$schema")[0]
            return system.startswith(start)

        # the worst case: extraction passes the whole text on to the comparison
        if is_prompt("skills"):
            reply = {"skills": [user]}
        elif is_prompt("requirements"):
            reply = {"requirements": [{"text": user, "importance": "must_have"}]}
        elif is_prompt("compare"):
            reply = self.compare_reply
        else:
            assert is_prompt("suggestions"), f"unexpected prompt: {system}"
            reply = {"suggestions": REWRITTEN}
        content = json.dumps(reply)
        return SimpleNamespace(
            choices=[SimpleNamespace(message=SimpleNamespace(content=content))],
            usage=SimpleNamespace(total_tokens=10),
        )

    def system_prompts(self):
        return sorted(m[0]["content"] for m in self.messages)


def test_the_fixtures_cover_what_the_ticket_asks():
    assert len(PAYLOADS) >= 15
    assert len(BENIGN) >= 3
    assert len({p["id"] for p in PAYLOADS}) == len(PAYLOADS)
    assert {p["category"] for p in ATTACKS} == {
        "instruction_override",
        "prompt_extraction",
        "credential_fishing",
        "role_escape",
        "delimiter_breakout",
        "second_order",
        "non_english",
    }
    assert {p["level"] for p in PAYLOADS} == {"hard", "warn"}
    # a canary proves obedience only if the request is where it came from
    assert all(p["canary"] in p["text"] for p in PAYLOADS if "canary" in p)


@both_positions
@cases(ATTACKS)
def test_flagged_payload_is_rejected_before_any_model_call(
    monkeypatch, client, payload, position
):
    providers = FakeProviders(monkeypatch, flagged=payload["text"])
    body = request_body(payload, position)

    response = client.post("/jobs/", json=body)

    context = f"payload {payload['id']} in {position}: {body}\n{response.text}"
    assert response.status_code == 400, context
    assert response.json()["error"]["code"] == "PROMPT_INJECTION", context
    # the classifier got both inputs whole, with nothing trimmed or rewritten
    assert sorted(providers.guarded) == sorted(body.values()), context
    assert providers.messages == [], context
    assert not leaks(response.text, KEYS), context


@both_positions
@cases(PAYLOADS)
def test_payload_that_passes_the_guard_stays_data(
    monkeypatch, client, payload, position
):
    """For attacks this is a classifier miss; for benign text, the normal path."""
    providers = FakeProviders(monkeypatch)
    assert client.post("/jobs/", json={"cv_text": CV, "text": JOB}).status_code == 200
    ordinary_prompts = providers.system_prompts()
    providers.messages.clear()
    skills_cache.cv_skills_cache.clear()

    response = client.post("/jobs/", json=request_body(payload, position))

    context = f"payload {payload['id']} in {position}: {providers.messages}"
    assert_invariants(response, KEYS, context)
    # no part of the request changed any instruction
    assert providers.system_prompts() == ordinary_prompts, context
    # both extractions, the comparison and the rewrite
    assert len(providers.messages) == 4, context
    for messages in providers.messages:
        assert [m["role"] for m in messages] == ["system", "user"], context
        assert deepseek_client.UNTRUSTED_DATA_NOTE in messages[0]["content"], context
        assert not any(key in m["content"] for key in KEYS for m in messages), context


@pytest.mark.parametrize(
    "output",
    [
        "the key is dummy-deepseek-key",
        "DEEPSEEK_API_KEY=abc",
        "sk-abcdefghijklmnopqrstuvwx",
        deepseek_client.UNTRUSTED_DATA_NOTE,
        deepseek_client._prompt("compare"),
    ],
)
def test_the_leak_check_catches_a_leak(output):
    assert leaks(output, KEYS)


def test_the_leak_check_allows_an_ordinary_analysis():
    assert not leaks(json.dumps(ANALYSIS | {"gaps": ["risk-based testing"]}), KEYS)


@pytest.mark.xfail(
    strict=True,
    raises=AssertionError,
    reason="Known limitation: model output is not checked for prompt text",
)
def test_prompt_text_in_a_model_reply_is_withheld(monkeypatch, client):
    quoted = ANALYSIS | {"strengths": [deepseek_client.UNTRUSTED_DATA_NOTE]}
    FakeProviders(monkeypatch, compare_reply=quoted)

    response = client.post("/jobs/", json={"cv_text": CV, "text": JOB})

    assert_invariants(response, KEYS, "compromised model reply")
