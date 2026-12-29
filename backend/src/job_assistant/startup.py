"""The startup check: refuse to serve with a bad configuration, and log the good one."""

from pydantic import ValidationError

from .config import (
    get_auth_settings,
    get_cors_settings,
    get_limit_settings,
    get_log_settings,
    get_provider_settings,
    get_settings,
)
from .logs import CONFIG_ERROR


class ConfigurationError(RuntimeError):
    """Its message holds variable names only, never values."""


def active_configuration() -> dict:
    """Every setting, with the keys masked. Raises ConfigurationError if invalid."""
    missing, invalid, active = [], [], {}
    for load in (
        get_settings,
        get_provider_settings,
        get_auth_settings,
        get_limit_settings,
        get_cors_settings,
        get_log_settings,
    ):
        try:
            # JSON mode writes a SecretStr as asterisks
            active.update(load().model_dump(mode="json"))
        except ValidationError as exc:
            for error in exc.errors():
                if not error["loc"]:  # a rule about two settings together
                    invalid.append(error["msg"])
                    continue
                name = str(error["loc"][0]).upper()
                if error["type"] in ("missing", "too_short"):
                    missing.append(name)
                else:
                    invalid.append(f"{name} ({error['msg']})")

    path = active.get("revoked_tokens_file")
    if path:
        try:
            with open(path, "a", encoding="ascii"):
                pass
        except OSError:
            invalid.append("REVOKED_TOKENS_FILE (cannot be written)")

    problems = []
    if missing:
        problems.append(f"missing required variable(s): {', '.join(missing)}")
    if invalid:
        problems.append(f"invalid value(s): {', '.join(invalid)}")
    if problems:
        raise ConfigurationError(
            f"{CONFIG_ERROR}{'; '.join(problems)}. "
            "Set them in backend/.env (see backend/.env.example)."
        )
    return active
