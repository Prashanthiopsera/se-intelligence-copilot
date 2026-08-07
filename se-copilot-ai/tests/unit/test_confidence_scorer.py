from src.services.confidence_scorer import (
    context_limitation_note,
    is_low_confidence,
    score_confidence,
)


def test_score_confidence_high_with_full_context_and_good_critique():
    score = score_confidence(
        has_prospect_brief=True, has_meeting_notes=True, critique_score=0.9, source_count=3
    )
    assert score > 0.7


def test_score_confidence_low_with_no_context():
    score = score_confidence(
        has_prospect_brief=False, has_meeting_notes=False, critique_score=0.4, source_count=0
    )
    assert is_low_confidence(score)


def test_score_confidence_clamped_to_unit_interval():
    score = score_confidence(
        has_prospect_brief=True, has_meeting_notes=True, critique_score=5.0, source_count=100
    )
    assert 0.0 <= score <= 1.0


def test_context_limitation_note_present_when_context_missing():
    note = context_limitation_note(has_prospect_brief=False, has_meeting_notes=False)
    assert note is not None
    assert "no prospect brief" in note
    assert "no meeting notes" in note


def test_context_limitation_note_absent_when_context_complete():
    note = context_limitation_note(has_prospect_brief=True, has_meeting_notes=True)
    assert note is None
