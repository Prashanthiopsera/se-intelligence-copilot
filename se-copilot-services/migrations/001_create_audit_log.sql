-- Migration 001: Create audit_log table with immutability enforcement
-- Classification: Restricted — minimum 1-year retention required
-- DO NOT manually UPDATE or DELETE from this table; immutability is enforced at the database level.

-- Enable pgcrypto for UUID generation
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- Create schema_migrations tracking table (used by the migration runner)
CREATE TABLE IF NOT EXISTS schema_migrations (
  id      SERIAL       PRIMARY KEY,
  name    VARCHAR(255) NOT NULL UNIQUE,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Create append-only audit log table
CREATE TABLE IF NOT EXISTS audit_log (
  id             UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id       UUID,                        -- nullable: NULL for system-generated events
  actor_email    TEXT,                        -- PII: Confidential
  action         TEXT        NOT NULL,
  resource_type  TEXT        NOT NULL,
  resource_id    TEXT,
  change_details JSONB,
  ip_address     INET,
  user_agent     TEXT,
  timestamp      TIMESTAMPTZ NOT NULL DEFAULT now(),
  metadata       JSONB
);

-- Data classification: actor_email contains Confidential PII
COMMENT ON COLUMN audit_log.actor_email IS 'PII classification: Confidential — stores the authenticated actor email address; must be encrypted at rest and excluded from non-production exports';

-- Performance indexes
CREATE INDEX IF NOT EXISTS idx_audit_log_timestamp
  ON audit_log (timestamp);

CREATE INDEX IF NOT EXISTS idx_audit_log_actor_id_timestamp
  ON audit_log (actor_id, timestamp);

CREATE INDEX IF NOT EXISTS idx_audit_log_resource
  ON audit_log (resource_type, resource_id);

CREATE INDEX IF NOT EXISTS idx_audit_log_action
  ON audit_log (action);

-- Immutability enforcement function
-- Raises an exception on any UPDATE or DELETE attempt, satisfying the SOC 2 control
-- for append-only audit records.
CREATE OR REPLACE FUNCTION prevent_audit_mutation()
  RETURNS TRIGGER
  LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'audit_log is immutable — updates and deletes are prohibited';
END;
$$;

-- Immutability trigger: fires BEFORE any UPDATE or DELETE on audit_log
-- This is a database-level control, not application-level, ensuring SOC 2 compliance.
DROP TRIGGER IF EXISTS audit_log_immutability ON audit_log;
CREATE TRIGGER audit_log_immutability
  BEFORE UPDATE OR DELETE ON audit_log
  FOR EACH ROW
  EXECUTE FUNCTION prevent_audit_mutation();
