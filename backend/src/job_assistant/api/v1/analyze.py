"""The POST /jobs/ route and its service dependency."""

from fastapi import APIRouter, Depends
from ..openapi import ANALYZE_RESPONSES, CV_NOT_FOUND_RESPONSES
from .cv import cv_not_found
from .plan import get_access
from ..auth import require_caller
from ...config import get_limit_settings
from ...services.analyzer import AnalysisService
from ...services.plans import Access, use
from ...schemas.analyze import AnalyzeRequest
from ...schemas.schemas import AnalyzeResult
from ...cv_store import cv_store
from ...clients.deepseek_client import ai_response, extract_job_facts
from ...clients.jev_client import looks_like_injection

router = APIRouter()


def get_analysis_service() -> AnalysisService:
    return AnalysisService(
        guard=looks_like_injection,
        analyzer=ai_response,
        facts_reader=extract_job_facts,
        max_input_tokens=get_limit_settings().max_input_tokens,
    )


@router.post(
    "/",
    response_model=AnalyzeResult,
    responses={**ANALYZE_RESPONSES, **CV_NOT_FOUND_RESPONSES},
    summary="Analyse a CV against a job ad",
    description=(
        "Returns a score, the job's requirements with evidence from the CV, "
        "strengths, gaps and suggestions. The score is computed by the server from "
        "the requirements; it is 0 with an empty `requirements` list when the ad "
        "states none. With `job_facts`, `facts` holds the job's conditions, each with "
        "a quote from the ad. Each call that passes validation spends provider credit. "
        "Needs a session token. Requests and daily tokens are limited per session, "
        "with further limits per client IP and for the whole server. A server that "
        "charges also has a weekly or monthly allowance; see `GET /api/v1/plan`."
    ),
)
def get_cv_score(
    payload: AnalyzeRequest,
    service: AnalysisService = Depends(get_analysis_service),
    caller: str = Depends(require_caller),
    access: Access = Depends(get_access),
):
    cv = payload.cv_text
    if cv is None:
        entry = cv_store.get(payload.cv_id, caller)
        if entry is None:
            raise cv_not_found()
        cv = entry[0]
    with use(access, "analysis"):
        return service.analyze(
            job_desc=payload.text,
            cv=cv,
            language=payload.language,
            job_facts=payload.job_facts,
        )
