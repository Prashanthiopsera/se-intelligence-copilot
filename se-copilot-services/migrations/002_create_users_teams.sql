-- Migration 002: Create teams and users tables for RBAC team-scoping
-- teams and users have a circular FK dependency:
--   users.team_id → teams.id
--   teams.manager_user_id → users.id
-- Resolved by: create teams (no FK yet), create users (FK to teams), then ALTER TABLE teams to add FK.

-- Create teams table (manager_user_id FK constraint added after users table exists)
CREATE TABLE IF NOT EXISTS teams (
  id               UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  name             TEXT        NOT NULL,
  manager_user_id  UUID,       -- FK to users(id) added below
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Create users table with FK to teams
CREATE TABLE IF NOT EXISTS users (
  id            UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  google_sub    TEXT        NOT NULL UNIQUE,
  email         TEXT        NOT NULL,
  display_name  TEXT,
  roles         TEXT[],
  team_id       UUID        REFERENCES teams (id) ON DELETE SET NULL,
  is_active     BOOLEAN     NOT NULL DEFAULT true,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Data classification: email contains Confidential PII
COMMENT ON COLUMN users.email IS 'PII classification: Confidential — stores the authenticated user email address; must be encrypted at rest and excluded from non-production exports';

-- Add circular FK: teams.manager_user_id → users.id (idempotent via DO block)
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM   pg_constraint
    WHERE  conname = 'fk_teams_manager_user_id'
      AND  conrelid = 'teams'::regclass
  ) THEN
    ALTER TABLE teams
      ADD CONSTRAINT fk_teams_manager_user_id
      FOREIGN KEY (manager_user_id) REFERENCES users (id) ON DELETE SET NULL;
  END IF;
END;
$$;

-- Indexes on users
CREATE INDEX IF NOT EXISTS idx_users_google_sub
  ON users (google_sub);

CREATE INDEX IF NOT EXISTS idx_users_team_id
  ON users (team_id);

CREATE INDEX IF NOT EXISTS idx_users_email
  ON users (email);
