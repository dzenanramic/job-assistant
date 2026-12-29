"""License keys sold through Polar (https://polar.sh), the merchant of record.

Uses the customer-portal endpoint, which takes the key itself and no access token, so
this server holds no payment secret:
https://polar.sh/docs/api-reference/customer-portal/license-keys/validate

Never log a license key.
"""

import json
import logging
import time
import urllib.error
import urllib.request
from datetime import datetime
from typing import NamedTuple

from ..config import get_billing_settings
from ..errors import LicenseCheckError
from ..logs import elapsed_ms

logger = logging.getLogger(__name__)

API_VERSION = "2026-10"
TIMEOUT_SECONDS = 5


class License(NamedTuple):
    valid: bool
    expires_at: datetime | None = None  # None: does not expire by itself


def _post(url: str, body: dict) -> tuple[int, bytes]:
    request = urllib.request.Request(
        url,
        data=json.dumps(body).encode(),
        headers={
            "Content-Type": "application/json",
            "Accept": "application/json",
            "Polar-Version": API_VERSION,
            "User-Agent": "license-check/1.0",
        },
    )
    try:
        with urllib.request.urlopen(request, timeout=TIMEOUT_SECONDS) as response:
            return response.status, response.read()
    except urllib.error.HTTPError as error:
        with error:
            return error.code, b""


def check_license(key: str) -> License:
    """Whether Polar accepts this key. Raises LicenseCheckError without an answer."""
    settings = get_billing_settings()
    start = time.perf_counter()
    status = None
    try:
        status, raw = _post(
            f"{settings.polar_api_url}/v1/customer-portal/license-keys/validate",
            {
                "key": key,
                "organization_id": str(settings.polar_organization_id),
                "benefit_id": str(settings.polar_benefit_id),
            },
        )
        # unknown, revoked, disabled, expired, or of another product
        if status == 404:
            return License(valid=False)
        if status != 200:
            raise ValueError
        body = json.loads(raw)
        if body["status"] != "granted":
            return License(valid=False)
        expires = body["expires_at"]
        # Python 3.10 does not read the "Z" suffix
        parsed = expires and datetime.fromisoformat(expires.replace("Z", "+00:00"))
        if parsed and parsed.tzinfo is None:
            raise ValueError
        return License(valid=True, expires_at=parsed or None)
    except (OSError, ValueError, KeyError, TypeError, AttributeError):
        # not chained: the request holds the key
        raise LicenseCheckError() from None
    finally:
        logger.info(
            "license check finished",
            extra={"status": status, "latency_ms": elapsed_ms(start)},
        )
