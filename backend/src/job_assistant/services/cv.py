"""An uploaded CV: parse, check with the injection guard, keep for a short time."""

import logging
import time

from ..budget import budget
from ..config import get_limit_settings
from ..errors import PromptInjectionError
from ..logs import elapsed_ms
from .cv_parser import parse_cv

logger = logging.getLogger(__name__)


class CvService:
    def __init__(self, guard, store, parser=parse_cv):
        self._guard = guard
        self._store = store
        self._parser = parser

    def upload(self, data: bytes, content_type: str, owner: str) -> tuple[str, str]:
        """Returns (cv_id, text). Nothing is stored unless every check passes."""
        start = time.perf_counter()
        # the guard is a paid call, so none is made once the day's budget is spent
        budget.check()
        text = self._parser(data, content_type, get_limit_settings().max_field_chars)
        # True means an injection; a guard that raises ends the request here
        if self._guard(text):
            raise PromptInjectionError()
        cv_id = self._store.put(text, owner)
        logger.info(
            "cv uploaded",
            extra={"cv_chars": len(text), "latency_ms": elapsed_ms(start)},
        )
        return cv_id, text
