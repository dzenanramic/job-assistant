"""Application settings; the only place that reads the environment."""

from pathlib import Path
from typing import Annotated, Literal
from uuid import UUID
from pydantic import (
    Field,
    SecretStr,
    ValidationError,
    field_validator,
    model_validator,
)
from pydantic_settings import BaseSettings, NoDecode, SettingsConfigDict

BASE_DIR = Path(__file__).resolve().parent.parent.parent

# Default size caps. Two 60,000-character fields at up to 4 UTF-8 bytes each are
# 480,000 bytes, so 1 MiB leaves ample room for JSON syntax and escapes. The token
# estimate is explained in services/analyzer.py.
MAX_BODY_BYTES = 1024 * 1024
MAX_FIELD_CHARS = 60_000
MAX_INPUT_TOKENS = 60_000


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=BASE_DIR / ".env",
        env_file_encoding="utf-8",
        extra="ignore",
        hide_input_in_errors=True,  # errors would otherwise echo the other key
    )
    # an empty value counts as missing
    deepseek_api_key: SecretStr = Field(min_length=1)
    typesafe_api_key: SecretStr = Field(min_length=1)
    # Text is rejected when the guard's injection probability (0 to 1) is above
    # this. 0.3 is deliberately stricter than even odds (0.5): a missed injection
    # costs more than asking a user to edit their text. It has not been calibrated
    # against a labelled set of payloads (QA-003).
    injection_threshold: float = Field(default=0.3, ge=0, le=1)


class ProviderSettings(BaseSettings):
    """How the providers are called. Holds no keys."""

    model_config = SettingsConfigDict(
        env_file=BASE_DIR / ".env",
        env_file_encoding="utf-8",
        extra="ignore",
        hide_input_in_errors=True,  # the same file holds the API keys
    )
    deepseek_model: str = Field(default="deepseek-flash", min_length=1)
    deepseek_base_url: str = Field(default="https://api.deepseek.com", min_length=1)
    # Timeouts are seconds per HTTP operation, and each retry gets its own, so one
    # call can take (retries + 1) times as long, plus the wait between attempts.
    # The extension gives up after 120 seconds.
    deepseek_timeout_seconds: float = Field(default=60, gt=0)
    deepseek_max_retries: int = Field(default=1, ge=0)
    typesafe_timeout_seconds: float = Field(default=5, gt=0)
    typesafe_max_retries: int = Field(default=1, ge=0)


class CorsSettings(BaseSettings):
    """Separate from Settings: the app needs these at startup, without API keys."""

    model_config = SettingsConfigDict(
        env_file=BASE_DIR / ".env",
        env_file_encoding="utf-8",
        extra="ignore",
        hide_input_in_errors=True,  # the same file holds the API keys
    )
    # Comma-separated web origins whose pages may call the API. Empty by default:
    # the extension has host_permissions for the backend, so CORS does not apply.
    allowed_origins: Annotated[list[str], NoDecode] = []

    @field_validator("allowed_origins", mode="before")
    @classmethod
    def split_origins(cls, value):
        if isinstance(value, str):
            value = value.split(",")
        # browsers send the Origin header without a trailing slash
        origins = [origin.strip().rstrip("/") for origin in value]
        if "*" in origins:
            raise ValueError("list each origin; '*' is not allowed")
        return [origin for origin in origins if origin]


class LimitSettings(BaseSettings):
    """Request limits and the daily spend cap. Needs no API keys, like CorsSettings."""

    model_config = SettingsConfigDict(
        env_file=BASE_DIR / ".env",
        env_file_encoding="utf-8",
        extra="ignore",
        hide_input_in_errors=True,  # the same file holds the API keys
    )
    # per caller (session token), or per client IP without a valid one: one person
    # analysing job ads stays well under both
    rate_limit_per_minute: int = Field(default=20, ge=1)
    rate_limit_per_day: int = Field(default=200, ge=1)
    # the backstop per client IP for all its callers together, as anyone can get
    # new tokens; higher, so that people behind one NAT are not held to one share
    ip_rate_limit_per_minute: int = Field(default=60, ge=1)
    ip_rate_limit_per_day: int = Field(default=600, ge=1)
    # session tokens issued per client IP
    session_rate_limit_per_minute: int = Field(default=10, ge=1)
    session_rate_limit_per_day: int = Field(default=100, ge=1)
    # DeepSeek tokens for one caller per UTC day
    caller_daily_token_budget: int = Field(default=200_000, ge=0)
    # DeepSeek tokens for all clients together, per UTC day; 0 refuses all calls.
    # A typical analysis is assumed to take about 10,000, so roughly 200 a day.
    daily_token_budget: int = Field(default=2_000_000, ge=0)
    # GET /stats answers only to this bearer token; unset or empty turns it off
    stats_token: SecretStr | None = None
    # USD per million tokens, only for the estimate in GET /stats. The defaults are
    # deepseek-flash's peak, cache-miss prices, so the estimate errs on the high side
    # (api-docs.deepseek.com/quick_start/pricing, read 2026-12-29).
    deepseek_input_price_per_million: float = Field(default=0.3, ge=0)
    deepseek_output_price_per_million: float = Field(default=1.2, ge=0)
    # size caps; max_input_tokens is for the CV and job ad together
    max_body_bytes: int = Field(default=MAX_BODY_BYTES, ge=1)
    max_field_chars: int = Field(default=MAX_FIELD_CHARS, ge=50)
    max_input_tokens: int = Field(default=MAX_INPUT_TOKENS, ge=1)


class AuthSettings(BaseSettings):
    """Session tokens (MOB-004). Everything is optional; see auth.py."""

    model_config = SettingsConfigDict(
        env_file=BASE_DIR / ".env",
        env_file_encoding="utf-8",
        extra="ignore",
        env_ignore_empty=True,  # an empty value counts as unset
        hide_input_in_errors=True,  # the same file holds the API keys
    )
    # Signs session tokens. No default: unset, each process makes a random key.
    token_signing_key: SecretStr | None = Field(default=None, min_length=32)
    # where revoked sessions are remembered; required with a configured key
    revoked_tokens_file: str | None = None
    token_ttl_seconds: int = Field(default=24 * 60 * 60, ge=60, le=7 * 24 * 60 * 60)

    @model_validator(mode="after")
    def key_needs_a_revocation_file(self):
        # otherwise a restart would make revoked tokens valid again
        if self.token_signing_key and not self.revoked_tokens_file:
            raise ValueError("REVOKED_TOKENS_FILE is required with TOKEN_SIGNING_KEY")
        return self


class BillingSettings(BaseSettings):
    """The free allowance and the paid pass (PAY-001). Off by default: whoever runs the
    server for themselves already pays the providers."""

    model_config = SettingsConfigDict(
        env_file=BASE_DIR / ".env",
        env_file_encoding="utf-8",
        extra="ignore",
        env_ignore_empty=True,  # an empty value counts as unset
        hide_input_in_errors=True,  # the same file holds the API keys
    )
    billing_enabled: bool = False
    # the SQLite file with the counts; it must outlive a restart
    usage_db_file: str | None = None
    free_analyses_per_week: int = Field(default=5, ge=0)
    # For all free callers of one network together: an install id is easily replaced.
    # Higher, so that people who share an address get their own.
    free_analyses_per_network_per_week: int = Field(default=20, ge=0)
    # A taste of the paid features. Drafts are CV edits and cover letters, each with
    # its own count; 0 means they need a pass.
    free_drafts_per_month: int = Field(default=1, ge=0)
    free_drafts_per_network_per_month: int = Field(default=4, ge=0)
    # per license key: bounds what a shared key can cost
    pro_analyses_per_month: int = Field(default=100, ge=1)
    pro_drafts_per_month: int = Field(default=30, ge=1)
    # Shown before the checkout, e.g. "€5". Polar charges what is set there.
    pro_price: str = Field(default="", max_length=20)
    # Public ids, not secrets. The benefit is the license key benefit of the pass.
    polar_organization_id: UUID | None = None
    polar_benefit_id: UUID | None = None
    polar_api_url: Literal["https://api.polar.sh", "https://sandbox-api.polar.sh"] = (
        "https://api.polar.sh"
    )
    # clients open it, so nothing but https
    checkout_url: str | None = Field(default=None, pattern=r"^https://[^\s]+$")

    @model_validator(mode="after")
    def billing_needs_its_settings(self):
        if self.billing_enabled:
            required = (
                "usage_db_file",
                "polar_organization_id",
                "polar_benefit_id",
                "checkout_url",
            )
            missing = [name.upper() for name in required if getattr(self, name) is None]
            if missing:
                raise ValueError(f"BILLING_ENABLED also needs {', '.join(missing)}")
        return self


class LogSettings(BaseSettings):
    """Logging is set up at startup, without API keys."""

    model_config = SettingsConfigDict(
        env_file=BASE_DIR / ".env",
        env_file_encoding="utf-8",
        extra="ignore",
        hide_input_in_errors=True,  # the same file holds the API keys
    )
    # applies to this application's logs only; see logs.py
    log_level: Literal["DEBUG", "INFO", "WARNING", "ERROR", "CRITICAL"] = "INFO"

    @field_validator("log_level", mode="before")
    @classmethod
    def upper_case(cls, value):
        return value.strip().upper() if isinstance(value, str) else value


def get_log_settings() -> LogSettings:
    return LogSettings()


def get_limit_settings() -> LimitSettings:
    return LimitSettings()


def get_auth_settings() -> AuthSettings:
    return AuthSettings()


def get_billing_settings() -> BillingSettings:
    return BillingSettings()


def get_cors_settings() -> CorsSettings:
    return CorsSettings()


def get_provider_settings() -> ProviderSettings:
    return ProviderSettings()


def get_settings() -> Settings:
    return Settings()


def get_configured_providers() -> dict[str, bool]:
    """Whether each provider has a key. Calls nobody and returns no values."""
    missing = set()
    try:
        get_settings()
    except ValidationError as exc:
        missing = {error["loc"][0] for error in exc.errors()}
    return {
        "deepseek": "deepseek_api_key" not in missing,
        "typesafe": "typesafe_api_key" not in missing,
    }
