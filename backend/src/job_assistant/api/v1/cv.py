"""/api/v1/cv: upload a CV file, read its text back, delete it.

The upload is read here and not through FastAPI's `File()`, because that spools
files over 1 MiB to a temporary file and a CV must never reach the disk.
"""

from fastapi import APIRouter, Depends, Request, Response
from starlette.concurrency import run_in_threadpool
from starlette.datastructures import UploadFile
from starlette.formparsers import MultiPartException, MultiPartParser

from ...clients.jev_client import looks_like_injection
from ...cv_store import TTL_SECONDS, cv_store
from ...errors import CvError
from ...schemas.cv import CvResponse
from ...services.cv import CvService
from ...services.cv_parser import MAX_FILE_BYTES, cv_error
from ..auth import require_caller
from ..openapi import (
    CV_NOT_FOUND_RESPONSES,
    CV_UPLOAD_RESPONSES,
    UNAUTHORIZED_RESPONSES,
)
from ..origin import check_origin

router = APIRouter()

# the file plus the multipart boundaries and part headers
MAX_UPLOAD_BODY_BYTES = MAX_FILE_BYTES + 64 * 1024


class _InMemoryParser(MultiPartParser):
    # above the body limit, so the temporary file never rolls over to disk
    spool_max_size = MAX_UPLOAD_BODY_BYTES + 1


async def _read_file(request: Request) -> tuple[bytes, str]:
    """The one file in the field "file", and its declared type."""
    invalid = CvError(
        422,
        "INVALID_REQUEST",
        'Send one file as multipart/form-data in the field "file".',
    )
    media_type = request.headers.get("content-type", "").partition(";")[0]
    if media_type.strip().lower() != "multipart/form-data":
        raise invalid
    parser = _InMemoryParser(
        request.headers, request.stream(), max_files=1, max_fields=0
    )
    try:
        form = await parser.parse()
    except (MultiPartException, ValueError, LookupError):
        raise invalid from None
    try:
        upload = form.get("file")
        if not isinstance(upload, UploadFile):
            raise invalid
        if upload.size is not None and upload.size > MAX_FILE_BYTES:
            raise cv_error("too_large")
        return await upload.read(), upload.content_type or ""
    finally:
        await form.close()


def get_cv_service() -> CvService:
    return CvService(guard=looks_like_injection, store=cv_store)


def _cv_response(response: Response, cv_id: str, text: str, expires_in: int):
    response.headers["Cache-Control"] = "no-store"
    return CvResponse(
        cv_id=cv_id, text=text, chars=len(text), expires_in_seconds=expires_in
    )


def cv_not_found() -> CvError:
    return CvError(404, "CV_NOT_FOUND", "This CV does not exist or has expired.")


@router.post(
    "",
    status_code=201,
    response_model=CvResponse,
    responses=CV_UPLOAD_RESPONSES,
    summary="Upload a CV file",
    description=(
        "Takes a PDF or DOCX of at most 5 MB and 20 pages, returns its text and "
        "keeps the text in memory for one hour. Each upload that can be read is a "
        "paid injection guard call. Only the session that uploaded it can use the "
        "returned `cv_id`. Requests are limited per session and per client IP."
    ),
    openapi_extra={
        "requestBody": {
            "required": True,
            "content": {
                "multipart/form-data": {
                    "schema": {
                        "type": "object",
                        "required": ["file"],
                        "properties": {"file": {"type": "string", "format": "binary"}},
                    }
                }
            },
        }
    },
)
async def upload_cv(
    request: Request,
    response: Response,
    service: CvService = Depends(get_cv_service),
    caller: str = Depends(require_caller),
):
    check_origin(request)
    data, content_type = await _read_file(request)
    # parsing and the guard block, so they run outside the event loop
    cv_id, text = await run_in_threadpool(service.upload, data, content_type, caller)
    return _cv_response(response, cv_id, text, TTL_SECONDS)


@router.get(
    "/{cv_id}",
    response_model=CvResponse,
    responses={**UNAUTHORIZED_RESPONSES, **CV_NOT_FOUND_RESPONSES},
    summary="Read the text of an uploaded CV",
)
def get_cv(cv_id: str, response: Response, caller: str = Depends(require_caller)):
    entry = cv_store.get(cv_id, caller)
    if entry is None:
        raise cv_not_found()
    return _cv_response(response, cv_id, *entry)


@router.delete(
    "/{cv_id}",
    status_code=204,
    responses=UNAUTHORIZED_RESPONSES,
    summary="Delete an uploaded CV",
    description="Removes the text at once. Succeeds also when there is nothing left.",
)
def delete_cv(cv_id: str, caller: str = Depends(require_caller)):
    cv_store.delete(cv_id, caller)
