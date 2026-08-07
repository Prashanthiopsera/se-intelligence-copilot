-- Prerequisite tables referenced by followup_drafts (WO-059).
--
-- users / engagements / audit_log are owned by the foundation, engagement,
-- and cross-cutting infrastructure epics respectively (WO-017 / WO-034 /
-- WO-004, listed as blockers for this story). They are not yet present in
-- this branch, so this migration creates the minimal shape this story
-- depends on (ownership FK targets + append-only audit sink). The owning
-- epics may extend these tables further; this migration must not be
-- treated as their full schema.

BEGIN;

CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS users (
    user_id     UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    email       VARCHAR(320) NOT NULL UNIQUE,
    display_name VARCHAR(255),
    roles       JSONB NOT NULL DEFAULT '[]',
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS engagements (
    engagement_id   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_user_id   UUID NOT NULL REFERENCES users(user_id),
    prospect_name   VARCHAR(255),
    prospect_brief  JSONB,
    meeting_notes   TEXT,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_engagements_owner_user_id ON engagements (owner_user_id);

-- Append-only audit log (US-010 / policy A09). No UPDATE/DELETE grants
-- are issued against this table for application roles; it is
-- insert-only from the service layer.
CREATE TABLE IF NOT EXISTS audit_log (
    audit_id        UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    actor_id        UUID NOT NULL,
    operation       VARCHAR(30) NOT NULL,
    resource_type   VARCHAR(50) NOT NULL,
    resource_id     UUID NULL,
    metadata        JSONB NOT NULL DEFAULT '{}',
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_audit_log_resource ON audit_log (resource_type, resource_id);
CREATE INDEX IF NOT EXISTS idx_audit_log_actor ON audit_log (actor_id);

COMMIT;
