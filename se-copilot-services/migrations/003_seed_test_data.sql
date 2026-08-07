-- Migration 003: Seed test data for teams and users
-- WARNING: This is a TEST-ONLY migration. Do NOT apply to production databases.
-- Provides one user per RBAC role and two sample teams for integration testing.

-- Insert sample teams (fixed UUIDs for deterministic fixture lookups)
INSERT INTO teams (id, name, created_at, updated_at)
VALUES
  ('00000000-0000-0000-0000-000000000001', 'Engineering SE Team',  now(), now()),
  ('00000000-0000-0000-0000-000000000002', 'West Region SE Team',  now(), now())
ON CONFLICT (id) DO NOTHING;

-- Insert sample users — one per RBAC role (SE, SE_Manager, Pre_Sales_Leader, Compliance_Officer, Admin)
INSERT INTO users (id, google_sub, email, display_name, roles, team_id, is_active, created_at, updated_at)
VALUES
  (
    '10000000-0000-0000-0000-000000000001',
    'test_google_sub_se_001',
    'se.user@test.example.com',
    'SE User One',
    ARRAY['SE'],
    '00000000-0000-0000-0000-000000000001',
    true,
    now(), now()
  ),
  (
    '10000000-0000-0000-0000-000000000002',
    'test_google_sub_manager_001',
    'se.manager@test.example.com',
    'SE Manager One',
    ARRAY['SE_Manager'],
    '00000000-0000-0000-0000-000000000001',
    true,
    now(), now()
  ),
  (
    '10000000-0000-0000-0000-000000000003',
    'test_google_sub_leader_001',
    'pre.sales.leader@test.example.com',
    'Pre-Sales Leader One',
    ARRAY['Pre_Sales_Leader'],
    '00000000-0000-0000-0000-000000000002',
    true,
    now(), now()
  ),
  (
    '10000000-0000-0000-0000-000000000004',
    'test_google_sub_compliance_001',
    'compliance.officer@test.example.com',
    'Compliance Officer One',
    ARRAY['Compliance_Officer'],
    NULL,
    true,
    now(), now()
  ),
  (
    '10000000-0000-0000-0000-000000000005',
    'test_google_sub_admin_001',
    'admin@test.example.com',
    'Admin User One',
    ARRAY['Admin'],
    NULL,
    true,
    now(), now()
  )
ON CONFLICT (id) DO NOTHING;

-- Set manager_user_id on teams now that users exist
UPDATE teams
SET manager_user_id = '10000000-0000-0000-0000-000000000002',
    updated_at      = now()
WHERE id = '00000000-0000-0000-0000-000000000001'
  AND manager_user_id IS NULL;

UPDATE teams
SET manager_user_id = '10000000-0000-0000-0000-000000000003',
    updated_at      = now()
WHERE id = '00000000-0000-0000-0000-000000000002'
  AND manager_user_id IS NULL;
