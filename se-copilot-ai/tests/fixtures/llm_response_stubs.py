"""Deterministic stubbed LLM responses so agent tests never depend on a
live model call (AC12/AC16)."""

from typing import Callable


def make_stub_completion_fn(
    *,
    draft_responses: list,
    critique_responses: list,
) -> Callable[..., str]:
    """Returns a completion_fn compatible with LlmGateway that alternates
    between draft and critique responses based on the prompt content,
    consuming one entry from the relevant list per call (in order)."""
    state = {"draft_idx": 0, "critique_idx": 0}

    def completion_fn(prompt: str, *, model: str) -> str:
        if prompt.startswith("Assess whether"):
            idx = min(state["critique_idx"], len(critique_responses) - 1)
            state["critique_idx"] += 1
            return critique_responses[idx]
        idx = min(state["draft_idx"], len(draft_responses) - 1)
        state["draft_idx"] += 1
        return draft_responses[idx]

    return completion_fn


# A single low-quality draft followed by a high-quality revision -
# exercises the generate-then-critique loop.
LOW_THEN_HIGH_QUALITY_CRITIQUES = ["0.3 Needs more specific detail.", "0.9 Well grounded."]
TWO_DRAFTS = [
    "Hi there, following up on our chat.",
    "Hi team, following up on our discussion about the Q4 rollout timeline, the security "
    "review doc, and pricing for 500 seats as requested.",
]

# Consistently low critique score - exercises the max-iterations cutoff.
ALWAYS_LOW_QUALITY_CRITIQUES = ["0.2 Not grounded.", "0.2 Still not grounded.", "0.2 Still not grounded."]
REPEATED_DRAFT = ["This is a generic follow-up with little grounding."]
