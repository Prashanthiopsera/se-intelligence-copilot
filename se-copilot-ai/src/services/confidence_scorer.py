"""Confidence scoring for AI-generated follow-up drafts.

The score reflects how well the draft is grounded in available
engagement context (prospect brief + meeting notes) and how the critic
evaluated it. Sparse context must yield a low score rather than a
fabricated but confident-looking draft (constraint: never fabricate).
"""

from __future__ import annotations

from typing import Optional


def score_confidence(
    *,
    has_prospect_brief: bool,
    has_meeting_notes: bool,
    critique_score: float,
    source_count: int,
) -> float:
    """Computes a final confidence score in [0.0, 1.0].

    The score combines:
      - context availability (40%): whether there was a prospect brief
        and/or meeting notes to ground the draft in,
      - critic assessment (40%): the critic_evaluator's grounding/
        relevance score for the final draft iteration,
      - source attribution (20%): how many distinct context elements
        the draft actually cites.
    """
    context_component = 0.0
    if has_prospect_brief:
        context_component += 0.6
    if has_meeting_notes:
        context_component += 0.4

    critique_component = max(0.0, min(1.0, critique_score))

    source_component = min(1.0, source_count / 3.0)

    score = (0.4 * context_component) + (0.4 * critique_component) + (0.2 * source_component)
    return round(max(0.0, min(1.0, score)), 2)


def is_low_confidence(score: float, *, threshold: float = 0.5) -> bool:
    return score < threshold


def context_limitation_note(
    has_prospect_brief: bool, has_meeting_notes: bool
) -> Optional[str]:
    """Returns an explicit, human-readable statement of what context was
    missing, to be appended to low-confidence drafts (AC6, constraint:
    never fabricate — state limitations instead)."""
    if has_prospect_brief and has_meeting_notes:
        return None

    missing = []
    if not has_prospect_brief:
        missing.append("no prospect brief was available")
    if not has_meeting_notes:
        missing.append("no meeting notes were provided")

    return (
        "Context was limited for this draft (" + "; ".join(missing) + "). "
        "Please review carefully and add specific details before sending."
    )
