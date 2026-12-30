"""Who may use which paid feature, and how often (PAY-001).

There are no accounts. A free caller is counted under the random install id its client
sends, or its session without one, and under its network, because an install id can be
thrown away. A paying caller is counted under the license key.

With BILLING_ENABLED off, everything is unlimited and nothing is stored.
"""

import hashlib
import hmac
import ipaddress
import re
import threading
import time
from contextlib import contextmanager
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta, timezone
from typing import Literal

from .. import usage_store
from ..clients.polar_client import License
from ..config import get_auth_settings, get_billing_settings
from ..errors import (
    FreeDraftLimitError,
    FreeLimitError,
    FreeNetworkLimitError,
    LicenseCheckError,
    ProLimitError,
    ProRequiredError,
)

Feature = Literal["analysis", "tailor", "cover_letter"]
FEATURES: tuple[Feature, ...] = ("analysis", "tailor", "cover_letter")

# How long an answer from Polar is reused: a refund takes effect within an hour.
VALID_SECONDS = 60 * 60
INVALID_SECONDS = 5 * 60
# a paying user goes on for this long when Polar cannot be reached
GRACE_SECONDS = 24 * 60 * 60
MAX_CACHED = 10_000

_KEY = re.compile(r"[A-Za-z0-9_-]{8,128}")
_INSTALL_ID = re.compile(r"[0-9a-f-]{36}")


def now() -> datetime:
    return datetime.now(timezone.utc)


def clock() -> float:
    return time.monotonic()


def _week_start() -> date:
    today = now().date()
    return today - timedelta(days=today.weekday())


def _month_start() -> date:
    return now().date().replace(day=1)


def period(plan: str, feature: Feature) -> Literal["week", "month"]:
    """Free analyses are counted per week, everything else per month (UTC)."""
    return "week" if plan == "free" and feature == "analysis" else "month"


def _period_start(plan: str, feature: Feature) -> date:
    return _week_start() if period(plan, feature) == "week" else _month_start()


def next_reset(plan: str, feature: Feature) -> date:
    if period(plan, feature) == "week":
        return _week_start() + timedelta(days=7)
    return (_month_start() + timedelta(days=32)).replace(day=1)


def pass_uses() -> dict[Feature, int]:
    """What a pass gives per month."""
    settings = get_billing_settings()
    drafts = settings.pro_drafts_per_month
    return {
        "analysis": settings.pro_analyses_per_month,
        "tailor": drafts,
        "cover_letter": drafts,
    }


def _subject(kind: str, value: str) -> str:
    """What is stored instead of the value. Keyed, so it cannot be looked up by trying
    every IP address."""
    key = get_auth_settings().token_signing_key.get_secret_value().encode()
    return hmac.new(key, f"usage:{kind}:{value}".encode(), hashlib.sha256).hexdigest()


def _network(ip: str) -> str:
    """An IPv6 customer usually has a whole /64 to pick addresses from."""
    try:
        address = ipaddress.ip_address(ip)
    except ValueError:
        return ip
    if address.version == 4:
        return ip
    if address.ipv4_mapped:
        return str(address.ipv4_mapped)
    return str(ipaddress.ip_network((address, 64), strict=False))


class LicenseCache:
    """Polar's recent answers, in memory, by hash of the key."""

    def __init__(self):
        self._lock = threading.Lock()  # requests run in a thread pool
        self._entries: dict[str, tuple[float, License]] = {}

    def check(self, key: str, ask) -> License:
        hashed = _subject("license", key)
        with self._lock:
            checked, known = self._entries.get(hashed, (0.0, None))
        age = clock() - checked
        if known and age < (VALID_SECONDS if known.valid else INVALID_SECONDS):
            return self._unexpired(known)
        try:
            answer = ask(key)
        except LicenseCheckError:
            if known and known.valid and age < GRACE_SECONDS:
                return self._unexpired(known)
            raise
        with self._lock:
            self._entries.pop(hashed, None)
            while len(self._entries) >= MAX_CACHED:
                del self._entries[next(iter(self._entries))]
            self._entries[hashed] = (clock(), answer)
        return self._unexpired(answer)

    @staticmethod
    def _unexpired(license: License) -> License:
        if license.expires_at and license.expires_at <= now():
            return License(valid=False)
        return license

    def clear(self) -> None:
        with self._lock:
            self._entries.clear()


license_cache = LicenseCache()


@dataclass(frozen=True)
class Access:
    """What one caller is entitled to. `limits` maps each feature to
    {stored subject: uses per period}; it is empty when nothing is limited."""

    plan: Literal["unlimited", "free", "pro"] = "unlimited"
    license: Literal["none", "valid", "invalid"] = "none"
    pass_ends: datetime | None = None
    limits: dict[Feature, dict[str, int]] = field(default_factory=dict)


def find_access(
    ask_license, caller: str, ip: str, license_key: str = "", install_id: str = ""
) -> Access:
    settings = get_billing_settings()
    if not settings.billing_enabled:
        return Access()

    status: Literal["none", "invalid"] = "none"
    license_key = license_key.strip()
    if license_key:
        known = License(valid=False)
        if _KEY.fullmatch(license_key):
            known = license_cache.check(license_key, ask_license)
        if known.valid:
            subject = _subject("license", license_key)
            return Access(
                plan="pro",
                license="valid",
                pass_ends=known.expires_at,
                limits={
                    feature: {subject: uses} for feature, uses in pass_uses().items()
                },
            )
        # an ended pass falls back to the free plan
        status = "invalid"

    if _INSTALL_ID.fullmatch(install_id):
        own = _subject("install", install_id)
    else:
        own = _subject("session", caller)
    network = _subject("network", _network(ip))
    limits: dict[Feature, dict[str, int]] = {
        "analysis": {
            own: settings.free_analyses_per_week,
            network: settings.free_analyses_per_network_per_week,
        }
    }
    if settings.free_drafts_per_month:
        drafts = {
            own: settings.free_drafts_per_month,
            network: settings.free_drafts_per_network_per_month,
        }
        limits["tailor"] = limits["cover_letter"] = drafts
    return Access(plan="free", license=status, limits=limits)


@contextmanager
def use(access: Access, feature: Feature):
    """Count one use of `feature` around the work. Work that fails is not counted.

    Counted before the work and not after, so that parallel requests cannot all get in
    on the last free analysis.
    """
    if access.plan == "unlimited":
        yield
        return
    limits = access.limits.get(feature)
    if limits is None:
        raise ProRequiredError()
    start = _period_start(access.plan, feature).isoformat()
    # weeks and months are in one table, so what is still running of either is kept
    oldest = min(_week_start(), _month_start()).isoformat()
    full = usage_store.reserve(limits, feature, start, oldest)
    if full:
        if access.plan == "pro":
            raise ProLimitError()
        if feature != "analysis":
            raise FreeDraftLimitError()
        own = next(iter(limits))
        raise FreeLimitError() if full == own else FreeNetworkLimitError()
    try:
        yield
    except BaseException:
        usage_store.refund(limits, feature, start)
        raise


def allowance(access: Access, feature: Feature) -> tuple[int, int]:
    """(uses left in this period, uses per period)."""
    limits = access.limits.get(feature)
    if not limits:
        return 0, 0
    start = _period_start(access.plan, feature).isoformat()
    left = min(
        limit - usage_store.count(subject, feature, start)
        for subject, limit in limits.items()
    )
    return max(left, 0), next(iter(limits.values()))
