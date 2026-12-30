"""Errors raised by the application itself. `api/errors.py` turns them into responses."""


class AppError(Exception):
    status_code = 500
    code = "INTERNAL_ERROR"
    message = "Something went wrong on the server. Please try again."
    headers = None


class PromptInjectionError(AppError):
    status_code = 400
    code = "PROMPT_INJECTION"
    message = "Prompt injection detected in the CV or job ad."


class InputTooLargeError(AppError):
    status_code = 413
    code = "PAYLOAD_TOO_LARGE"

    def __init__(self, message):
        super().__init__(message)
        self.message = message


class InvalidModelResponseError(AppError):
    status_code = 502
    code = "UPSTREAM_INVALID_RESPONSE"
    message = "The analysis model returned an invalid response. Please try again."


class CvError(AppError):
    """A refused or unknown CV upload. The messages are fixed text of this project."""

    def __init__(self, status_code, code, message):
        super().__init__(message)
        self.status_code, self.code, self.message = status_code, code, message


class DailyBudgetError(AppError):
    status_code = 503
    code = "DAILY_BUDGET_REACHED"
    message = (
        "The daily budget for analyses has been reached. It resets at midnight UTC."
    )

    def __init__(self, retry_after: int):
        super().__init__(self.message)
        self.headers = {"Retry-After": str(retry_after)}


class CallerBudgetError(DailyBudgetError):
    """This caller's share is spent; others can go on."""

    status_code = 429
    code = "CALLER_BUDGET_REACHED"
    message = (
        "Your daily budget for analyses has been reached. It resets at midnight UTC."
    )


class PlanLimitError(AppError):
    """402: the plan does not cover this. Nothing was counted or paid for."""

    status_code = 402


class FreeLimitError(PlanLimitError):
    code = "FREE_LIMIT_REACHED"
    message = (
        "You have used this week's free analyses. Get a pass, or wait until Monday."
    )


class FreeNetworkLimitError(PlanLimitError):
    code = "FREE_NETWORK_LIMIT_REACHED"
    message = (
        "This week's free analyses for your network are used up. "
        "Get a pass, or wait until Monday."
    )


class FreeDraftLimitError(PlanLimitError):
    code = "FREE_DRAFT_LIMIT_REACHED"
    message = (
        "This month's free use is spent, by you or on your network. "
        "Get a pass, or wait until next month."
    )


class ProRequiredError(PlanLimitError):
    code = "PRO_REQUIRED"
    message = "CV edits and cover letters need a pass."


class ProLimitError(PlanLimitError):
    code = "PRO_LIMIT_REACHED"
    message = "You have reached this month's limit of your pass."


class LicenseCheckError(AppError):
    status_code = 503
    code = "LICENSE_CHECK_UNAVAILABLE"
    message = "Your pass could not be checked right now. Please try again shortly."


class UnauthorizedError(AppError):
    status_code = 401
    code = "UNAUTHORIZED"
    message = (
        "A valid session token is needed. Reload the page or update the extension."
    )
    headers = {"WWW-Authenticate": "Bearer"}
