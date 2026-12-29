"""The suite's own safety net: no test can reach a provider."""

import openai
import pytest

from job_assistant.clients import deepseek_client


def test_an_unstubbed_provider_call_is_blocked(network_attempts):
    client = deepseek_client._client().with_options(max_retries=0)

    with pytest.raises(openai.APIConnectionError):
        client.models.list()

    assert network_attempts
    network_attempts.clear()  # expected here; otherwise the test would fail
