"""CV rewrites for one job (JOB-003): the checks and the service.

The model is told not to invent anything, but that is not relied on. An edit is
kept only if its `original` is in the CV, and every word and number of
`suggested` that the CV does not contain is reported. Reporting all new words,
not a guess at which are names, means no new number, employer or technology can
pass unnoticed. The price is that ordinary new words are reported too.
"""

import logging
import math
import re
import time
import unicodedata

from ..budget import budget
from ..concurrency import run_both
from ..config import MAX_INPUT_TOKENS
from ..errors import InputTooLargeError, PromptInjectionError
from ..logs import elapsed_ms
from ..schemas.schemas import (
    DEFAULT_LANGUAGE,
    MAX_EDITS,
    CvEdit,
    TailorRequirement,
    TailorResponse,
)
from .analyzer import TOKENS_PER_CHAR

logger = logging.getLogger(__name__)

# an edit is a line or a sentence of the CV, not a section of it
MIN_ORIGINAL_CHARS = 10
MAX_ORIGINAL_CHARS = 600
MAX_SUGGESTED_CHARS = 800
MAX_REASON_CHARS = 300

# A number with its separators and percent sign, or a word. "+", "#" and "." are
# kept so that C++, C# and .NET differ from C and NET.
_TOKEN = re.compile(r"\d+(?:[.,]\d+)*(?:\s?%|\+)?(?!\w)|\.?\w[\w+#]*(?:\.\w[\w+#]*)*")

# Words that carry no claim (English and Bosnian/Croatian/Serbian). Deliberately
# only articles, conjunctions, prepositions, pronouns and auxiliaries. No name of
# a technology belongs here: not "go", for one.
_FUNCTION_WORDS = frozenset(
    """
    a an the and or but nor of to in on at for with from by as into onto over under
    through within across between about after before during while than then that
    this these those which who whose where when how is are was were be been being
    am has have had having do does did i my me we our us it its their them they he
    she his her also both each well such including using via per
    i u na za sa s o od do iz po uz kao te pa ali ili da je su sam si smo ste bio
    bila bili bilo se koji koja koje kroz pri prema tokom nakon prije među što sto
    moj moja moje naš naša naše njihov ovaj ova ovo taj ta to
    """.split()
)


def _tokens(text: str):
    """(as written, comparison form) for each word and number."""
    for match in _TOKEN.finditer(unicodedata.normalize("NFKC", text)):
        word = match.group()
        yield word, "".join(word.split()).casefold()


def unsupported_terms(suggested: str, cv: str) -> list[str]:
    """The words and numbers of `suggested` that the CV does not contain."""
    known = {form for _, form in _tokens(cv)}
    found = {}
    for word, form in _tokens(suggested):
        # an upper-case one can be a name: "IT", "AS"
        is_function_word = form in _FUNCTION_WORDS and not (
            len(word) > 1 and word.isupper()
        )
        if form not in known and not is_function_word:
            found.setdefault(form, word)
    return list(found.values())


def _key(text: str) -> str:
    return " ".join(text.split()).casefold()


def _original_in_cv(original: str, cv: str) -> str | None:
    """`original` with whitespace collapsed, if the CV has it as whole words."""
    original = " ".join(original.split())
    if not MIN_ORIGINAL_CHARS <= len(original) <= MAX_ORIGINAL_CHARS:
        return None
    start = r"(?<!\w)" if re.match(r"\w", original[0]) else ""
    end = r"(?!\w)" if re.match(r"\w", original[-1]) else ""
    if not re.search(start + re.escape(original) + end, " ".join(cv.split())):
        return None
    return original


def check_edits(
    proposed: list[dict], cv: str, requirements: list[TailorRequirement]
) -> list[CvEdit]:
    """Keep the edits of real CV text for a requirement the CV shows; flag the rest.

    Dropped: an `original` that is not in the CV, a requirement that was not sent
    or is missing (that is a question for the user, not a rewrite), a rewrite
    that adds a word of a missing requirement (that would be a claim), no change,
    and a second edit of the same text.
    """
    lacking = {
        form
        for r in requirements
        if r.status == "missing"
        for _, form in _tokens(r.text)
    }
    shown = {_key(r.text): r.text for r in requirements if r.status != "missing"}
    edits, seen = [], set()
    for edit in proposed:
        original = _original_in_cv(edit["original"], cv)
        suggested = edit["suggested"].strip()
        requirement = shown.get(_key(edit["requirement"]))
        if (
            original is None
            or requirement is None
            or not suggested
            or len(suggested) > MAX_SUGGESTED_CHARS
            or " ".join(suggested.split()) == original
            or original in seen
        ):
            continue
        flagged = unsupported_terms(suggested, cv)
        if any(form in lacking for word in flagged for _, form in _tokens(word)):
            continue
        seen.add(original)
        edits.append(
            CvEdit(
                original=original,
                suggested=suggested,
                reason=edit["reason"].strip()[:MAX_REASON_CHARS],
                requirement=requirement,
                flagged=flagged,
            )
        )
    return edits[:MAX_EDITS]


class TailorService:
    def __init__(self, guard, proposer, max_input_tokens=MAX_INPUT_TOKENS):
        self._guard = guard
        self._proposer = proposer
        self._max_input_tokens = max_input_tokens

    def tailor(
        self, job_desc, cv, requirements, language=DEFAULT_LANGUAGE
    ) -> TailorResponse:
        start = time.perf_counter()
        outcome = "error"
        try:
            response = self._tailor(job_desc, cv, requirements, language)
            outcome = "success"
            return response
        except Exception as exc:
            outcome = type(exc).__name__
            raise
        finally:
            logger.info(
                "tailoring finished",
                extra={
                    "cv_chars": len(cv),
                    "job_chars": len(job_desc),
                    "latency_ms": elapsed_ms(start),
                    "outcome": outcome,
                },
            )

    def _tailor(self, job_desc, cv, requirements, language) -> TailorResponse:
        texts = "\n".join(r.text for r in requirements)
        chars = len(job_desc) + len(cv) + len(texts)
        if math.ceil(chars * TOKENS_PER_CHAR) > self._max_input_tokens:
            raise InputTooLargeError(
                "text, cv_text and requirements are too long together: the limit is "
                f"{int(self._max_input_tokens / TOKENS_PER_CHAR):,} characters."
            )
        missing = [r.text for r in requirements if r.status == "missing"]
        shown = [r for r in requirements if r.status != "missing"]
        if not shown:
            # nothing in the CV to rewrite, so nothing is paid for
            return TailorResponse(edits=[], missing=missing)
        budget.check()
        cv_check, job_check = run_both(self._guard, cv, job_desc)
        if cv_check.result() or job_check.result():
            raise PromptInjectionError()
        # the requirements come from the client, so they are no more trusted
        if self._guard(texts):
            raise PromptInjectionError()
        proposed = self._proposer(
            cv, job_desc, [r.model_dump() for r in shown], language
        )
        return TailorResponse(
            edits=check_edits(proposed, cv, requirements), missing=missing
        )
