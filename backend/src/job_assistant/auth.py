"""Anonymous session tokens (MOB-004). No accounts: a token only tells callers apart.

A token is `v1.<session id>.<started>.<expires>.<HMAC-SHA256>`. The server keeps no
copy of the tokens it issues. It keeps, for revoked sessions only, a SHA-256 hash of
the session id, in memory and also in REVOKED_TOKENS_FILE if that is set.

Never log a token or a session id.
"""

import base64
import hashlib
import hmac
import secrets
import threading
import time
from typing import NamedTuple

from .config import get_auth_settings

VERSION = "v1"
# renewing keeps the session id, but not for longer than this
SESSION_MAX_AGE_SECONDS = 30 * 24 * 60 * 60

# Used when no TOKEN_SIGNING_KEY is configured. New in every process, so tokens do
# not outlive it; clients then ask for a new one by themselves.
_process_key = secrets.token_bytes(32)


def clock() -> float:
    return time.time()


class Session(NamedTuple):
    caller: str  # the session id: what limits and uploads are kept under
    started: int
    expires: int


def _hash(caller: str) -> str:
    return hashlib.sha256(caller.encode()).hexdigest()


def _sign(payload: str) -> str:
    configured = get_auth_settings().token_signing_key
    key = configured.get_secret_value().encode() if configured else _process_key
    digest = hmac.new(key, payload.encode(), hashlib.sha256).digest()
    return base64.urlsafe_b64encode(digest).decode().rstrip("=")


class Revocations:
    """Hashes of revoked session ids, each kept until its session could not be renewed."""

    def __init__(self):
        self._lock = threading.Lock()  # requests run in a thread pool
        self._entries: dict[str, int] = {}
        self._loaded = None  # the file the entries were read from

    def _load(self):
        """Read the file once. Call with the lock held."""
        path = get_auth_settings().revoked_tokens_file
        if path == self._loaded:
            return
        if path:
            try:
                with open(path, encoding="ascii") as file:
                    for line in file:
                        parts = line.split()
                        # a line cut short by a crash is skipped
                        if len(parts) == 2 and parts[1].isdigit():
                            self._entries[parts[0]] = int(parts[1])
            except FileNotFoundError:
                pass  # nothing revoked yet
        self._loaded = path

    def add(self, hashed: str, until: int) -> None:
        with self._lock:
            self._load()
            now = clock()
            self._entries = {k: v for k, v in self._entries.items() if v > now}
            path = get_auth_settings().revoked_tokens_file
            if path:
                # written before it counts, so a failure is reported to the caller
                with open(path, "a", encoding="ascii") as file:
                    file.write(f"{hashed} {until}\n")
            self._entries[hashed] = until

    def __contains__(self, hashed: str) -> bool:
        with self._lock:
            self._load()
            return hashed in self._entries

    def clear(self) -> None:
        with self._lock:
            self._entries.clear()
            self._loaded = None


revocations = Revocations()


def verify(token: str) -> Session | None:
    """The session of a genuine, unexpired, unrevoked token, otherwise None."""
    payload, _, signature = token.rpartition(".")
    # compared as bytes: compare_digest refuses non-ASCII strings
    if not token.isascii() or not hmac.compare_digest(
        signature.encode(), _sign(payload).encode()
    ):
        return None
    version, _, rest = payload.partition(".")
    if version != VERSION:
        return None
    caller, started, expires = rest.split(".")  # signed here, so well formed
    session = Session(caller, int(started), int(expires))
    if session.expires <= clock() or _hash(caller) in revocations:
        return None
    return session


def from_header(authorization: str) -> Session | None:
    scheme, _, token = authorization.partition(" ")
    return verify(token.strip()) if scheme.lower() == "bearer" else None


def issue(previous: Session | None = None) -> tuple[str, int]:
    """(token, seconds it is valid). With `previous`, the same session continues."""
    now = int(clock())
    if previous and now < previous.started + SESSION_MAX_AGE_SECONDS:
        caller, started = previous.caller, previous.started
    else:
        caller, started = secrets.token_urlsafe(16), now
    ttl = get_auth_settings().token_ttl_seconds
    expires = now + ttl
    if started != now:
        expires = min(expires, started + SESSION_MAX_AGE_SECONDS)
    payload = f"{VERSION}.{caller}.{started}.{expires}"
    return f"{payload}.{_sign(payload)}", expires - now


def revoke(session: Session) -> None:
    """Reject every token of this session, renewed ones included."""
    revocations.add(_hash(session.caller), session.started + SESSION_MAX_AGE_SECONDS)
