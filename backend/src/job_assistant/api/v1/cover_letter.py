"""The POST /jobs/cover-letter route and its service dependency."""

from fastapi import APIRouter, Depends

from ...clients.deepseek_client import write_cover_letter
from ...clients.jev_client import looks_like_injection
from ...config import get_limit_settings
from ...schemas.schemas import CoverLetterRequest, CoverLetterResponse
from ...services.cover_letter import CoverLetterService
from ...services.plans import Access, use
from ..auth import require_caller
from ..openapi import COVER_LETTER_RESPONSES
from .plan import get_access

router = APIRouter()


def get_cover_letter_service() -> CoverLetterService:
    return CoverLetterService(
        guard=looks_like_injection,
        writer=write_cover_letter,
        max_input_tokens=get_limit_settings().max_input_tokens,
    )


@router.post(
    "/cover-letter",
    dependencies=[Depends(require_caller)],
    response_model=CoverLetterResponse,
    responses=COVER_LETTER_RESPONSES,
    summary="Draft a cover letter for a job ad",
    description=(
        "Writes a draft from the CV, the job ad and the requirements the CV meets, "
        "with `[placeholders]` for what only the user knows. Sentences with a number "
        "the CV does not have, or naming a missing requirement, are moved to "
        "`removed`; other names the CV does not contain are listed in `flagged`. A "
        "call spends provider credit unless no requirement is met. Its request "
        "limits are those of `POST /jobs/`, counted separately; the daily token "
        "budget is shared."
    ),
)
def draft_cover_letter(
    payload: CoverLetterRequest,
    service: CoverLetterService = Depends(get_cover_letter_service),
    access: Access = Depends(get_access),
):
    with use(access, "cover_letter"):
        return service.draft(
            job_desc=payload.text,
            cv=payload.cv_text,
            requirements=payload.requirements,
            language=payload.language,
            tone=payload.tone,
            length=payload.length,
        )
