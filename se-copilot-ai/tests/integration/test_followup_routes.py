"""Integration test exercising the AI orchestration service's HTTP
endpoint end-to-end (request -> agent graph -> response), with the LLM
gateway stubbed so no live model call is made (AC11)."""

from fastapi.testclient import TestClient

import src.api.followup_routes as followup_routes_module
from src.api.main import app
from src.services.llm_gateway import LlmGateway
from tests.fixtures.engagement_fixtures import RICH_ENGAGEMENT, SPARSE_ENGAGEMENT
from tests.fixtures.llm_response_stubs import TWO_DRAFTS, make_stub_completion_fn

client = TestClient(app)


def _patch_agent_with_stub_gateway(monkeypatch, draft_responses, critique_responses):
    completion_fn = make_stub_completion_fn(
        draft_responses=draft_responses, critique_responses=critique_responses
    )
    stub_gateway = LlmGateway(completion_fn=completion_fn)

    original_run = followup_routes_module.run_followup_agent

    def patched_run_followup_agent(**kwargs):
        kwargs["llm_gateway"] = stub_gateway
        return original_run(**kwargs)

    monkeypatch.setattr(followup_routes_module, "run_followup_agent", patched_run_followup_agent)


def test_post_followup_draft_returns_grounded_draft_with_sources(monkeypatch):
    _patch_agent_with_stub_gateway(monkeypatch, TWO_DRAFTS, ["0.9 Well grounded."])

    response = client.post(
        "/api/v1/agents/followup/draft",
        json={
            "engagement_id": RICH_ENGAGEMENT["engagement_id"],
            "draft_type": "follow_up",
            "prospect_brief": RICH_ENGAGEMENT["prospect_brief"],
            "meeting_notes": RICH_ENGAGEMENT["meeting_notes"],
        },
    )

    assert response.status_code == 200
    body = response.json()
    assert body["content"]
    assert 0.0 <= body["confidence_score"] <= 1.0
    assert len(body["sources"]) > 0


def test_post_followup_draft_sparse_context_returns_low_confidence(monkeypatch):
    _patch_agent_with_stub_gateway(
        monkeypatch,
        ["We do not have enough information to draft specifics."],
        ["0.4 Limited grounding."],
    )

    response = client.post(
        "/api/v1/agents/followup/draft",
        json={
            "engagement_id": SPARSE_ENGAGEMENT["engagement_id"],
            "draft_type": "meeting_prep",
            "prospect_brief": SPARSE_ENGAGEMENT["prospect_brief"],
            "meeting_notes": SPARSE_ENGAGEMENT["meeting_notes"],
        },
    )

    assert response.status_code == 200
    body = response.json()
    assert body["confidence_score"] < 0.5
    assert "context was limited" in body["content"].lower()


def test_post_followup_draft_returns_503_when_agent_fails(monkeypatch):
    def failing_run_followup_agent(**kwargs):
        raise RuntimeError("LLM provider outage")

    monkeypatch.setattr(followup_routes_module, "run_followup_agent", failing_run_followup_agent)

    response = client.post(
        "/api/v1/agents/followup/draft",
        json={
            "engagement_id": RICH_ENGAGEMENT["engagement_id"],
            "draft_type": "follow_up",
        },
    )

    assert response.status_code == 503


def test_post_followup_draft_rejects_invalid_draft_type():
    response = client.post(
        "/api/v1/agents/followup/draft",
        json={"engagement_id": RICH_ENGAGEMENT["engagement_id"], "draft_type": "summary"},
    )

    assert response.status_code == 422
