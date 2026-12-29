"""POST /api/v1/analyze-url: the text of a job ad from its address (MOB-003).

It returns the text and not an analysis: the user sees what was taken from the page
before it is sent on, the CV is not part of this request, and the analysis stays in
one endpoint.
"""

from fastapi import APIRouter, Depends

from ...clients.jev_client import looks_like_injection
from ...clients.page_fetcher import fetch_page
from ...schemas.job_url import JobUrlRequest, JobUrlResponse
from ...services.url_job import JobUrlService
from ..auth import require_caller
from ..openapi import ANALYZE_RESPONSES, ErrorResponse

router = APIRouter()


def _refusal(description: str) -> dict:
    return {"model": ErrorResponse, "description": description}


RESPONSES = {
    **{status: ANALYZE_RESPONSES[status] for status in (400, 401, 413, 429, 500, 504)},
    422: _refusal(
        "INVALID_REQUEST, URL_NOT_ALLOWED, URL_SITE_REFUSED, "
        "URL_UNSUPPORTED_CONTENT, URL_TOO_LARGE or URL_NO_JOB_TEXT"
    ),
    502: _refusal("URL_FETCH_FAILED, or the guard refused or answered badly"),
    503: _refusal("URL_FETCH_BUSY, DAILY_BUDGET_REACHED or the guard is unavailable"),
}


def get_job_url_service() -> JobUrlService:
    return JobUrlService(guard=looks_like_injection, fetcher=fetch_page)


@router.post(
    "/analyze-url",
    dependencies=[Depends(require_caller)],
    response_model=JobUrlResponse,
    responses=RESPONSES,
    summary="Read a job ad from its address",
    description=(
        "Fetches one public web page and returns the job ad's text, checked for "
        "prompt injection. Sites that refuse automated access, LinkedIn among "
        "them, are not fetched: paste their text. Each page read is a paid guard "
        "call. Needs a session token; requests are limited per session and IP."
    ),
)
def read_job_url(
    payload: JobUrlRequest, service: JobUrlService = Depends(get_job_url_service)
):
    return service.read(payload.url)
