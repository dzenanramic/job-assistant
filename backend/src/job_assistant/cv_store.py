"""Uploaded CV texts, kept in memory for a short time under an unguessable id.
Only the caller who uploaded a text can read or delete it.

Per process and never written to disk. A text is removed when it expires, when
the client deletes it, when newer uploads push it out, or on restart.
"""

import secrets
import threading
import time

TTL_SECONDS = 60 * 60
MAX_ENTRIES = 100


def clock() -> float:
    return time.monotonic()


class CvStore:
    def __init__(self):
        self._lock = threading.Lock()  # requests run in a thread pool
        # oldest first, which is also the order in which they expire
        self._entries: dict[str, tuple[float, str, str]] = {}  # + owner

    def _expire(self):
        now = clock()
        while self._entries:
            key = next(iter(self._entries))
            if self._entries[key][0] > now:
                break
            del self._entries[key]

    def put(self, text: str, owner: str) -> str:
        cv_id = secrets.token_urlsafe(32)
        with self._lock:
            self._expire()
            while len(self._entries) >= MAX_ENTRIES:
                del self._entries[next(iter(self._entries))]
            self._entries[cv_id] = (clock() + TTL_SECONDS, text, owner)
        return cv_id

    def get(self, cv_id: str, owner: str) -> tuple[str, int] | None:
        """(text, seconds left), or None. Reading does not extend the time."""
        with self._lock:
            self._expire()
            entry = self._entries.get(cv_id)
        if entry is None or entry[2] != owner:
            return None
        return entry[1], int(entry[0] - clock())

    def delete(self, cv_id: str, owner: str) -> None:
        """Does nothing to another caller's text."""
        with self._lock:
            entry = self._entries.get(cv_id)
            if entry is not None and entry[2] == owner:
                del self._entries[cv_id]

    def purge(self) -> None:
        """Drop what has expired, so that an idle server does not keep it."""
        with self._lock:
            self._expire()

    def clear(self) -> None:
        with self._lock:
            self._entries.clear()


cv_store = CvStore()
