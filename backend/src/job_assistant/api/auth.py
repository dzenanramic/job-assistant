"""The dependency that paid routes opt in to, and /api/v1/session."""

from fastapi import APIRouter, Depends, Request, Response
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from pydantic import BaseModel

from .. import auth
from ..errors import UnauthorizedError
from ..request_context import caller
from .openapi import SESSION_RESPONSES, UNAUTHORIZED_RESPONSES
from .origin import check_origin

router = APIRouter()
# only for /docs: its Authorize button; a missing header is handled below
bearer = HTTPBearer(auto_error=False, description="From POST /api/v1/session")


async def require_session(
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer),
) -> auth.Session:
    """401 unless the request carries a valid token.

    Async, so that the caller it records is seen by the route's worker thread.
    """
    session = auth.verify(credentials.credentials) if credentials else None
    if session is None:
        raise UnauthorizedError()
    caller.set(session.caller)
    return session


async def require_caller(session: auth.Session = Depends(require_session)) -> str:
    return session.caller


class SessionResponse(BaseModel):
    token: str
    token_type: str = "Bearer"
    expires_in_seconds: int


@router.post(
    "",
    status_code=201,
    response_model=SessionResponse,
    responses=SESSION_RESPONSES,
    summary="Get an anonymous session token",
    description=(
        "No sign-up. Send the token as `Authorization: Bearer <token>` to the paid "
        "endpoints. With a still valid token in that header, the new one continues "
        "the same session, so uploaded CVs stay reachable. Requests are limited per "
        "client IP."
    ),
)
def create_session(request: Request, response: Response):
    # so that another web page cannot use up a visitor's allowance
    check_origin(request)
    previous = auth.from_header(request.headers.get("authorization", ""))
    token, expires_in = auth.issue(previous)
    response.headers["Cache-Control"] = "no-store"
    return SessionResponse(token=token, expires_in_seconds=expires_in)


@router.delete(
    "",
    status_code=204,
    responses=UNAUTHORIZED_RESPONSES,
    summary="Revoke this session",
    description="Rejects the token sent, and every other token of the same session.",
)
def delete_session(session: auth.Session = Depends(require_session)):
    auth.revoke(session)
