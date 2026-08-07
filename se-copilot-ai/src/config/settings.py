"""Centralized environment configuration for the AI orchestration service.

Secrets (LLM API keys, LangSmith API key) are injected at runtime by the
platform secrets manager and are never hard-coded here (Secrets
Management policy).
"""

import os
from dataclasses import dataclass


@dataclass(frozen=True)
class LlmGatewaySettings:
    default_model: str = os.environ.get("LLM_GATEWAY_DEFAULT_MODEL", "claude-sonnet-5")
    request_timeout_seconds: float = float(os.environ.get("LLM_GATEWAY_TIMEOUT_SECONDS", "20"))


@dataclass(frozen=True)
class LangSmithSettings:
    enabled: bool = os.environ.get("LANGCHAIN_TRACING_V2", "true").lower() == "true"
    project: str = os.environ.get("LANGCHAIN_PROJECT", "se-copilot-followup-agent")


@dataclass(frozen=True)
class FollowUpAgentSettings:
    # Below this critic score the generate-then-critique loop routes
    # back to draft_generator (bounded to MAX_ITERATIONS attempts).
    critique_quality_threshold: float = float(
        os.environ.get("FOLLOWUP_CRITIQUE_THRESHOLD", "0.6")
    )
    max_iterations: int = int(os.environ.get("FOLLOWUP_MAX_ITERATIONS", "2"))
    # Confidence scores below this are treated as "low confidence" and
    # must carry an explicit context-limitation statement (AC6).
    low_confidence_threshold: float = float(
        os.environ.get("FOLLOWUP_LOW_CONFIDENCE_THRESHOLD", "0.5")
    )
    meeting_notes_max_chars: int = int(
        os.environ.get("FOLLOWUP_MEETING_NOTES_MAX_CHARS", "50000")
    )


llm_gateway_settings = LlmGatewaySettings()
langsmith_settings = LangSmithSettings()
followup_agent_settings = FollowUpAgentSettings()
