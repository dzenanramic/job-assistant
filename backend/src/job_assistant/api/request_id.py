"""Gives each request an id, and counts the analyses for GET /stats."""

import logging
import time
import uuid

from starlette.datastructures import Headers, MutableHeaders

from ..budget import budget
from ..logs import elapsed_ms
from ..request_context import Usage, request_id, usage
from .rate_limit import (
    COVER_LETTER_PATH,
    LIMITED_PATH,
    TAILOR_PATH,
    canonical_path,
)

HEADER = "X-Request-ID"

logger = logging.getLogger(__name__)


def _id_from(value: str) -> str:
    """The client's id if it is a UUID, otherwise a new one.

    Nothing else is accepted: the value is written to every log line, so free
    text would let a client put content or secrets into the logs.
    """
    try:
        return str(uuid.UUID(value))
    except ValueError:
        return str(uuid.uuid4())


class RequestIdMiddleware:
    """Outermost, so that every response and log line has the id."""

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            return await self.app(scope, receive, send)

        current = _id_from(Headers(scope=scope).get(HEADER, ""))
        sums = Usage()
        id_token, usage_token = request_id.set(current), usage.set(sums)
        start = time.perf_counter()
        status = 500  # stays if no response is started

        async def send_with_id(message):
            nonlocal status
            if message["type"] == "http.response.start":
                status = message["status"]
                MutableHeaders(scope=message)[HEADER] = current
            await send(message)

        try:
            await self.app(scope, receive, send_with_id)
        finally:
            if scope["method"] == "POST" and canonical_path(scope["path"]) in (
                LIMITED_PATH,
                TAILOR_PATH,
                COVER_LETTER_PATH,
            ):
                budget.count_request(failed=status >= 400)
                logger.info(
                    "request finished",
                    extra={
                        "status": status,
                        "latency_ms": elapsed_ms(start),
                        **sums.totals,
                    },
                )
            request_id.reset(id_token)
            usage.reset(usage_token)
