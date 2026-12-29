"""Rate limits on the paid endpoints, counted separately for each.

A request with a valid session token is counted for that caller, any other for its
client IP. Because anyone can get new tokens, every request is also counted for its
IP against a higher limit. Token issuance is limited per IP.

The counts are held in memory: they belong to one process and restart at zero.
"""

import math
import time
from collections import deque

from starlette.datastructures import Headers

from .. import auth
from .errors import error_response

LIMITED_PATH = "/jobs/"  # "/jobs" only redirects here, so it is not counted twice
TAILOR_PATH = "/jobs/tailor"
COVER_LETTER_PATH = "/jobs/cover-letter"
CV_UPLOAD_PATH = "/api/v1/cv"  # likewise for "/api/v1/cv/"
JOB_URL_PATH = "/api/v1/analyze-url"
SESSION_PATH = "/api/v1/session"
PLAN_PATH = "/api/v1/plan"  # a GET, limited because a license key can be guessed at
LIMITED_PATHS = (
    LIMITED_PATH,
    TAILOR_PATH,
    COVER_LETTER_PATH,
    CV_UPLOAD_PATH,
    JOB_URL_PATH,
)
API_V1_PREFIX = "/api/v1"
JOBS_PREFIX = "/jobs"
MINUTE = 60
DAY = 24 * 60 * MINUTE


def canonical_path(path: str) -> str:
    """/api/v1/jobs/... is the same endpoint as its deprecated alias /jobs/..."""
    if path.startswith(API_V1_PREFIX + JOBS_PREFIX):
        return path.removeprefix(API_V1_PREFIX)
    return path


def clock() -> float:
    return time.monotonic()


def _windows(per_minute: int, per_day: int):
    return (
        (per_minute, MINUTE, "Too many requests: the limit per minute is reached."),
        (per_day, DAY, "The daily request limit is reached."),
    )


class RateLimitMiddleware:
    """Sliding windows. Rejected requests are not counted.

    No lock is needed: nothing is awaited between reading and updating the counts.
    """

    def __init__(
        self,
        app,
        per_minute: int,
        per_day: int,
        ip_per_minute: int,
        ip_per_day: int,
        session_per_minute: int,
        session_per_day: int,
    ):
        self.app = app
        self._client_windows = _windows(per_minute, per_day)
        self._ip_windows = _windows(ip_per_minute, ip_per_day)
        self._session_windows = _windows(session_per_minute, session_per_day)
        self._hits: dict[str, deque] = {}
        self._next_sweep = 0.0

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            return await self.app(scope, receive, send)
        path = canonical_path(scope["path"])
        if scope["method"] == "GET":
            limited = path == PLAN_PATH
        else:
            limited = scope["method"] == "POST" and (
                path == SESSION_PATH or path in LIMITED_PATHS
            )
        if not limited:
            return await self.app(scope, receive, send)

        client = scope.get("client")
        ip = client[0] if client else "unknown"
        if path == SESSION_PATH:
            limits = [(f"{path} ip {ip}", self._session_windows)]
        else:
            header = Headers(scope=scope).get("authorization", "")
            session = auth.from_header(header)
            who = f"caller {session.caller}" if session else f"ip {ip}"
            limits = [
                (f"{path} {who}", self._client_windows),
                (f"{path} all {ip}", self._ip_windows),
            ]
        rejection = self._hit(limits)
        if rejection is None:
            return await self.app(scope, receive, send)

        retry_after, message = rejection
        response = error_response(
            429, "RATE_LIMITED", message, headers={"Retry-After": str(retry_after)}
        )
        await response(scope, receive, send)

    def _hit(self, limits):
        """Count a request under every key, or return (seconds to wait, message)."""
        now = clock()
        self._sweep(now)
        full = []
        for key, windows in limits:
            hits = self._hits.get(key, ())
            while hits and hits[0] <= now - DAY:
                hits.popleft()
            # a window is full while its limit-th newest request is still inside it
            full += [
                (math.ceil(hits[-limit] + seconds - now), message)
                for limit, seconds, message in windows
                if len(hits) >= limit and hits[-limit] + seconds > now
            ]
        if full:
            return max(full)
        for key, _ in limits:
            self._hits.setdefault(key, deque()).append(now)
        return None

    def _sweep(self, now):
        """Once an hour, forget clients with nothing left in either window."""
        if now < self._next_sweep:
            return
        self._next_sweep = now + 60 * MINUTE
        self._hits = {
            key: hits
            for key, hits in self._hits.items()
            if hits and hits[-1] > now - DAY
        }
