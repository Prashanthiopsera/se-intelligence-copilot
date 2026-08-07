"""Follow-up drafting agent: a LangGraph graph implementing a
generate-then-critique pattern (evaluator-optimizer) so every draft is
grounded in engagement context before it reaches the SE.

Graph:

    context_assembler -> draft_generator -> critic_evaluator
                                ^                 |
                                |   (score below threshold and
                                |    iteration_count < max)
                                +-----------------+
                                                  |
                                (score >= threshold OR max iterations)
                                                  v
                                          confidence_scorer -> END

Nodes:
  - context_assembler: formats prospect brief + meeting notes into a
    single context string and records which context elements are
    available as candidate sources.
  - draft_generator: produces (or revises, using critique_feedback) the
    draft content via the LLM gateway.
  - critic_evaluator: assesses grounding/relevance of the current draft
    against the assembled context; never approves fabricated claims.
  - confidence_scorer: computes the final confidence score and, when the
    score is low, appends an explicit context-limitation statement
    (never fabricates missing detail).
"""

from __future__ import annotations

import logging
from typing import Optional

from langgraph.graph import END, StateGraph

from src.agents.followup_state import FollowUpState, initial_state
from src.config.settings import followup_agent_settings
from src.services.confidence_scorer import (
    context_limitation_note,
    is_low_confidence,
    score_confidence,
)
from src.services.llm_gateway import LlmGateway

logger = logging.getLogger(__name__)


def _format_engagement_context(state: FollowUpState) -> str:
    parts = []
    brief = state.get("prospect_brief")
    if brief:
        parts.append(f"Prospect brief: {brief}")
    notes = state.get("meeting_notes")
    if notes:
        parts.append(f"Meeting notes: {notes}")
    if not parts:
        return "No prospect brief or meeting notes are available for this engagement."
    return "\n".join(parts)


def context_assembler(state: FollowUpState) -> FollowUpState:
    state["engagement_context"] = _format_engagement_context(state)

    sources = []
    brief = state.get("prospect_brief")
    if brief:
        for key in list(brief.keys())[:5]:
            sources.append(
                {
                    "type": "prospect_brief",
                    "reference": key,
                    "snippet": str(brief[key])[:200],
                }
            )
    notes = state.get("meeting_notes")
    if notes:
        sources.append(
            {
                "type": "meeting_notes",
                "reference": "meeting_notes",
                "snippet": notes[:200],
            }
        )
    state["sources"] = sources
    return state


def _build_draft_prompt(state: FollowUpState) -> str:
    kind = "follow-up email" if state["draft_type"] == "follow_up" else "meeting-prep summary"
    base = (
        f"Draft a {kind} for the SE based strictly on the following engagement context. "
        "Do not invent details that are not present in the context; if context is missing, "
        "state that explicitly instead of fabricating.\n\n"
        f"Context:\n{state['engagement_context']}"
    )
    if state.get("critique_feedback"):
        base += f"\n\nRevise the previous draft to address this feedback: {state['critique_feedback']}"
    return base


def make_draft_generator(llm_gateway: LlmGateway):
    def draft_generator(state: FollowUpState) -> FollowUpState:
        prompt = _build_draft_prompt(state)
        state["draft_content"] = llm_gateway.complete(
            prompt, node_name="draft_generator", engagement_id=state["engagement_id"]
        )
        state["iteration_count"] = state.get("iteration_count", 0) + 1
        return state

    return draft_generator


def _build_critique_prompt(state: FollowUpState) -> str:
    return (
        "Assess whether the following draft is fully grounded in the given context "
        "(no fabricated claims) and relevant to the engagement. Respond with a score "
        "between 0.0 and 1.0 and brief feedback.\n\n"
        f"Context:\n{state['engagement_context']}\n\nDraft:\n{state['draft_content']}"
    )


def make_critic_evaluator(llm_gateway: LlmGateway, score_parser=None):
    """`score_parser` extracts a float score from the critic's raw
    response; injectable so tests can supply deterministic parsing
    without depending on a specific LLM output format."""

    def default_score_parser(raw: str) -> float:
        try:
            return float(raw.strip().split()[0])
        except (ValueError, IndexError):
            return 0.0

    parser = score_parser or default_score_parser

    def critic_evaluator(state: FollowUpState) -> FollowUpState:
        prompt = _build_critique_prompt(state)
        raw = llm_gateway.complete(
            prompt, node_name="critic_evaluator", engagement_id=state["engagement_id"]
        )
        state["critique_score"] = parser(raw)
        state["critique_feedback"] = raw
        return state

    return critic_evaluator


def confidence_scorer_node(state: FollowUpState) -> FollowUpState:
    score = score_confidence(
        has_prospect_brief=bool(state.get("prospect_brief")),
        has_meeting_notes=bool(state.get("meeting_notes")),
        critique_score=state.get("critique_score", 0.0),
        source_count=len(state.get("sources", [])),
    )
    state["confidence_score"] = score

    if is_low_confidence(score, threshold=followup_agent_settings.low_confidence_threshold):
        note = context_limitation_note(
            has_prospect_brief=bool(state.get("prospect_brief")),
            has_meeting_notes=bool(state.get("meeting_notes")),
        )
        if note:
            state["draft_content"] = f"{state['draft_content']}\n\n{note}".strip()

    return state


def _should_continue_critiquing(state: FollowUpState) -> str:
    below_threshold = state.get("critique_score", 0.0) < followup_agent_settings.critique_quality_threshold
    under_max_iterations = state.get("iteration_count", 0) < followup_agent_settings.max_iterations
    if below_threshold and under_max_iterations:
        return "draft_generator"
    return "confidence_scorer"


def build_followup_agent_graph(llm_gateway: Optional[LlmGateway] = None):
    """Compiles the generate-then-critique LangGraph for follow-up
    drafting. `llm_gateway` is injectable so tests can supply a stub
    that returns deterministic responses (AC10/AC16)."""
    gateway = llm_gateway or LlmGateway()

    graph = StateGraph(FollowUpState)
    graph.add_node("context_assembler", context_assembler)
    graph.add_node("draft_generator", make_draft_generator(gateway))
    graph.add_node("critic_evaluator", make_critic_evaluator(gateway))
    graph.add_node("confidence_scorer", confidence_scorer_node)

    graph.set_entry_point("context_assembler")
    graph.add_edge("context_assembler", "draft_generator")
    graph.add_edge("draft_generator", "critic_evaluator")
    graph.add_conditional_edges(
        "critic_evaluator",
        _should_continue_critiquing,
        {"draft_generator": "draft_generator", "confidence_scorer": "confidence_scorer"},
    )
    graph.add_edge("confidence_scorer", END)

    return graph.compile()


def run_followup_agent(
    *,
    engagement_id: str,
    draft_type: str,
    prospect_brief: Optional[dict],
    meeting_notes: Optional[str],
    context_truncated: bool = False,
    llm_gateway: Optional[LlmGateway] = None,
) -> FollowUpState:
    """Convenience entry point used by the API layer: builds the initial
    state, runs the compiled graph, and returns the final state."""
    app = build_followup_agent_graph(llm_gateway)
    state = initial_state(
        engagement_id=engagement_id,
        draft_type=draft_type,
        prospect_brief=prospect_brief,
        meeting_notes=meeting_notes,
        context_truncated=context_truncated,
    )
    try:
        return app.invoke(state)
    except Exception:
        logger.exception(
            "followup agent graph execution failed",
            extra={"engagement_id": engagement_id, "draft_type": draft_type},
        )
        raise
