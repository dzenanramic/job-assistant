"""The error contract: {"error": {"code", "message", "requestId"}}.

Messages are fixed text written here. Provider messages and exception details never
reach the client, and are not logged either, because they can quote the CV.
"""

import logging
import traceback
import uuid

import openai
import typesafe_sdk
from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException

from ..errors import AppError, InvalidModelResponseError
from ..request_context import request_id

logger = logging.getLogger(__name__)

RATE_LIMITED = (
    429,
    "UPSTREAM_RATE_LIMITED",
    "The analysis service is busy. Please wait a moment and try again.",
)
TIMEOUT = (
    504,
    "UPSTREAM_TIMEOUT",
    "The analysis service took too long to respond. Please try again.",
)
UNAVAILABLE = (
    503,
    "UPSTREAM_UNAVAILABLE",
    "The analysis service is unavailable. Please try again shortly.",
)
REJECTED = (
    502,
    "UPSTREAM_ERROR",
    "The analysis service could not process the request.",
)
INVALID = (
    InvalidModelResponseError.status_code,
    InvalidModelResponseError.code,
    InvalidModelResponseError.message,
)


def error_response(status_code, code, message, exc=None, headers=None) -> JSONResponse:
    current = request_id.get() or str(uuid.uuid4())
    logger.warning(
        "request failed: requestId=%s code=%s status=%s exception=%s",
        current,
        code,
        status_code,
        type(exc).__name__,
        extra={"code": code, "status": status_code},
    )
    return JSONResponse(
        {"error": {"code": code, "message": message, "requestId": current}},
        status_code=status_code,
        headers=headers,
    )


def _retry_after(headers) -> dict:
    value = headers.get("retry-after", "")
    return {"Retry-After": value} if value.isdecimal() else {}


def _app_error(request: Request, exc: AppError):
    return error_response(exc.status_code, exc.code, exc.message, exc, exc.headers)


def _openai_error(request: Request, exc: openai.APIError):
    headers = None
    # APITimeoutError is a subclass of APIConnectionError, so it is checked first
    if isinstance(exc, openai.APITimeoutError):
        error = TIMEOUT
    elif isinstance(exc, openai.APIConnectionError):
        error = UNAVAILABLE
    elif isinstance(exc, openai.RateLimitError):
        error, headers = RATE_LIMITED, _retry_after(exc.response.headers)
    elif isinstance(exc, openai.APIResponseValidationError):
        error = INVALID
    elif isinstance(exc, openai.InternalServerError):
        error = UNAVAILABLE
    else:
        error = REJECTED
    return error_response(*error, exc=exc, headers=headers)


def _typesafe_error(request: Request, exc: typesafe_sdk.TypeSafeError):
    headers = None
    if isinstance(exc, typesafe_sdk.TypeSafeAPITimeoutError):
        error = TIMEOUT
    elif isinstance(exc, typesafe_sdk.TypeSafeAPIConnectionError):
        error = UNAVAILABLE
    elif isinstance(exc, typesafe_sdk.TypeSafeRateLimitError):
        error, headers = RATE_LIMITED, _retry_after(exc.headers)
    elif isinstance(exc, typesafe_sdk.TypeSafeAPIResponseValidationError):
        error = INVALID
    elif isinstance(exc, typesafe_sdk.TypeSafeInternalServerError):
        error = UNAVAILABLE
    else:
        error = REJECTED
    return error_response(*error, exc=exc, headers=headers)


def _validation_error(request: Request, exc: RequestValidationError):
    # only the location and reason: the rejected input can be the whole CV
    problems = "; ".join(
        f"{'.'.join(str(part) for part in e['loc'])}: {e['msg']}" for e in exc.errors()
    )
    return error_response(422, "INVALID_REQUEST", f"Invalid request: {problems}", exc)


def _http_error(request: Request, exc: HTTPException):
    return error_response(
        exc.status_code, "HTTP_ERROR", str(exc.detail), exc, exc.headers
    )


async def _unhandled_errors(request: Request, call_next):
    try:
        return await call_next(request)
    except Exception as exc:
        # stack frames only, without the exception message
        logger.error(
            "unhandled %s\n%s",
            type(exc).__name__,
            "".join(traceback.format_tb(exc.__traceback__)),
        )
        return error_response(
            AppError.status_code, AppError.code, AppError.message, exc
        )


def register_error_handlers(app: FastAPI) -> None:
    """Call before adding CORS, so that 500 responses carry CORS headers too."""
    app.middleware("http")(_unhandled_errors)
    app.add_exception_handler(AppError, _app_error)
    app.add_exception_handler(openai.APIError, _openai_error)
    app.add_exception_handler(typesafe_sdk.TypeSafeError, _typesafe_error)
    app.add_exception_handler(RequestValidationError, _validation_error)
    app.add_exception_handler(HTTPException, _http_error)
