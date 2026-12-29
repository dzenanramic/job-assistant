import os
import socket
import sys

import pytest
from fastapi.testclient import TestClient

from job_assistant import auth
from job_assistant import budget as budget_module
from job_assistant import config, cv_store, skills_cache

# The developer's backend/.env is never read, so the suite behaves as it does in a
# clean checkout. Tests of .env loading pass their own file.
for settings_class in (
    config.Settings,
    config.ProviderSettings,
    config.CorsSettings,
    config.LimitSettings,
    config.LogSettings,
    config.AuthSettings,
    config.BillingSettings,
):
    settings_class.model_config["env_file"] = None

# Set before the app is imported. Dummy keys replace any exported real ones.
os.environ["DEEPSEEK_API_KEY"] = "dummy-deepseek-key"
os.environ["TYPESAFE_API_KEY"] = "dummy-typesafe-key"
os.environ["ALLOWED_ORIGINS"] = "http://allowed.test"
# high enough that no other test reaches them; test_rate_limit.py sets its own
os.environ["RATE_LIMIT_PER_MINUTE"] = "100000"
os.environ["RATE_LIMIT_PER_DAY"] = "100000"
os.environ["DAILY_TOKEN_BUDGET"] = "1000000000"
os.environ["IP_RATE_LIMIT_PER_MINUTE"] = "100000"
os.environ["IP_RATE_LIMIT_PER_DAY"] = "100000"
os.environ["SESSION_RATE_LIMIT_PER_MINUTE"] = "100000"
os.environ["SESSION_RATE_LIMIT_PER_DAY"] = "100000"
os.environ["CALLER_DAILY_TOKEN_BUDGET"] = "1000000000"
os.environ.pop("TOKEN_SIGNING_KEY", None)
os.environ.pop("REVOKED_TOKENS_FILE", None)
for name in config.BillingSettings.model_fields:
    os.environ.pop(name.upper(), None)
os.environ["LOG_LEVEL"] = "INFO"


@pytest.fixture(autouse=True)
def network_attempts(monkeypatch):
    """Refuse to open a connection, and fail the test that tried.

    Failing afterwards matters: the provider SDKs turn a refused connection into
    an error that the application handles, which a test could mistake for success.
    """
    attempts = []

    def refuse(address):
        attempts.append(address)
        raise OSError(f"network access is disabled in tests: {address}")

    real_connect = socket.socket.connect

    def connect(sock, address):
        # Windows builds the event loop's socket pair over loopback
        if sys.platform == "win32" and address[0] in ("127.0.0.1", "::1"):
            return real_connect(sock, address)
        refuse(address)

    monkeypatch.setattr(socket.socket, "connect", connect)
    monkeypatch.setattr(socket.socket, "connect_ex", connect)
    monkeypatch.setattr(socket, "getaddrinfo", lambda host, *a, **kw: refuse(host))
    yield attempts
    assert not attempts, f"the test tried to use the network: {attempts}"


@pytest.fixture(autouse=True)
def fresh_budget(monkeypatch):
    """Token counts must not carry over from one test to the next."""
    monkeypatch.setattr(budget_module.budget, "_day", None)


@pytest.fixture(autouse=True)
def fresh_skills_cache():
    """A CV cached by one test must not spare another its extraction call."""
    skills_cache.cv_skills_cache.clear()


@pytest.fixture
def client():
    """A client for the shared app. Dependency overrides are removed afterwards."""
    # imported here, after the environment above is set
    from job_assistant.main import app

    yield TestClient(app)
    app.dependency_overrides.clear()


@pytest.fixture(autouse=True)
def fresh_cv_store():
    """A CV uploaded by one test must not be there in the next."""
    cv_store.cv_store.clear()


@pytest.fixture(autouse=True)
def signed_in(monkeypatch):
    """Every TestClient sends a token, each its own. test_auth.py tests without."""
    init = TestClient.__init__

    def with_token(self, *args, **kwargs):
        init(self, *args, **kwargs)
        self.headers["Authorization"] = f"Bearer {auth.issue()[0]}"

    monkeypatch.setattr(TestClient, "__init__", with_token)
    auth.revocations.clear()
