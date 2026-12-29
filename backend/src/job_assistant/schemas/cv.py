"""Response model of the CV endpoints."""

from pydantic import BaseModel


class CvResponse(BaseModel):
    cv_id: str
    text: str
    chars: int
    expires_in_seconds: int
