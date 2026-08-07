"""Shared graph state for the follow-up drafting agent.

Mirrors the AI Orchestration Domain's `agent-state` convention: a
TypedDict threaded through every LangGraph node so state stays
serializable and inspectable in LangSmith traces.
"""

from __future__ import annotations

from typing import List, Optional, TypedDict


class DraftSource(TypedDict):
    type: str
    reference: str
    snippet: str


class FollowUpState(TypedDict):
    # --- inputs ---
    engagement_id: str
    draft_type: str  # 'follow_up' | 'meeting_prep'
    prospect_brief: Optional[dict]
    meeting_notes: Optional[str]
    context_truncated: bool

    # --- working state ---
    engagement_context: str
    draft_content: str
    critique_feedback: str
    critique_score: float
    confidence_score: float
    sources: List[DraftSource]
    iteration_count: int


def initial_state(
    *,
    engagement_id: str,
    draft_type: str,
    prospect_brief: Optional[dict],
    meeting_notes: Optional[str],
    context_truncated: bool = False,
) -> FollowUpState:
    return FollowUpState(
        engagement_id=engagement_id,
        draft_type=draft_type,
        prospect_brief=prospect_brief,
        meeting_notes=meeting_notes,
        context_truncated=context_truncated,
        engagement_context="",
        draft_content="",
        critique_feedback="",
        critique_score=0.0,
        confidence_score=0.0,
        sources=[],
        iteration_count=0,
    )
