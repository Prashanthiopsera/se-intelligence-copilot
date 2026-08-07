"""Unit tests for the follow-up LangGraph agent (AC4, AC5, AC6, AC10).

Uses mocked LLM responses via LlmGateway's injectable completion_fn so
no real model call is made.
"""

import pytest

from src.agents.followup_agent import run_followup_agent
from src.services.llm_gateway import LlmGateway
from tests.fixtures.engagement_fixtures import RICH_ENGAGEMENT, SPARSE_ENGAGEMENT
from tests.fixtures.llm_response_stubs import (
    ALWAYS_LOW_QUALITY_CRITIQUES,
    LOW_THEN_HIGH_QUALITY_CRITIQUES,
    REPEATED_DRAFT,
    TWO_DRAFTS,
    make_stub_completion_fn,
)


def test_generates_grounded_draft_with_confidence_and_sources():
    completion_fn = make_stub_completion_fn(
        draft_responses=TWO_DRAFTS, critique_responses=["0.9 Well grounded."]
    )
    gateway = LlmGateway(completion_fn=completion_fn)

    result = run_followup_agent(
        engagement_id=RICH_ENGAGEMENT["engagement_id"],
        draft_type="follow_up",
        prospect_brief=RICH_ENGAGEMENT["prospect_brief"],
        meeting_notes=RICH_ENGAGEMENT["meeting_notes"],
        llm_gateway=gateway,
    )

    assert result["draft_content"]
    assert 0.0 <= result["confidence_score"] <= 1.0
    assert len(result["sources"]) > 0
    assert result["iteration_count"] == 1


def test_generate_then_critique_loop_revises_on_low_initial_score():
    completion_fn = make_stub_completion_fn(
        draft_responses=TWO_DRAFTS, critique_responses=LOW_THEN_HIGH_QUALITY_CRITIQUES
    )
    gateway = LlmGateway(completion_fn=completion_fn)

    result = run_followup_agent(
        engagement_id=RICH_ENGAGEMENT["engagement_id"],
        draft_type="follow_up",
        prospect_brief=RICH_ENGAGEMENT["prospect_brief"],
        meeting_notes=RICH_ENGAGEMENT["meeting_notes"],
        llm_gateway=gateway,
    )

    # First draft scored 0.3 (below threshold) -> loop back to generator
    # for a second, revised draft that scores 0.9 -> proceed.
    assert result["iteration_count"] == 2
    assert result["draft_content"] == TWO_DRAFTS[1]
    assert result["confidence_score"] > 0.5


def test_stops_after_max_iterations_even_if_quality_stays_low():
    completion_fn = make_stub_completion_fn(
        draft_responses=REPEATED_DRAFT, critique_responses=ALWAYS_LOW_QUALITY_CRITIQUES
    )
    gateway = LlmGateway(completion_fn=completion_fn)

    result = run_followup_agent(
        engagement_id=RICH_ENGAGEMENT["engagement_id"],
        draft_type="follow_up",
        prospect_brief=RICH_ENGAGEMENT["prospect_brief"],
        meeting_notes=RICH_ENGAGEMENT["meeting_notes"],
        llm_gateway=gateway,
    )

    # Bounded to 2 iterations regardless of persistently low critique score.
    assert result["iteration_count"] == 2


def test_sparse_context_produces_low_confidence_draft_with_explicit_limitation_note():
    completion_fn = make_stub_completion_fn(
        draft_responses=["We do not have enough information to draft specifics."],
        critique_responses=["0.4 Limited grounding available."],
    )
    gateway = LlmGateway(completion_fn=completion_fn)

    result = run_followup_agent(
        engagement_id=SPARSE_ENGAGEMENT["engagement_id"],
        draft_type="meeting_prep",
        prospect_brief=SPARSE_ENGAGEMENT["prospect_brief"],
        meeting_notes=SPARSE_ENGAGEMENT["meeting_notes"],
        llm_gateway=gateway,
    )

    assert result["confidence_score"] < 0.5
    assert "context was limited" in result["draft_content"].lower()
    assert result["sources"] == []


@pytest.mark.parametrize("draft_type", ["follow_up", "meeting_prep"])
def test_context_assembler_includes_available_context_in_prompt(draft_type):
    seen_prompts = []

    def completion_fn(prompt: str, *, model: str) -> str:
        seen_prompts.append(prompt)
        if prompt.startswith("Assess whether"):
            return "0.9 Good."
        return "Draft content."

    gateway = LlmGateway(completion_fn=completion_fn)

    run_followup_agent(
        engagement_id=RICH_ENGAGEMENT["engagement_id"],
        draft_type=draft_type,
        prospect_brief=RICH_ENGAGEMENT["prospect_brief"],
        meeting_notes=RICH_ENGAGEMENT["meeting_notes"],
        llm_gateway=gateway,
    )

    draft_prompt = seen_prompts[0]
    assert "Acme Robotics" in draft_prompt
    assert "Q4 rollout timeline" in draft_prompt
