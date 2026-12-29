"""DeepSeek access: the prompts and the chain of calls that analyses a CV."""

import json
import logging
import time
from functools import lru_cache
from pathlib import Path
from string import Template
from typing import Any, List

from openai import OpenAI
from pydantic import BaseModel

from ..budget import budget
from ..concurrency import run_both
from ..config import get_provider_settings, get_settings
from ..errors import InvalidModelResponseError
from ..logs import elapsed_ms
from ..request_context import add_usage, timed
from ..schemas.schemas import (
    DEFAULT_LANGUAGE,
    AnalysisResponse,
    FullLetter,
    JobFacts,
    Language,
    LetterLength,
    ProposedEdits,
    RequirementsResponse,
    ShortLetter,
    SuggestionsResponse,
    Tone,
)
from ..skills_cache import cv_skills_cache
from .jev_client import are_suggestions_concrete


logger = logging.getLogger(__name__)


@lru_cache(maxsize=1)
def _build_client(factory, api_key, base_url, timeout, max_retries) -> OpenAI:
    """One client, and so one connection pool, for as long as the settings hold."""
    return factory(
        api_key=api_key, base_url=base_url, timeout=timeout, max_retries=max_retries
    )


def _client() -> OpenAI:
    settings = get_settings()
    provider = get_provider_settings()
    return _build_client(
        OpenAI,
        settings.deepseek_api_key.get_secret_value(),
        provider.deepseek_base_url,
        provider.deepseek_timeout_seconds,
        provider.deepseek_max_retries,
    )


class _Skills(BaseModel):
    skills: List[Any]


PROMPTS_DIR = Path(__file__).parent / "prompts"


def _prompt(name) -> str:
    return (PROMPTS_DIR / f"{name}.txt").read_text(encoding="utf-8").strip()


def _prompt_for(name, model) -> str:
    """The prompt, with the JSON schema of the model its reply is validated by."""
    schema = json.dumps(model.model_json_schema(), ensure_ascii=False)
    return Template(_prompt(name)).substitute(schema=schema)


CORRECTION = _prompt("correction")


# Untrusted text is only ever sent as the user message, never put into a system
# prompt. This tells the model to treat that message as data.
UNTRUSTED_DATA_NOTE = _prompt("untrusted_data_note")


# completes "piši na ... jeziku" in prompts/language.txt
LANGUAGE_NAMES: dict[Language, str] = {
    "en": "engleskom",
    "bs": "bosanskom",
    "hr": "hrvatskom",
    "sr": "srpskom (latinica)",
}


# complete "Ton: ..." and "Dužina: ..." in prompts/cover_letter.txt
TONES: dict[Tone, str] = {
    "formal": "formalan i profesionalan",
    "friendly": "srdačan i neposredan, ali profesionalan",
}
LETTER_LENGTHS: dict[LetterLength, tuple[str, type[BaseModel]]] = {
    "short": (
        "kratka poruka od 50 do 90 riječi, u najviše dva odlomka",
        ShortLetter,
    ),
    "full": (
        "cijelo pismo od 180 do 300 riječi, s pozdravom, tri do četiri odlomka i potpisom",
        FullLetter,
    ),
}


def _in_language(system: str, language: Language) -> str:
    """For every prompt whose reply the user reads.

    The skills prompt has none: its reply is only input to other calls, and the
    cached skills then serve every language.
    """
    name = LANGUAGE_NAMES[language]  # only a fixed name ever reaches a prompt
    return f"{system}\n\n{Template(_prompt('language')).substitute(language=name)}"


def _record_usage(response) -> dict:
    """Count the reply's tokens; return them for the log, None where not reported."""
    usage = getattr(response, "usage", None)
    tokens = {}
    for name in ("prompt_tokens", "completion_tokens", "total_tokens"):
        value = getattr(usage, name, None)
        tokens[name] = value if isinstance(value, int) else None
    if tokens["total_tokens"] is None:
        logger.warning("DeepSeek reply without token usage; not counted in the budget")
        return tokens
    counted = {name: value or 0 for name, value in tokens.items()}
    budget.add(
        counted["total_tokens"],
        counted["prompt_tokens"],
        counted["completion_tokens"],
    )
    add_usage(**counted)
    return tokens


def _complete(messages) -> str:
    # every DeepSeek call goes through here, including corrective retries
    budget.check()
    model = get_provider_settings().deepseek_model
    start = time.perf_counter()
    with timed("model_latency_ms"):
        response = _client().chat.completions.create(
            model=model,
            messages=messages,
            response_format={"type": "json_object"},
        )
    tokens = _record_usage(response)
    try:
        reply = response.choices[0].message.content or ""
    except (AttributeError, IndexError, TypeError):
        reply = ""
    logger.info(
        "DeepSeek call finished",
        extra={
            "model": model,
            **tokens,
            "latency_ms": elapsed_ms(start),
            "reply_chars": len(reply),
        },
    )
    return reply


def _chat(system, user, schema) -> dict:
    """Return the reply validated against `schema`, asking once for a correction."""
    messages = [
        {"role": "system", "content": f"{system}\n\n{UNTRUSTED_DATA_NOTE}"},
        {"role": "user", "content": user},
    ]
    for _ in range(2):
        reply = _complete(messages)
        try:
            return schema.model_validate_json(reply).model_dump()
        except ValueError:
            # the validation error quotes the reply, so it is not logged
            logger.warning("DeepSeek reply did not match the expected format")
            messages = messages + [
                {"role": "assistant", "content": reply},
                {"role": "user", "content": CORRECTION},
            ]
    raise InvalidModelResponseError()


def extract_skills(text):
    return _chat(_prompt("skills"), text, _Skills)["skills"]


def extract_requirements(text, language=DEFAULT_LANGUAGE):
    system = _prompt_for("requirements", RequirementsResponse)
    return _chat(_in_language(system, language), text, RequirementsResponse)[
        "requirements"
    ]


def extract_job_facts(job_desc) -> JobFacts:
    """The job's conditions as the model reads them; services/job_facts.py checks them."""
    system = _prompt_for("job_facts", JobFacts)
    return JobFacts.model_validate(_chat(system, job_desc, JobFacts))


def compare(cv, cv_skills, requirements, language=DEFAULT_LANGUAGE):
    return _chat(
        _in_language(_prompt_for("compare", AnalysisResponse), language),
        # not escaped, so that the model can quote the CV exactly as written
        json.dumps(
            {"cv": cv, "cv_skills": cv_skills, "requirements": requirements},
            ensure_ascii=False,
        ),
        AnalysisResponse,
    )


def _assessed(requirements, replies) -> list:
    """The extracted requirements, with the status and evidence the comparison gave.

    Their list and importance come from the extraction alone: the comparison cannot
    add, drop or downgrade one. Replies are matched by text, or by position when the
    text was reworded; a requirement without a reply counts as missing.
    """

    def key(item):
        return " ".join(item["text"].split()).casefold()

    by_text = {key(reply): reply for reply in replies}
    found = [by_text.get(key(requirement)) for requirement in requirements]
    if len(replies) == len(requirements):
        # a reply that names another requirement is never taken by position
        named = {key(requirement) for requirement in requirements}
        found = [
            match or (None if key(reply) in named else reply)
            for match, reply in zip(found, replies)
        ]
    if requirements and not any(found):
        raise InvalidModelResponseError()
    return [
        {
            **requirement,
            "status": match["status"] if match else "missing",
            "evidence": match["evidence"] if match else None,
        }
        for requirement, match in zip(requirements, found)
    ]


def generate_suggestions(cv, cv_skills, gaps, language=DEFAULT_LANGUAGE):
    """Kreira konkretne prijedloge koristeći i cijeli CV tekst, a ne samo vještine."""
    return _chat(
        _in_language(_prompt_for("suggestions", SuggestionsResponse), language),
        json.dumps({"cv": cv, "cv_skills": cv_skills, "gaps": gaps}),
        SuggestionsResponse,
    )["suggestions"]


def _extract_both(cv, job_desc, language) -> tuple[list, list]:
    """The CV's skills and the job ad's requirements; the former may be cached."""
    cv_skills = cv_skills_cache.get(cv)
    if cv_skills is not None:
        return cv_skills, extract_requirements(job_desc, language)
    cv_call, job_call = run_both(
        lambda call: call[0](*call[1:]),
        (extract_skills, cv),
        (extract_requirements, job_desc, language),
    )
    # kept even if the job ad failed: these tokens are already paid for
    if cv_call.exception() is None:
        cv_skills_cache.put(cv, cv_call.result())
    return cv_call.result(), job_call.result()


def ai_response(job_desc, cv, language=DEFAULT_LANGUAGE):
    cv_skills, requirements = _extract_both(cv, job_desc, language)
    result = compare(cv, cv_skills, requirements, language)
    result["requirements"] = _assessed(requirements, result["requirements"])
    if not requirements:
        result["score"] = 0  # there is nothing to score
    job_skills = [requirement["text"] for requirement in requirements]
    try:
        concrete = are_suggestions_concrete(
            cv_skills, job_skills, result.get("suggestions", [])
        )
    except Exception as exc:
        logger.warning("suggestion check failed: exception=%s", type(exc).__name__)
        concrete = bool(result.get("suggestions"))
    # an optional improvement: once the budget is spent, keep what was paid for
    if not concrete and not budget.exhausted():
        result["suggestions"] = generate_suggestions(
            cv, cv_skills, result.get("gaps", []), language
        )
    return json.dumps(result)


def propose_edits(cv, job_desc, requirements, language=DEFAULT_LANGUAGE) -> list:
    """CV rewrites as the model proposes them; services/tailor.py checks them."""
    # only the reason follows the result language: a rewrite stays in the CV's
    system = Template(_prompt("tailor")).substitute(
        schema=json.dumps(ProposedEdits.model_json_schema(), ensure_ascii=False),
        language=LANGUAGE_NAMES[language],
    )
    return _chat(
        system,
        json.dumps(
            {"cv": cv, "job_ad": job_desc, "requirements": requirements},
            ensure_ascii=False,
        ),
        ProposedEdits,
    )["edits"]


def write_cover_letter(cv, job_desc, met_requirements, language, tone, length) -> str:
    """A draft as the model writes it; services/cover_letter.py checks it."""
    description, model = LETTER_LENGTHS[length]
    system = Template(_prompt("cover_letter")).substitute(
        schema=json.dumps(model.model_json_schema(), ensure_ascii=False),
        language=LANGUAGE_NAMES[language],
        tone=TONES[tone],
        length=description,
    )
    return _chat(
        system,
        json.dumps(
            {"cv": cv, "job_ad": job_desc, "met_requirements": met_requirements},
            ensure_ascii=False,
        ),
        model,
    )["letter"]
