"""The analysis service: size and budget checks, guard, analysis, parsing."""

import logging
import math
import time

from pydantic import ValidationError

from ..budget import budget
from ..concurrency import run_both
from ..config import MAX_INPUT_TOKENS
from ..errors import (
    InputTooLargeError,
    InvalidModelResponseError,
    PromptInjectionError,
)
from ..logs import elapsed_ms
from ..schemas.schemas import (
    DEFAULT_LANGUAGE,
    AnalysisResponse,
    AnalyzeResult,
    JobFacts,
)
from .job_facts import check_facts
from .requirements import check_evidence, score_requirements

logger = logging.getLogger(__name__)


# MAX_INPUT_TOKENS is the default budget for the CV and job ad together. It limits cost, not context size:
# deepseek-flash takes 1M tokens (api-docs.deepseek.com/quick_start/pricing).
# DeepSeek estimates 0.3 token per English character and 0.6 per Chinese one
# (.../quick_start/token_usage). Using 0.6:
#   60,000 tokens / 0.6 = 100,000 characters for both inputs together.
# The prompts add only about 1,000 tokens, far below the context window.
TOKENS_PER_CHAR = 0.6
MAX_INPUT_CHARS = int(MAX_INPUT_TOKENS / TOKENS_PER_CHAR)


class AnalysisService:
    def __init__(
        self, guard, analyzer, max_input_tokens=MAX_INPUT_TOKENS, facts_reader=None
    ):
        self._max_input_tokens = max_input_tokens
        self._guard = guard
        self._analyzer = analyzer
        self._facts_reader = facts_reader

    def analyze(
        self, job_desc, cv, language=DEFAULT_LANGUAGE, job_facts=False
    ) -> AnalyzeResult:
        start = time.perf_counter()
        outcome = "error"
        try:
            response = self._analyze(job_desc, cv, language, job_facts)
            outcome = "success"
            return response
        except Exception as exc:
            outcome = type(exc).__name__
            raise
        finally:
            logger.info(
                "analysis finished",
                extra={
                    "cv_chars": len(cv),
                    "job_chars": len(job_desc),
                    "latency_ms": elapsed_ms(start),
                    "outcome": outcome,
                },
            )

    def _analyze(self, job_desc, cv, language, job_facts) -> AnalyzeResult:
        # checked first: the guard is a paid call too
        if (
            math.ceil((len(job_desc) + len(cv)) * TOKENS_PER_CHAR)
            > self._max_input_tokens
        ):
            raise InputTooLargeError(
                "text and cv_text are too long together: the limit is "
                f"{int(self._max_input_tokens / TOKENS_PER_CHAR):,} characters."
            )
        # before the guard, so that no paid call at all is made once it is spent
        budget.check()
        # the guard returns True for an injection; the job ad is scraped from a
        # third-party page, so it is checked as well as the CV
        # Both checks run at once, and no analysis starts before both have passed.
        # A check that raises ends the request here, so the guard fails closed.
        cv_check, job_check = run_both(self._guard, cv, job_desc)
        if cv_check.result() or job_check.result():
            raise PromptInjectionError()
        facts = None
        if job_facts and self._facts_reader:
            # the two calls are independent: the CV plays no part in the facts, and
            # the facts play no part in the score
            analysis_call, facts_call = run_both(
                lambda call: call(),
                lambda: self._analyzer(job_desc=job_desc, cv=cv, language=language),
                lambda: self._read_facts(job_desc),
            )
            result, facts = analysis_call.result(), facts_call.result()
        else:
            result = self._analyzer(job_desc=job_desc, cv=cv, language=language)
        try:
            parsed = AnalysisResponse.model_validate_json(result)
        except ValidationError:
            # the validation error quotes model output, so it is not chained
            raise InvalidModelResponseError() from None
        response = AnalyzeResult(**parsed.model_dump(), facts=facts)
        if response.requirements:
            response.requirements = check_evidence(response.requirements, cv)
            response.score = score_requirements(response.requirements)
        return response

    def _read_facts(self, job_desc) -> JobFacts | None:
        """None on any failure: the analysis is worth keeping without the facts."""
        try:
            return check_facts(self._facts_reader(job_desc), job_desc)
        except Exception as exc:
            # the type alone: a message could quote the ad
            logger.warning("job facts not read: exception=%s", type(exc).__name__)
            return None
