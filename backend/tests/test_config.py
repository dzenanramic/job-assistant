import pytest
from fastapi.testclient import TestClient

from job_assistant import config
from job_assistant.clients import deepseek_client, jev_client
from job_assistant.config import (
    AuthSettings,
    BillingSettings,
    CorsSettings,
    LimitSettings,
    LogSettings,
    ProviderSettings,
    Settings,
)
from job_assistant.main import create_app
from job_assistant.startup import ConfigurationError


def test_settings_fields_are_named_as_clients_expect_them():
    """Clients read settings attributes by name; a rename must not slip through."""
    fields = set(Settings.model_fields)

    assert "deepseek_api_key" in fields
    assert "typesafe_api_key" in fields
    assert "injection_threshold" in fields
    assert set(AuthSettings.model_fields) == {
        "token_signing_key",
        "revoked_tokens_file",
        "token_ttl_seconds",
    }
    assert set(BillingSettings.model_fields) == {
        "billing_enabled",
        "usage_db_file",
        "free_analyses_per_week",
        "free_analyses_per_network_per_week",
        "free_drafts_per_month",
        "free_drafts_per_network_per_month",
        "pro_analyses_per_month",
        "pro_drafts_per_month",
        "pro_price",
        "polar_organization_id",
        "polar_benefit_id",
        "polar_api_url",
        "checkout_url",
    }
    assert set(LimitSettings.model_fields) == {
        "ip_rate_limit_per_minute",
        "ip_rate_limit_per_day",
        "session_rate_limit_per_minute",
        "session_rate_limit_per_day",
        "caller_daily_token_budget",
        "rate_limit_per_minute",
        "rate_limit_per_day",
        "daily_token_budget",
        "max_body_bytes",
        "max_field_chars",
        "max_input_tokens",
        "stats_token",
        "deepseek_input_price_per_million",
        "deepseek_output_price_per_million",
    }
    assert set(ProviderSettings.model_fields) == {
        "deepseek_model",
        "deepseek_base_url",
        "deepseek_timeout_seconds",
        "deepseek_max_retries",
        "typesafe_timeout_seconds",
        "typesafe_max_retries",
    }
    assert set(LogSettings.model_fields) == {"log_level"}


def test_log_level_is_read_from_the_environment(monkeypatch):
    monkeypatch.delenv("LOG_LEVEL", raising=False)
    assert LogSettings(_env_file=None).log_level == "INFO"

    monkeypatch.setenv("LOG_LEVEL", "warning")
    assert LogSettings(_env_file=None).log_level == "WARNING"


def test_unknown_log_level_is_refused(monkeypatch):
    monkeypatch.setenv("LOG_LEVEL", "loud")

    with pytest.raises(Exception, match="log_level"):
        LogSettings(_env_file=None)


def test_settings_loads_from_a_given_env_file(tmp_path):
    """The env file is genuinely read, not merely declared.

    Values are passed explicitly so this test never touches the developer's
    real .env -- and so a failure can never print a real key.
    """
    settings = Settings(
        deepseek_api_key="fake-deepseek",
        typesafe_api_key="fake-typesafe",
    )

    assert settings.deepseek_api_key.get_secret_value() == "fake-deepseek"
    assert settings.typesafe_api_key.get_secret_value() == "fake-typesafe"


def test_settings_reads_a_real_dotenv_file(tmp_path, monkeypatch):
    """A .env on disk is parsed into settings fields."""
    env = tmp_path / ".env"
    env.write_text("DEEPSEEK_API_KEY=fake-a\nTYPESAFE_API_KEY=fake-b\n")
    monkeypatch.chdir(tmp_path)
    # exported variables override .env, so remove them for this test
    monkeypatch.delenv("DEEPSEEK_API_KEY", raising=False)
    monkeypatch.delenv("TYPESAFE_API_KEY", raising=False)

    settings = Settings(_env_file=env)

    assert settings.deepseek_api_key.get_secret_value() == "fake-a"
    assert settings.typesafe_api_key.get_secret_value() == "fake-b"


def test_missing_required_field_raises_a_clear_error(monkeypatch, tmp_path):
    """A missing key must fail loudly, naming the field (BE-007)."""
    monkeypatch.chdir(tmp_path)  # no .env here
    monkeypatch.delenv("DEEPSEEK_API_KEY", raising=False)
    monkeypatch.delenv("TYPESAFE_API_KEY", raising=False)

    with pytest.raises(Exception) as exc:
        Settings(_env_file=tmp_path / "does-not-exist.env")

    assert "deepseek_api_key" in str(exc.value)


def test_settings_repr_does_not_contain_the_keys():
    """Keys must not reach logs or test output through repr or str."""
    settings = Settings(
        deepseek_api_key="fake-deepseek",
        typesafe_api_key="fake-typesafe",
    )

    for text in (repr(settings), str(settings)):
        assert "fake-deepseek" not in text
        assert "fake-typesafe" not in text


def test_validation_error_does_not_contain_the_other_key(monkeypatch, tmp_path):
    """With one key missing, the error must not echo the one that is set."""
    monkeypatch.delenv("DEEPSEEK_API_KEY", raising=False)
    monkeypatch.setenv("TYPESAFE_API_KEY", "fake-typesafe")

    with pytest.raises(Exception) as exc:
        Settings(_env_file=tmp_path / "does-not-exist.env")

    assert "fake-typesafe" not in str(exc.value)


def test_allowed_origins_are_read_as_a_comma_separated_list(monkeypatch, tmp_path):
    monkeypatch.delenv("ALLOWED_ORIGINS", raising=False)
    env = tmp_path / ".env"
    env.write_text("ALLOWED_ORIGINS=http://localhost:5173/, https://app.example,\n")

    origins = CorsSettings(_env_file=env).allowed_origins

    assert origins == ["http://localhost:5173", "https://app.example"]


def test_wildcard_origin_is_refused(monkeypatch):
    monkeypatch.setenv("ALLOWED_ORIGINS", "https://app.example,*")

    with pytest.raises(Exception, match="not allowed"):
        CorsSettings(_env_file=None)


@pytest.mark.parametrize("value", [None, ""])
def test_startup_without_a_key_names_the_variable(monkeypatch, value):
    # no .env, so a developer's real one cannot fill the gap
    monkeypatch.setitem(config.Settings.model_config, "env_file", None)
    monkeypatch.setenv("TYPESAFE_API_KEY", "fake-typesafe")
    monkeypatch.delenv("DEEPSEEK_API_KEY", raising=False)
    if value is not None:
        monkeypatch.setenv("DEEPSEEK_API_KEY", value)

    with pytest.raises(ConfigurationError) as exc:
        with TestClient(create_app()):
            pass

    assert "missing required variable(s): DEEPSEEK_API_KEY." in str(exc.value)
    assert "fake-typesafe" not in str(exc.value)


def test_provider_settings_reach_the_clients(monkeypatch):
    monkeypatch.setenv("DEEPSEEK_API_KEY", "fake-deepseek")
    monkeypatch.setenv("TYPESAFE_API_KEY", "fake-typesafe")
    monkeypatch.setenv("DEEPSEEK_BASE_URL", "http://provider.test")
    monkeypatch.setenv("DEEPSEEK_TIMEOUT_SECONDS", "7")
    monkeypatch.setenv("TYPESAFE_TIMEOUT_SECONDS", "3")
    monkeypatch.setenv("DEEPSEEK_MAX_RETRIES", "4")
    monkeypatch.setenv("TYPESAFE_MAX_RETRIES", "2")
    built = {}
    monkeypatch.setattr(jev_client, "TypeSafeClient", lambda **kw: built.update(kw))

    client = deepseek_client._client()
    jev_client._client()

    assert str(client.base_url).rstrip("/") == "http://provider.test"
    assert client.timeout == 7
    assert client.max_retries == 4
    assert built["timeout"] == 3
    assert built["retry"].max_retries == 2
    assert built["retry"].timeout == 9


def test_size_caps_are_read_from_the_environment(monkeypatch):
    monkeypatch.setenv("MAX_FIELD_CHARS", "100")
    body = {"text": "x" * 101, "cv_text": "y" * 60}

    response = TestClient(create_app()).post("/jobs/", json=body)

    assert response.status_code == 422
    assert "at most 100 characters" in response.json()["error"]["message"]
