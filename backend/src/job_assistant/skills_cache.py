"""The skills extracted from recent CVs, so that one CV is not extracted per job ad.

Held in memory, per process. The key is a hash of the CV text: the CV itself is
never stored.
"""

import hashlib
import threading
import time

TTL_SECONDS = 15 * 60
MAX_ENTRIES = 100


def clock() -> float:
    return time.monotonic()


def _key(cv: str) -> str:
    # surrogatepass: JSON can carry lone surrogates, which plain UTF-8 refuses
    return hashlib.sha256(cv.encode("utf-8", "surrogatepass")).hexdigest()


class SkillsCache:
    def __init__(self):
        self._lock = threading.Lock()  # requests run in a thread pool
        # oldest first, which is also the order in which they expire
        self._entries: dict[str, tuple[float, tuple]] = {}

    def _expire(self):
        now = clock()
        while self._entries:
            key = next(iter(self._entries))
            if self._entries[key][0] > now:
                break
            del self._entries[key]

    def get(self, cv: str) -> list | None:
        with self._lock:
            self._expire()
            entry = self._entries.get(_key(cv))
        return None if entry is None else list(entry[1])

    def put(self, cv: str, skills: list) -> None:
        key = _key(cv)
        with self._lock:
            self._expire()
            self._entries.pop(key, None)  # so that it moves to the end
            while len(self._entries) >= MAX_ENTRIES:
                del self._entries[next(iter(self._entries))]
            self._entries[key] = (clock() + TTL_SECONDS, tuple(skills))

    def clear(self) -> None:
        with self._lock:
            self._entries.clear()


cv_skills_cache = SkillsCache()
