"""The POST /jobs/tailor route and its service dependency."""

from fastapi import APIRouter, Depends

from ...clients.deepseek_client import propose_edits
from ...clients.jev_client import looks_like_injection
from ...config import get_limit_settings
from ...schemas.schemas import TailorRequest, TailorResponse
from ...services.plans import Access, use
from ...services.tailor import TailorService
from ..auth import require_caller
from ..openapi import TAILOR_RESPONSES
from .plan import get_access

router = APIRouter()


def get_tailor_service() -> TailorService:
    return TailorService(
        guard=looks_like_injection,
        proposer=propose_edits,
        max_input_tokens=get_limit_settings().max_input_tokens,
    )


@router.post(
    "/tailor",
    dependencies=[Depends(require_caller)],
    response_model=TailorResponse,
    responses=TAILOR_RESPONSES,
    summary="Suggest CV edits for a job ad",
    description=(
        "Returns up to eight rewrites of lines that are in the CV, each with the "
        "words and numbers the CV does not contain in `flagged`, and the missing "
        "requirements to ask the user about. A call spends provider credit unless "
        "every requirement is missing. Its request limits are those of "
        "`POST /jobs/`, counted separately; the daily token budget is shared."
    ),
)
def tailor_cv(
    payload: TailorRequest,
    service: TailorService = Depends(get_tailor_service),
    access: Access = Depends(get_access),
):
    with use(access, "tailor"):
        return service.tailor(
            job_desc=payload.text,
            cv=payload.cv_text,
            requirements=payload.requirements,
            language=payload.language,
        )
