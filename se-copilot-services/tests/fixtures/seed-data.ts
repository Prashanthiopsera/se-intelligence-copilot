/**
 * Seed data fixtures — mirrors the rows inserted by migrations/003_seed_test_data.sql.
 * Import these objects in application-level tests wherever deterministic
 * team/user data is needed.
 */

export interface TeamFixture {
  id: string;
  name: string;
  manager_user_id: string | null;
}

export interface UserFixture {
  id: string;
  google_sub: string;
  email: string;
  display_name: string;
  roles: string[];
  team_id: string | null;
  is_active: boolean;
}

/**
 * Two sample teams seeded by migration 003.
 * manager_user_id matches the corresponding user fixtures below.
 */
export const TEST_TEAMS: TeamFixture[] = [
  {
    id: '00000000-0000-0000-0000-000000000001',
    name: 'Engineering SE Team',
    manager_user_id: '10000000-0000-0000-0000-000000000002', // SE Manager One
  },
  {
    id: '00000000-0000-0000-0000-000000000002',
    name: 'West Region SE Team',
    manager_user_id: '10000000-0000-0000-0000-000000000003', // Pre-Sales Leader One
  },
];

/**
 * Five sample users — one per RBAC role — seeded by migration 003.
 */
export const TEST_USERS: UserFixture[] = [
  {
    id: '10000000-0000-0000-0000-000000000001',
    google_sub: 'test_google_sub_se_001',
    email: 'se.user@test.example.com',
    display_name: 'SE User One',
    roles: ['SE'],
    team_id: '00000000-0000-0000-0000-000000000001',
    is_active: true,
  },
  {
    id: '10000000-0000-0000-0000-000000000002',
    google_sub: 'test_google_sub_manager_001',
    email: 'se.manager@test.example.com',
    display_name: 'SE Manager One',
    roles: ['SE_Manager'],
    team_id: '00000000-0000-0000-0000-000000000001',
    is_active: true,
  },
  {
    id: '10000000-0000-0000-0000-000000000003',
    google_sub: 'test_google_sub_leader_001',
    email: 'pre.sales.leader@test.example.com',
    display_name: 'Pre-Sales Leader One',
    roles: ['Pre_Sales_Leader'],
    team_id: '00000000-0000-0000-0000-000000000002',
    is_active: true,
  },
  {
    id: '10000000-0000-0000-0000-000000000004',
    google_sub: 'test_google_sub_compliance_001',
    email: 'compliance.officer@test.example.com',
    display_name: 'Compliance Officer One',
    roles: ['Compliance_Officer'],
    team_id: null,
    is_active: true,
  },
  {
    id: '10000000-0000-0000-0000-000000000005',
    google_sub: 'test_google_sub_admin_001',
    email: 'admin@test.example.com',
    display_name: 'Admin User One',
    roles: ['Admin'],
    team_id: null,
    is_active: true,
  },
];
