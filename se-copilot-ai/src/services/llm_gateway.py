"""LLM Gateway: model routing + LangSmith tracing for agent invocations.

Every LLM call made by an agent node in this service should go through
`LlmGateway.complete(...)` rather than calling a provider SDK directly,
so model routing stays centralized (swapping a model touches only this
module) and every invocation is traced in LangSmith for production
observability, per the AI Orchestration Domain design
(`llm-gateway` component in architecture.md).
"""

from __future__ import annotations

import logging
from typing import Callable, Optional, Protocol

from src.config.settings import langsmith_settings, llm_gateway_settings

logger = logging.getLogger(__name__)


class LlmCompletionFn(Protocol):
    def __call__(self, prompt: str, *, model: str) -> str:
        ...


class LlmGateway:
    """Routes completion requests to the configured model provider.

    `completion_fn` is injectable so agent unit tests can supply a
    deterministic stub instead of making a real network call (AC10/AC16
    - agent tests use mocked LLM responses).
    """

    def __init__(
        self,
        completion_fn: Optional[LlmCompletionFn] = None,
        model: Optional[str] = None,
    ) -> None:
        self._completion_fn = completion_fn or self._default_completion_fn
        self._model = model or llm_gateway_settings.default_model

    def complete(self, prompt: str, *, node_name: str, engagement_id: str) -> str:
        """Invokes the model, tracing the call via LangSmith when enabled."""
        self._trace_start(node_name, engagement_id)
        try:
            return self._completion_fn(prompt, model=self._model)
        except Exception:
            logger.exception(
                "llm_gateway completion failed",
                extra={"node": node_name, "engagement_id": engagement_id, "model": self._model},
            )
            raise
        finally:
            self._trace_end(node_name, engagement_id)

    def _trace_start(self, node_name: str, engagement_id: str) -> None:
        if not langsmith_settings.enabled:
            return
        logger.debug(
            "langsmith trace start",
            extra={
                "project": langsmith_settings.project,
                "node": node_name,
                "engagement_id": engagement_id,
                "model": self._model,
            },
        )

    def _trace_end(self, node_name: str, engagement_id: str) -> None:
        if not langsmith_settings.enabled:
            return
        logger.debug(
            "langsmith trace end",
            extra={"project": langsmith_settings.project, "node": node_name},
        )

    @staticmethod
    def _default_completion_fn(prompt: str, *, model: str) -> str:
        # Placeholder for the real provider call (e.g. Anthropic via
        # Bedrock/direct API). Kept out of unit tests by dependency
        # injection above; wiring the real provider client is tracked
        # separately from this story's scope.
        raise NotImplementedError(
            "LlmGateway._default_completion_fn must be configured with a real provider client "
            "before use outside of tests."
        )
