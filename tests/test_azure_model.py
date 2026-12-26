from unittest.mock import patch

import pytest
from backend.config import SessionConfig
from backend.models import azure_base_endpoint, create_model


def azure_config(**overrides):
    return SessionConfig(mode="azure", api_key="test-key",
                         azure_endpoint="https://example.openai.azure.com",
                         azure_deployment="my-deployment", **overrides)


def test_v1_uses_deployment_and_resource_endpoint():
    with patch("langchain_openai.ChatOpenAI") as model:
        create_model(azure_config())
    assert model.call_args.kwargs["model"] == "my-deployment"
    assert model.call_args.kwargs["base_url"] == "https://example.openai.azure.com/openai/v1/"
    assert model.call_args.kwargs["temperature"] is None


def test_dated_api_requires_version():
    with pytest.raises(ValueError, match="version"):
        create_model(azure_config(azure_api_style="dated"))
    with patch("langchain_openai.AzureChatOpenAI") as model:
        create_model(azure_config(azure_api_style="dated", azure_api_version="2024-10-21"))
    assert model.call_args.kwargs["azure_deployment"] == "my-deployment"
    assert model.call_args.kwargs["api_version"] == "2024-10-21"


@pytest.mark.parametrize("url", ["http://example.openai.azure.com",
    "https://example.openai.azure.com.evil.test", "https://example.openai.azure.com/openai/v1/",
    "https://user@example.openai.azure.com"])
def test_reject_unsafe_endpoint(url):
    with pytest.raises(ValueError):
        azure_base_endpoint(url)
