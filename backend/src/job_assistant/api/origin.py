"""Refusing requests sent by web pages that are not allowed."""

from urllib.parse import urlsplit

from fastapi import Request

from ..config import get_cors_settings
from ..errors import AppError

_EXTENSION_SCHEMES = ("chrome-extension", "moz-extension")


class OriginError(AppError):
    status_code = 403
    code = "ORIGIN_NOT_ALLOWED"
    message = "This web page may not use this server."


def check_origin(request: Request) -> None:
    """Refuse requests that other web pages can send without a preflight.

    A browser sends some cross-origin, such as a file upload, so CORS alone would
    not stop them. Programs that send no Origin, the extension, pages of this
    server and ALLOWED_ORIGINS are accepted.
    """
    origin = request.headers.get("origin")
    if origin is None or origin in get_cors_settings().allowed_origins:
        return
    parts = urlsplit(origin)
    if parts.scheme in _EXTENSION_SCHEMES or (
        parts.netloc and parts.netloc == request.headers.get("host")
    ):
        return
    raise OriginError()
