"""A cover letter draft for one job (JOB-004): the checks and the service.

The model is told to use only facts from the CV, but that is not relied on. A
sentence with a number that the CV does not have, or with a word of a missing
requirement, is taken out. Names (of technologies, employers and the like) that
the CV does not contain are listed for the user to check: in prose they cannot be
told apart from the name of the company applied to, so they are not removed.

These checks do not understand the text. A false claim worded without a new
number, name or missing requirement passes them.
"""

import logging
import math
import re
import time

from ..budget import budget
from ..concurrency import run_both
from ..config import MAX_INPUT_TOKENS
from ..errors import InputTooLargeError, PromptInjectionError
from ..logs import elapsed_ms
from ..schemas.schemas import (
    DEFAULT_LANGUAGE,
    CoverLetterResponse,
    TailorRequirement,
)
from .analyzer import TOKENS_PER_CHAR
from .tailor import _FUNCTION_WORDS, _tokens, unsupported_terms

logger = logging.getLogger(__name__)

# what only the user knows, e.g. "[why this company interests you]"
PLACEHOLDER = re.compile(r"\[[^\[\]\n]{1,120}\]")
_SENTENCE_END = re.compile(r"(?<=[.!?…])\s+")

# Words of requirement texts that name no skill. Without this, "Experience with
# Docker" would take out every sentence that mentions experience.
_GENERIC_WORDS = frozenset(
    """
    ability advanced degree developer development engineer excellent experience
    familiarity good knowledge least level minimum plus preferred proficiency
    required skill skills software strong team understanding work working year years
    dobro godina godine iskustvo napredno nivo odlično poznavanje prednost rad
    radu razumijevanje razvoj razvoju sposobnost tim timu vještina vještine
    znanje
    """.split()
)

# capitalised in letters without being a name
_SALUTATION_WORDS = frozenset(
    """
    best dear hiring kind madam manager mr mrs ms regards sincerely sir team
    vi vam vas vaš vaša vaše vašem vašeg vaših vašim vašoj vašu poštovani
    """.split()
)


def _sentences(paragraph: str) -> list[str]:
    """Split after ".", "!" or "?", but not before a lower-case word ("e.g. x")."""
    sentences: list[str] = []
    for part in _SENTENCE_END.split(paragraph.strip()):
        if sentences and part[:1].islower():
            sentences[-1] += " " + part
        elif part:
            sentences.append(part)
    return sentences


def _lacking(cv: str, requirements: list[TailorRequirement]) -> set[str]:
    """The words that only a missing requirement has."""
    lacking = {
        form
        for r in requirements
        if r.status == "missing"
        for _, form in _tokens(r.text)
    }
    known = {form for _, form in _tokens(cv)}
    for r in requirements:
        if r.status == "met":
            known.update(form for _, form in _tokens(r.text))
    return lacking - known - _FUNCTION_WORDS - _GENERIC_WORDS


def _looks_like_name(word: str, first: str) -> bool:
    if any(c.isdigit() or c in "+#." for c in word) or any(
        c.isupper() for c in word[1:]
    ):
        return True
    # a capital at the start of a sentence says nothing
    return word[0].isupper() and word != first


def check_letter(
    letter: str, cv: str, requirements: list[TailorRequirement]
) -> CoverLetterResponse:
    """Take out the sentences the CV does not support; list the names to check."""
    lacking = _lacking(cv, requirements)
    paragraphs, removed, flagged = [], [], {}
    for paragraph in letter.splitlines():
        kept = []
        for sentence in _sentences(paragraph):
            # a placeholder is filled in by the user, so it claims nothing
            claim = PLACEHOLDER.sub(" ", sentence)
            new = unsupported_terms(claim, cv)
            if any(c.isdigit() for word in new for c in word) or any(
                form in lacking for _, form in _tokens(claim)
            ):
                removed.append(sentence)
                continue
            kept.append(sentence)
            first = next((word for word, _ in _tokens(claim)), "")
            for word in new:
                if word.casefold() not in _SALUTATION_WORDS and _looks_like_name(
                    word, first
                ):
                    flagged.setdefault(word.casefold(), word)
        # a paragraph that lost every sentence leaves no gap behind
        if kept or not paragraph.strip():
            paragraphs.append(" ".join(kept))
    text = re.sub(r"\n{3,}", "\n\n", "\n".join(paragraphs)).strip()
    return CoverLetterResponse(
        letter=text, removed=removed, flagged=list(flagged.values())
    )


class CoverLetterService:
    def __init__(self, guard, writer, max_input_tokens=MAX_INPUT_TOKENS):
        self._guard = guard
        self._writer = writer
        self._max_input_tokens = max_input_tokens

    def draft(
        self,
        job_desc,
        cv,
        requirements,
        language=DEFAULT_LANGUAGE,
        tone="formal",
        length="full",
    ) -> CoverLetterResponse:
        start = time.perf_counter()
        outcome = "error"
        try:
            response = self._draft(job_desc, cv, requirements, language, tone, length)
            outcome = "success"
            return response
        except Exception as exc:
            outcome = type(exc).__name__
            raise
        finally:
            logger.info(
                "cover letter finished",
                extra={
                    "cv_chars": len(cv),
                    "job_chars": len(job_desc),
                    "latency_ms": elapsed_ms(start),
                    "outcome": outcome,
                },
            )

    def _draft(
        self, job_desc, cv, requirements, language, tone, length
    ) -> CoverLetterResponse:
        texts = "\n".join(r.text for r in requirements)
        chars = len(job_desc) + len(cv) + len(texts)
        if math.ceil(chars * TOKENS_PER_CHAR) > self._max_input_tokens:
            raise InputTooLargeError(
                "text, cv_text and requirements are too long together: the limit is "
                f"{int(self._max_input_tokens / TOKENS_PER_CHAR):,} characters."
            )
        met = [r.text for r in requirements if r.status == "met"]
        if not met:
            # nothing to base a letter on, so nothing is paid for
            return CoverLetterResponse(letter="", removed=[], flagged=[])
        budget.check()
        cv_check, job_check = run_both(self._guard, cv, job_desc)
        if cv_check.result() or job_check.result():
            raise PromptInjectionError()
        # the requirements come from the client, so they are no more trusted
        if self._guard(texts):
            raise PromptInjectionError()
        letter = self._writer(cv, job_desc, met, language, tone, length)
        return check_letter(letter, cv, requirements)
