"""What /docs shows beyond what FastAPI derives from the code.

Response examples are here, not on the models in schemas/: the schema of
AnalysisResponse is put into the DeepSeek prompt, so examples would go there too.
"""

from pydantic import BaseModel

API_TITLE = "Job Assistant API"
API_DESCRIPTION = (
    "Compares a job ad with a CV and returns a structured fit analysis. The CV and "
    "the job ad are checked for prompt injection by TypeSafe, then analysed by "
    "DeepSeek, so **every analysis is a paid provider call**.\n\n"
    "Paid endpoints need an anonymous session token from `POST /api/v1/session`, "
    "sent as `Authorization: Bearer <token>`. It is not an account and identifies "
    "nobody. Every error has the same body, with a `code` to "
    "branch on, a `message` that is safe to show and a `requestId` that is also in "
    "the server log."
)
ANALYSIS_TAG = "Job analysis"
SERVICE_TAG = "Service"
SESSION_TAG = "Session"
CV_TAG = "CV upload"
PLAN_TAG = "Plan"
TAGS = [
    {"name": ANALYSIS_TAG, "description": "Analyse how well a CV fits a job ad."},
    {"name": CV_TAG, "description": "Turn a CV file into text, kept for a short time."},
    {"name": SESSION_TAG, "description": "Anonymous tokens for the paid endpoints."},
    {"name": PLAN_TAG, "description": "The free allowance and the paid pass."},
    {"name": SERVICE_TAG, "description": "Liveness and configuration status."},
]

ANALYSIS_EXAMPLE = {
    "score": 64,
    "requirements": [
        {
            "text": "Python",
            "importance": "must_have",
            "status": "met",
            "evidence": "5 years of Python",
        },
        {
            "text": "FastAPI in production",
            "importance": "must_have",
            "status": "partial",
            "evidence": "built a FastAPI prototype",
        },
        {
            "text": "Kubernetes",
            "importance": "nice_to_have",
            "status": "missing",
            "evidence": None,
        },
    ],
    "strengths": ["Five years of Python"],
    "gaps": ["No Kubernetes experience"],
    "suggestions": ["Describe what your FastAPI prototype did and who used it"],
    "flags": [],
    "facts": None,
}


class ErrorDetail(BaseModel):
    code: str
    message: str
    requestId: str


class ErrorResponse(BaseModel):
    error: ErrorDetail


def _error(description: str, **examples: str) -> dict:
    """One status code: an example body for each `code=message` given."""
    return {
        "model": ErrorResponse,
        "description": description,
        "content": {
            "application/json": {
                "examples": {
                    code: {
                        "value": {
                            "error": {
                                "code": code,
                                "message": message,
                                "requestId": "00000000-0000-4000-8000-000000000000",
                            }
                        }
                    }
                    for code, message in examples.items()
                }
            }
        },
    }


UNAUTHORIZED_RESPONSES = {
    401: _error(
        "No token, or one that is invalid, expired or revoked",
        UNAUTHORIZED=(
            "A valid session token is needed. Reload the page or update the extension."
        ),
    ),
}

SESSION_RESPONSES = {
    403: _error(
        "Sent by a web page that is not allowed",
        ORIGIN_NOT_ALLOWED="This web page may not use this server.",
    ),
    429: _error(
        "Too many tokens for this client",
        RATE_LIMITED="Too many requests: the limit per minute is reached.",
    ),
}

ANALYZE_RESPONSES = {
    200: {
        "description": "The analysis",
        "content": {"application/json": {"example": ANALYSIS_EXAMPLE}},
    },
    **UNAUTHORIZED_RESPONSES,
    400: _error(
        "The injection guard flagged the input",
        PROMPT_INJECTION="Prompt injection detected in the CV or job ad.",
    ),
    402: _error(
        "Only on a server that charges: the plan does not cover this request",
        FREE_LIMIT_REACHED=(
            "You have used this week's free analyses. Get a pass, or wait until Monday."
        ),
        FREE_NETWORK_LIMIT_REACHED=(
            "This week's free analyses for your network are used up. "
            "Get a pass, or wait until Monday."
        ),
        FREE_DRAFT_LIMIT_REACHED=(
            "This month's free use is spent, by you or on your network. "
            "Get a pass, or wait until next month."
        ),
        PRO_REQUIRED="CV edits and cover letters need a pass.",
        PRO_LIMIT_REACHED="You have reached this month's limit of your pass.",
    ),
    413: _error(
        "The body or the two texts together are too large",
        PAYLOAD_TOO_LARGE="The request body is too large: the limit is 1,048,576 bytes.",
    ),
    422: _error(
        "The body failed validation",
        INVALID_REQUEST="Invalid request: body.cv_text: Field required",
    ),
    429: _error(
        "Too many requests or tokens from this client, or a provider rate limit",
        RATE_LIMITED="Too many requests: the limit per minute is reached.",
        CALLER_BUDGET_REACHED=(
            "Your daily budget for analyses has been reached. It resets at midnight UTC."
        ),
        UPSTREAM_RATE_LIMITED=(
            "The analysis service is busy. Please wait a moment and try again."
        ),
    ),
    500: _error(
        "Unexpected error",
        INTERNAL_ERROR="Something went wrong on the server. Please try again.",
    ),
    502: _error(
        "A provider refused the request or the model reply was invalid",
        UPSTREAM_INVALID_RESPONSE=(
            "The analysis model returned an invalid response. Please try again."
        ),
        UPSTREAM_ERROR="The analysis service could not process the request.",
    ),
    503: _error(
        "The daily budget is spent, or a provider or the license check is unavailable",
        LICENSE_CHECK_UNAVAILABLE=(
            "Your pass could not be checked right now. Please try again shortly."
        ),
        DAILY_BUDGET_REACHED=(
            "The daily budget for analyses has been reached. It resets at midnight UTC."
        ),
        UPSTREAM_UNAVAILABLE=(
            "The analysis service is unavailable. Please try again shortly."
        ),
    ),
    504: _error(
        "A provider timed out",
        UPSTREAM_TIMEOUT=(
            "The analysis service took too long to respond. Please try again."
        ),
    ),
}

PLAN_RESPONSES = {
    **UNAUTHORIZED_RESPONSES,
    429: _error(
        "Too many requests",
        RATE_LIMITED="Too many requests: the limit per minute is reached.",
    ),
    503: _error(
        "The license key could not be checked",
        LICENSE_CHECK_UNAVAILABLE=(
            "Your pass could not be checked right now. Please try again shortly."
        ),
    ),
}

CV_UPLOAD_RESPONSES = {
    **UNAUTHORIZED_RESPONSES,
    400: _error(
        "The injection guard flagged the CV",
        PROMPT_INJECTION="Prompt injection detected in the CV or job ad.",
    ),
    403: _error(
        "Sent by a web page that is not allowed",
        ORIGIN_NOT_ALLOWED="This web page may not use this server.",
    ),
    413: _error(
        "The file or the body is too large",
        PAYLOAD_TOO_LARGE="The file is too large: the limit is 5 MB.",
    ),
    415: _error(
        "Not a PDF or DOCX",
        CV_UNSUPPORTED_TYPE="Upload the CV as a PDF or DOCX file.",
    ),
    422: _error(
        "No usable text in the file",
        INVALID_REQUEST='Send one file as multipart/form-data in the field "file".',
        CV_UNREADABLE="The file could not be read. It may be damaged.",
        CV_ENCRYPTED="The file is password protected.",
        CV_NO_TEXT="No extractable text was found.",
        CV_TOO_LONG="The CV has too much text.",
        CV_TOO_COMPLEX="The file takes too much time or memory to read.",
    ),
    429: ANALYZE_RESPONSES[429],
    500: ANALYZE_RESPONSES[500],
    502: ANALYZE_RESPONSES[502],
    503: _error(
        "Busy, the daily budget is spent or the guard is unavailable",
        CV_PARSER_BUSY="Too many files are being read. Please try again.",
        DAILY_BUDGET_REACHED=(
            "The daily budget for analyses has been reached. It resets at midnight UTC."
        ),
        UPSTREAM_UNAVAILABLE=(
            "The analysis service is unavailable. Please try again shortly."
        ),
    ),
    504: ANALYZE_RESPONSES[504],
}

CV_NOT_FOUND_RESPONSES = {
    404: _error(
        "Unknown or expired id",
        CV_NOT_FOUND="This CV does not exist or has expired.",
    ),
}

TAILOR_EXAMPLE = {
    "edits": [
        {
            "original": "I built a FastAPI prototype for internal reporting.",
            "suggested": "Built a FastAPI prototype for internal reporting.",
            "reason": "Leads with the work the ad asks for",
            "requirement": "FastAPI in production",
            "flagged": [],
        }
    ],
    "missing": ["Kubernetes"],
}

TAILOR_RESPONSES = {
    **ANALYZE_RESPONSES,
    200: {
        "description": "The suggested edits",
        "content": {"application/json": {"example": TAILOR_EXAMPLE}},
    },
}

COVER_LETTER_EXAMPLE = {
    "letter": (
        "Dear Hiring Manager,\n\nI built a FastAPI prototype for internal "
        "reporting.\n\n[why this company interests you]"
    ),
    "removed": [],
    "flagged": [],
}

COVER_LETTER_RESPONSES = {
    **ANALYZE_RESPONSES,
    200: {
        "description": "The draft",
        "content": {"application/json": {"example": COVER_LETTER_EXAMPLE}},
    },
}
