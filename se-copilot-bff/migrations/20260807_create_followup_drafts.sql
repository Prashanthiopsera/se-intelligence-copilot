-- WO-059: Follow-Up Draft Generation API
-- Creates the followup_drafts table used to persist AI-generated
-- follow-up email / meeting-prep drafts. Draft content is
-- field-level encrypted via pgcrypto because it contains prospect PII
-- and is classified Confidential.

BEGIN;

CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS followup_drafts (
    draft_id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    engagement_id     UUID NOT NULL REFERENCES engagements(engagement_id),
    user_id           UUID NOT NULL REFERENCES users(user_id),
    -- JSONB column holding a hex-encoded pgcrypto ciphertext, e.g.
    -- '"4a6f3e..."'::jsonb. The application encrypts the plaintext draft
    -- text with pgp_sym_encrypt(...) and stores encode(..., 'hex') as a
    -- JSONB string (see followup.repository.ts); reads decode(...) it
    -- back and decrypt with pgp_sym_decrypt. This keeps the column type
    -- JSONB (schema contract) while ensuring the payload is unreadable
    -- at rest without the encryption key (field-level encryption,
    -- policy A04).
    draft_content     JSONB NOT NULL,
    draft_type        VARCHAR(20) NOT NULL CHECK (draft_type IN ('follow_up', 'meeting_prep')),
    status             VARCHAR(20) NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'confirmed', 'discarded')),
    confidence_score  NUMERIC(3,2) NOT NULL CHECK (confidence_score >= 0.0 AND confidence_score <= 1.0),
    sources           JSONB NOT NULL DEFAULT '[]',
    created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
    confirmed_at      TIMESTAMPTZ NULL
);

CREATE INDEX IF NOT EXISTS idx_followup_drafts_user_engagement
    ON followup_drafts (user_id, engagement_id);

CREATE INDEX IF NOT EXISTS idx_followup_drafts_status
    ON followup_drafts (status);

-- Keep updated_at current on any row mutation (e.g. status transitions
-- performed by WO-060/WO-061).
CREATE OR REPLACE FUNCTION set_followup_drafts_updated_at()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = now();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_followup_drafts_updated_at ON followup_drafts;
CREATE TRIGGER trg_followup_drafts_updated_at
    BEFORE UPDATE ON followup_drafts
    FOR EACH ROW
    EXECUTE FUNCTION set_followup_drafts_updated_at();

COMMENT ON TABLE followup_drafts IS
    'AI-generated follow-up / meeting-prep drafts. Data classification: Confidential (contains prospect PII). Retention: purged with parent engagement.';
COMMENT ON COLUMN followup_drafts.draft_content IS
    'pgcrypto-encrypted (pgp_sym_encrypt) JSON-shaped draft content. Decrypt with pgp_sym_decrypt using the application encryption key.';

COMMIT;
