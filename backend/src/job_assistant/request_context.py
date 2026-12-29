"""What is known about the request being handled: its id, caller and what it has used.

All live in context variables, so they are not passed through function
arguments. A new thread does not inherit them by itself; see concurrency.py.
"""

import threading
import time
from contextlib import contextmanager
from contextvars import ContextVar


class Usage:
    """Token and latency sums of one request. Shared by its parallel calls."""

    def __init__(self):
        self._lock = threading.Lock()
        self.totals = {
            "prompt_tokens": 0,
            "completion_tokens": 0,
            "total_tokens": 0,
            "guard_latency_ms": 0,
            "model_latency_ms": 0,
        }

    def add(self, **amounts: int) -> None:
        with self._lock:
            for name, amount in amounts.items():
                self.totals[name] += amount


request_id: ContextVar[str | None] = ContextVar("request_id", default=None)
usage: ContextVar[Usage | None] = ContextVar("usage", default=None)


# the session id of an authenticated request; never log it
caller: ContextVar[str | None] = ContextVar("caller", default=None)


def add_usage(**amounts: int) -> None:
    """Add to the current request's sums; does nothing outside a request."""
    current = usage.get()
    if current is not None:
        current.add(**amounts)


@contextmanager
def timed(name: str):
    """Add the time spent inside, also by a call that fails, to the sum `name`."""
    start = time.perf_counter()
    try:
        yield
    finally:
        add_usage(**{name: round((time.perf_counter() - start) * 1000)})
