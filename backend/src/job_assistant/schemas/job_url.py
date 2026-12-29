"""Request and response of POST /api/v1/analyze-url."""

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from .analyze import MAX_URL_CHARS


class JobUrlRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    url: str = Field(
        min_length=1,
        max_length=MAX_URL_CHARS,
        examples=["https://jobs.example.com/ads/backend-developer"],
    )


class JobUrlResponse(BaseModel):
    """The ad as found on the page. Send `text` to POST /api/v1/jobs/."""

    url: str = Field(description="The page that was read, after redirects.")
    title: str | None
    company: str | None
    location: str | None
    text: str
    source: Literal["job_posting", "page_content"] = Field(
        description=(
            "`job_posting` is the page's own structured job data. `page_content` is "
            "the main text of the page, which the user should read over."
        )
    )
