"""Deterministic sample engagement/prospect-brief fixtures, committed
for use across unit and integration tests (AC12)."""

RICH_PROSPECT_BRIEF = {
    "company": "Acme Robotics",
    "industry": "Industrial Automation",
    "persona": "VP of Engineering",
    "pain_points": ["manual QA bottlenecks", "slow release cycles"],
}

RICH_MEETING_NOTES = (
    "Discussed rollout timeline for Q4, prospect asked for a security review doc "
    "and a pricing breakdown for 500 seats."
)

SPARSE_ENGAGEMENT = {
    "engagement_id": "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
    "prospect_brief": None,
    "meeting_notes": None,
}

RICH_ENGAGEMENT = {
    "engagement_id": "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    "prospect_brief": RICH_PROSPECT_BRIEF,
    "meeting_notes": RICH_MEETING_NOTES,
}
