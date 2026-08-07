"""Pydantic request/response models for the follow-up agent API,
matching the payload shape sent by the BFF's AiOrchestrationClient."""

from __future__ import annotations

from typing import List, Literal, Optional

from pydantic import BaseModel, Field


class DraftSourceModel(BaseModel):
    type: str
    reference: str
    snippet: str


class GenerateFollowUpDraftRequest(BaseModel):
    engagement_id: str
    draft_type: Literal["follow_up", "meeting_prep"]
    prospect_brief: Optional[dict] = None
    meeting_notes: Optional[str] = None
    context_truncated: bool = False


class GenerateFollowUpDraftResponse(BaseModel):
    content: str
    confidence_score: float = Field(ge=0.0, le=1.0)
    sources: List[DraftSourceModel]
