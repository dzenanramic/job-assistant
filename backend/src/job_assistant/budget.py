"""The daily DeepSeek token budgets, per caller and for all together, and counts.

The counts are held in memory: they belong to one process, restart at zero and are
not shared between instances. That is enough for a single instance; more would
need Redis or a database. They reset at midnight UTC.
"""

import threading
from datetime import datetime, timedelta, timezone

from .config import get_limit_settings
from .errors import CallerBudgetError, DailyBudgetError
from .request_context import caller


def now() -> datetime:
    return datetime.now(timezone.utc)


class TokenBudget:
    def __init__(self):
        self._lock = threading.Lock()  # requests run in a thread pool
        self._day = None
        self._counts = {}
        self._callers = {}  # caller -> total tokens today

    def _today(self) -> dict:
        """Today's counts, started afresh on a new day. Call with the lock held."""
        today = now().date()
        if today != self._day:
            self._day = today
            self._callers = {}
            self._counts = dict.fromkeys(
                (
                    "requests",
                    "errors",
                    "prompt_tokens",
                    "completion_tokens",
                    "total_tokens",
                ),
                0,
            )
        return self._counts

    def add(self, total: int, prompt: int = 0, completion: int = 0) -> None:
        with self._lock:
            counts = self._today()
            counts["total_tokens"] += total
            counts["prompt_tokens"] += prompt
            counts["completion_tokens"] += completion
            current = caller.get()
            if current is not None:
                self._callers[current] = self._callers.get(current, 0) + total

    def count_request(self, failed: bool) -> None:
        with self._lock:
            counts = self._today()
            counts["requests"] += 1
            counts["errors"] += failed

    def snapshot(self) -> dict:
        with self._lock:
            counts = self._today()
            return {"date": self._day.isoformat(), **counts}

    def _spent(self):
        """The error for whichever budget is used up, or None."""
        limits = get_limit_settings()
        with self._lock:
            if self._today()["total_tokens"] >= limits.daily_token_budget:
                return DailyBudgetError
            current = caller.get()
            if (
                current is not None
                and self._callers.get(current, 0) >= limits.caller_daily_token_budget
            ):
                return CallerBudgetError
        return None

    def exhausted(self) -> bool:
        return self._spent() is not None

    def check(self) -> None:
        """Raise DailyBudgetError if no more model calls may be made today."""
        error = self._spent()
        if error:
            current = now()
            midnight = datetime.combine(
                current.date() + timedelta(days=1), datetime.min.time(), timezone.utc
            )
            raise error(int((midnight - current).total_seconds()) + 1)


budget = TokenBudget()
