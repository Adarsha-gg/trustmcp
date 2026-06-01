"""Environment-driven settings and model resolution.

Everything is optional with safe defaults so the project runs in a bare demo
(no API keys, no Logfire token) and lights up fully when credentials are present.
"""

from __future__ import annotations

import os
from dataclasses import dataclass
from functools import lru_cache

from dotenv import load_dotenv

# Load agents/.env if present (does not override real environment variables).
load_dotenv()

# Provider keys that imply a usable real model, mapped to the model-string prefix
# pydantic-ai expects. Pydantic AI Gateway is preferred: one Logfire Gateway key
# can route to multiple upstream providers via `gateway/<api-format>:<model>`.
_PROVIDER_KEYS: dict[str, str] = {
    "gateway/anthropic": "PYDANTIC_AI_GATEWAY_API_KEY",
    "gateway/bedrock": "PYDANTIC_AI_GATEWAY_API_KEY",
    "gateway/google-cloud": "PYDANTIC_AI_GATEWAY_API_KEY",
    "gateway/groq": "PYDANTIC_AI_GATEWAY_API_KEY",
    "gateway/openai": "PYDANTIC_AI_GATEWAY_API_KEY",
    "anthropic": "ANTHROPIC_API_KEY",
    "openai": "OPENAI_API_KEY",
    "google-gla": "GEMINI_API_KEY",
    "google": "GEMINI_API_KEY",
    "groq": "GROQ_API_KEY",
}

# Default model per provider when only a key (no TRUSTMCP_AGENT_MODEL) is given.
_DEFAULT_MODEL_FOR: dict[str, str] = {
    "PYDANTIC_AI_GATEWAY_API_KEY": "gateway/openai:gpt-5.2",
    "ANTHROPIC_API_KEY": "anthropic:claude-sonnet-4-6",
    "OPENAI_API_KEY": "openai:gpt-5.2",
    "GEMINI_API_KEY": "google-gla:gemini-3-flash-preview",
    "GROQ_API_KEY": "groq:llama-3.3-70b-versatile",
}


@dataclass(frozen=True)
class Settings:
    gateway_url: str
    agent_model: str | None
    operator_token: str | None
    logfire_token: str | None

    @property
    def mcp_endpoint(self) -> str:
        return f"{self.gateway_url.rstrip('/')}/api/mcp"

    @property
    def reset_endpoint(self) -> str:
        return f"{self.gateway_url.rstrip('/')}/api/reset"

    def has_real_model(self) -> bool:
        """True when a real model can actually be driven (model string + key)."""
        if not self.agent_model:
            return False
        provider = self.agent_model.split(":", 1)[0]
        key_var = _PROVIDER_KEYS.get(provider)
        return bool(key_var and os.getenv(key_var))


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    model = os.getenv("TRUSTMCP_AGENT_MODEL")
    # If no explicit model but a provider key exists, infer a sensible default.
    if not model:
        for key_var, default_model in _DEFAULT_MODEL_FOR.items():
            if os.getenv(key_var):
                model = default_model
                break
    return Settings(
        gateway_url=os.getenv("GATEWAY_URL", "http://localhost:3000"),
        agent_model=model,
        operator_token=os.getenv("TRUSTMCP_OPERATOR_TOKEN"),
        logfire_token=os.getenv("LOGFIRE_TOKEN"),
    )
