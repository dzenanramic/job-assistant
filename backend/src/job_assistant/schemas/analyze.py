"""Request body of the analysis endpoint.

It extends JobContext, the contract the extension was built on, with what other
clients may send instead: structured job metadata and the id of an uploaded CV.
"""

from pydantic import (
    AliasChoices,
    BaseModel,
    ConfigDict,
    Field,
    ValidationInfo,
    field_validator,
    model_validator,
)

from .schemas import MIN_CV_CHARS, MIN_TEXT_CHARS, JobContext

MAX_META_CHARS = 500
MAX_URL_CHARS = 2000


class JobMetadata(BaseModel):
    """About the job ad. Only `description` is analysed; nothing here is stored."""

    model_config = ConfigDict(extra="forbid")

    title: str | None = Field(default=None, max_length=MAX_META_CHARS)
    company: str | None = Field(default=None, max_length=MAX_META_CHARS)
    location: str | None = Field(default=None, max_length=MAX_META_CHARS)
    # never fetched
    url: str | None = Field(default=None, max_length=MAX_URL_CHARS)
    description: str | None = Field(
        default=None,
        min_length=MIN_TEXT_CHARS,
        description="The job ad. Used instead of `text` when both are sent.",
    )


class AnalyzeRequest(JobContext):
    """Send the job ad as `text` or `job.description`, and the CV as `cv_text` or
    `cv_id`. `job.description` takes precedence over `text`. Sending both
    `cv_text` and `cv_id` is refused.
    """

    text: str | None = Field(default=None, min_length=MIN_TEXT_CHARS)
    job: JobMetadata | None = None
    job_facts: bool = Field(
        default=False,
        description=(
            "Also read the job's conditions (work model, location, salary and so on) "
            "from the ad. One more paid model call."
        ),
    )
    cv_text: str | None = Field(
        default=None,
        min_length=MIN_CV_CHARS,
        validation_alias=AliasChoices("cv_text", "cvText"),
    )
    cv_id: str | None = Field(
        default=None,
        max_length=100,
        description="From POST /api/v1/cv, instead of `cv_text`.",
    )

    # replaces JobContext's validator of the same name, which does not expect None
    @field_validator("text", "cv_text")
    @classmethod
    def require_content(cls, value: str | None, info: ValidationInfo) -> str | None:
        return None if value is None else JobContext.require_content(value, info)

    @model_validator(mode="after")
    def resolve_sources(self):
        if self.job and self.job.description is not None:
            # the same limits as `text`, which it replaces
            JobContext.model_validate(
                {"text": self.job.description, "cv_text": "x" * MIN_CV_CHARS}
            )
            self.text = self.job.description
        if self.text is None:
            raise ValueError("send the job ad as text or job.description")
        if (self.cv_text is None) == (self.cv_id is None):
            raise ValueError("send the CV as either cv_text or cv_id")
        return self
