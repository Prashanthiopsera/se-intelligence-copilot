"""API endpoint that receives follow-up draft generation requests from
the BFF and invokes the follow-up agent graph.

Errors (LLM failures, context assembly failures) are caught, logged
with structured context (engagement_id, agent_node, error_type), and
surfaced as a 503 so the BFF can apply its own retry/circuit-breaker
policy without ever forwarding a partial or fabricated draft
(Error Handling policy).
"""

from __future__ import annotations

import logging

from fastapi import APIRouter, HTTPException

from src.agents.followup_agent import run_followup_agent
from src.models.followup_models import (
    GenerateFollowUpDraftRequest,
    GenerateFollowUpDraftResponse,
)

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/v1/agents/followup", tags=["followup-agent"])


@router.post("/draft", response_model=GenerateFollowUpDraftResponse)
async def generate_followup_draft(
    request: GenerateFollowUpDraftRequest,
) -> GenerateFollowUpDraftResponse:
    try:
        final_state = run_followup_agent(
            engagement_id=request.engagement_id,
            draft_type=request.draft_type,
            prospect_brief=request.prospect_brief,
            meeting_notes=request.meeting_notes,
            context_truncated=request.context_truncated,
        )
    except Exception as exc:  # noqa: BLE001 - surfaced deliberately as 503
        logger.error(
            "followup agent invocation failed",
            extra={
                "engagement_id": request.engagement_id,
                "error_type": type(exc).__name__,
            },
        )
        raise HTTPException(
            status_code=503,
            detail="Draft generation service temporarily unavailable",
        ) from exc

    return GenerateFollowUpDraftResponse(
        content=final_state["draft_content"],
        confidence_score=final_state["confidence_score"],
        sources=final_state["sources"],
    )
