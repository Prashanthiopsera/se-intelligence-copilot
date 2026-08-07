/**
 * Shared test fixtures for role-mapping unit and integration tests.
 *
 * Includes:
 *   - Sample Google Directory API group-list responses
 *   - Various RoleMappingConfig configurations
 *   - Pre-serialised cached role records
 *   - Canonical test user data
 */

import { AppRole, RoleMappingConfig, GoogleServiceAccountCredentials } from '../../src/types/roles.types';

// ---------------------------------------------------------------------------
// Test user data
// ---------------------------------------------------------------------------

export const TEST_USER = {
  sub: 'google-sub-12345',
  email: 'jdoe@company.com',
  name: 'Jane Doe',
};

export const TEST_USER_2 = {
  sub: 'google-sub-67890',
  email: 'asmith@company.com',
  name: 'Alice Smith',
};

// ---------------------------------------------------------------------------
// Google Directory API response shapes
// ---------------------------------------------------------------------------

/** A user with a single group membership */
export const DIRECTORY_RESPONSE_SINGLE_GROUP = {
  data: {
    kind: 'admin#directory#groups',
    groups: [
      { kind: 'admin#directory#group', email: 'se-team@company.com', name: 'SE Team', id: 'group-001' },
    ],
  },
};

/** A user with multiple group memberships */
export const DIRECTORY_RESPONSE_MULTIPLE_GROUPS = {
  data: {
    kind: 'admin#directory#groups',
    groups: [
      { kind: 'admin#directory#group', email: 'se-team@company.com', name: 'SE Team', id: 'group-001' },
      { kind: 'admin#directory#group', email: 'se-managers@company.com', name: 'SE Managers', id: 'group-002' },
    ],
  },
};

/** A user with no group memberships */
export const DIRECTORY_RESPONSE_EMPTY = {
  data: {
    kind: 'admin#directory#groups',
    groups: [],
  },
};

/** First page of a paginated response */
export const DIRECTORY_RESPONSE_PAGE_1 = {
  data: {
    kind: 'admin#directory#groups',
    groups: [
      { kind: 'admin#directory#group', email: 'se-team@company.com', name: 'SE Team', id: 'group-001' },
    ],
    nextPageToken: 'next-page-token-abc123',
  },
};

/** Second (final) page of a paginated response */
export const DIRECTORY_RESPONSE_PAGE_2 = {
  data: {
    kind: 'admin#directory#groups',
    groups: [
      { kind: 'admin#directory#group', email: 'se-managers@company.com', name: 'SE Managers', id: 'group-002' },
    ],
    // No nextPageToken — end of results
  },
};

/** Response where one group has a null email (should be filtered out) */
export const DIRECTORY_RESPONSE_WITH_NULL_EMAIL = {
  data: {
    kind: 'admin#directory#groups',
    groups: [
      { kind: 'admin#directory#group', email: 'se-team@company.com', name: 'SE Team', id: 'group-001' },
      { kind: 'admin#directory#group', email: null, name: 'Ghost Group', id: 'group-999' },
    ],
  },
};

/** Response missing the groups array entirely */
export const DIRECTORY_RESPONSE_NO_GROUPS_KEY = {
  data: {
    kind: 'admin#directory#groups',
  },
};

// ---------------------------------------------------------------------------
// Error response shapes (simulate GaxiosError structure)
// ---------------------------------------------------------------------------

export function makeGaxiosError(status: number, message: string): Error & { response: { status: number } } {
  const err = new Error(message) as Error & { response: { status: number } };
  err.response = { status };
  return err;
}

export const ERROR_403 = makeGaxiosError(403, 'Insufficient Permission');
export const ERROR_429 = makeGaxiosError(429, 'Too Many Requests');
export const ERROR_500 = makeGaxiosError(500, 'Internal Server Error');
export const ERROR_502 = makeGaxiosError(502, 'Bad Gateway');
export const ERROR_503 = makeGaxiosError(503, 'Service Unavailable');

// ---------------------------------------------------------------------------
// Role mapping configurations
// ---------------------------------------------------------------------------

/** Standard mapping used across most tests */
export const STANDARD_ROLE_MAPPING_CONFIG: RoleMappingConfig = {
  'se-team@company.com': [AppRole.SE],
  'se-managers@company.com': [AppRole.SE_Manager, AppRole.SE],
  'pre-sales-leaders@company.com': [AppRole.Pre_Sales_Leader],
  'compliance@company.com': [AppRole.Compliance_Officer],
  'admins@company.com': [AppRole.Admin],
};

/** Config with overlapping roles — SE_Manager group also grants SE */
export const OVERLAPPING_ROLE_CONFIG: RoleMappingConfig = {
  'se-team@company.com': [AppRole.SE],
  'se-managers@company.com': [AppRole.SE_Manager, AppRole.SE],
};

/** An empty mapping — no groups are mapped */
export const EMPTY_ROLE_MAPPING_CONFIG: RoleMappingConfig = {};

/** Mapping where only unknown groups exist in user's membership */
export const UNKNOWN_GROUPS_MAPPING_CONFIG: RoleMappingConfig = {
  'other-team@company.com': [AppRole.SE],
};

// ---------------------------------------------------------------------------
// Pre-serialised cached role records (as stored in Redis)
// ---------------------------------------------------------------------------

export const CACHED_ROLES = {
  SE: JSON.stringify([AppRole.SE]),
  SE_MANAGER_AND_SE: JSON.stringify([AppRole.SE_Manager, AppRole.SE]),
  PRE_SALES_LEADER: JSON.stringify([AppRole.Pre_Sales_Leader]),
  ADMIN: JSON.stringify([AppRole.Admin]),
  EMPTY: JSON.stringify([]),
};

// ---------------------------------------------------------------------------
// Fake service account credentials (never use in production)
// ---------------------------------------------------------------------------

export const FAKE_SERVICE_ACCOUNT_CREDENTIALS: GoogleServiceAccountCredentials = {
  clientEmail: 'bff-svc@se-copilot.iam.gserviceaccount.com',
  privateKey: '-----BEGIN RSA PRIVATE KEY-----\nMOCK_KEY_FOR_TESTS_ONLY\n-----END RSA PRIVATE KEY-----',
  delegatedAdminEmail: 'admin@company.com',
};

// ---------------------------------------------------------------------------
// Google Directory API HTTP response payloads (for nock / integration tests)
// ---------------------------------------------------------------------------

export const HTTP_GROUPS_RESPONSE_SINGLE = {
  kind: 'admin#directory#groups',
  groups: [
    { kind: 'admin#directory#group', email: 'se-team@company.com', name: 'SE Team', id: 'group-001' },
  ],
};

export const HTTP_GROUPS_RESPONSE_PAGINATED_P1 = {
  kind: 'admin#directory#groups',
  groups: [
    { kind: 'admin#directory#group', email: 'se-team@company.com', name: 'SE Team', id: 'group-001' },
  ],
  nextPageToken: 'page2token',
};

export const HTTP_GROUPS_RESPONSE_PAGINATED_P2 = {
  kind: 'admin#directory#groups',
  groups: [
    { kind: 'admin#directory#group', email: 'se-managers@company.com', name: 'SE Managers', id: 'group-002' },
  ],
};

export const HTTP_GROUPS_RESPONSE_EMPTY = {
  kind: 'admin#directory#groups',
  groups: [],
};

export const HTTP_TOKEN_RESPONSE = {
  access_token: 'test-access-token-abc123',
  token_type: 'Bearer',
  expires_in: 3600,
  scope: 'https://www.googleapis.com/auth/admin.directory.group.readonly',
};
