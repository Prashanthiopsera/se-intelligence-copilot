/**
 * Integration tests for the role-mapping flow
 *
 * These tests exercise the full RoleMappingService → GoogleDirectoryClient stack
 * against an HTTP interceptor (nock) that simulates the Google Directory API.
 *
 * A pre-authenticated OAuth2Client is injected so no real token exchange occurs.
 * A mocked RedisClientInterface is used — no Redis process required.
 */

import nock from 'nock';
import { OAuth2Client } from 'google-auth-library';
import { GoogleDirectoryClient } from '../../src/auth/google-directory.client';
import { RoleMappingService } from '../../src/auth/role-mapping.service';
import { RedisClientInterface } from '../../src/auth/redis-client.interface';
import { AppRole } from '../../src/types/roles.types';
import {
  STANDARD_ROLE_MAPPING_CONFIG,
  HTTP_GROUPS_RESPONSE_SINGLE,
  HTTP_GROUPS_RESPONSE_PAGINATED_P1,
  HTTP_GROUPS_RESPONSE_PAGINATED_P2,
  HTTP_GROUPS_RESPONSE_EMPTY,
  FAKE_SERVICE_ACCOUNT_CREDENTIALS,
} from '../fixtures/role-mapping-fixtures';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** OAuth2Client with a pre-set token and future expiry — avoids real token exchange */
function makePreAuthedClient(): OAuth2Client {
  const auth = new OAuth2Client();
  auth.setCredentials({
    access_token: 'integration-test-token',
    token_type: 'Bearer',
    // Set expiry_date 1 hour in the future so the token is never considered expired
    expiry_date: Date.now() + 3_600_000,
  });
  return auth;
}

function makeRedisMock(overrides: Partial<RedisClientInterface> = {}): jest.Mocked<RedisClientInterface> {
  return {
    get: jest.fn().mockResolvedValue(null),
    setex: jest.fn().mockResolvedValue('OK'),
    del: jest.fn().mockResolvedValue(1),
    ...overrides,
  } as unknown as jest.Mocked<RedisClientInterface>;
}

const ADMIN_API_BASE = 'https://admin.googleapis.com';
const GROUPS_PATH = '/admin/directory/v1/groups';

// Query predicate helpers — use functions so extra params from googleapis don't break matching
const queryForUser = (email: string) =>
  (q: Record<string, string>) => q['userKey'] === email;

const queryForUserPage2 = (email: string, token: string) =>
  (q: Record<string, string>) => q['userKey'] === email && q['pageToken'] === token;

// ---------------------------------------------------------------------------
// Suite setup
// ---------------------------------------------------------------------------

describe('Role Mapping — Integration (mock HTTP server via nock)', () => {
  let directoryClient: GoogleDirectoryClient;
  let redisClient: jest.Mocked<RedisClientInterface>;
  let service: RoleMappingService;

  beforeAll(() => {
    nock.disableNetConnect();
  });

  afterAll(() => {
    nock.enableNetConnect();
    nock.cleanAll();
  });

  beforeEach(() => {
    nock.cleanAll();
    jest.clearAllMocks();

    redisClient = makeRedisMock();

    // Create the client with a pre-authed OAuth2 client so no token exchange occurs
    directoryClient = new GoogleDirectoryClient(
      FAKE_SERVICE_ACCOUNT_CREDENTIALS,
      { auth: makePreAuthedClient(), retrySleepMs: 0 },
    );

    service = new RoleMappingService(
      STANDARD_ROLE_MAPPING_CONFIG,
      directoryClient,
      redisClient,
      300,
    );
  });

  // -------------------------------------------------------------------------

  it('fetches groups from mock API and resolves to correct SE role', async () => {
    nock(ADMIN_API_BASE)
      .get(GROUPS_PATH)
      .query(queryForUser('user@company.com'))
      .reply(200, HTTP_GROUPS_RESPONSE_SINGLE);

    const roles = await service.resolveRoles('sub-001', 'user@company.com');
    expect(roles).toEqual([AppRole.SE]);
  });

  it('resolves SE_Manager + SE roles for a manager group membership', async () => {
    nock(ADMIN_API_BASE)
      .get(GROUPS_PATH)
      .query(queryForUser('manager@company.com'))
      .reply(200, {
        kind: 'admin#directory#groups',
        groups: [{ email: 'se-managers@company.com', name: 'SE Managers', id: 'g2' }],
      });

    const roles = await service.resolveRoles('sub-002', 'manager@company.com');
    expect(roles).toContain(AppRole.SE_Manager);
    expect(roles).toContain(AppRole.SE);
  });

  it('returns empty roles when user belongs to no groups', async () => {
    nock(ADMIN_API_BASE)
      .get(GROUPS_PATH)
      .query(queryForUser('nobody@company.com'))
      .reply(200, HTTP_GROUPS_RESPONSE_EMPTY);

    const roles = await service.resolveRoles('sub-003', 'nobody@company.com');
    expect(roles).toEqual([]);
  });

  it('handles paginated API responses and returns all groups', async () => {
    nock(ADMIN_API_BASE)
      .get(GROUPS_PATH)
      .query(queryForUser('paged@company.com'))
      .reply(200, HTTP_GROUPS_RESPONSE_PAGINATED_P1)
      .get(GROUPS_PATH)
      .query(queryForUserPage2('paged@company.com', 'page2token'))
      .reply(200, HTTP_GROUPS_RESPONSE_PAGINATED_P2);

    const roles = await service.resolveRoles('sub-004', 'paged@company.com');
    // se-team → SE, se-managers → SE_Manager + SE (deduped)
    expect(roles).toContain(AppRole.SE);
    expect(roles).toContain(AppRole.SE_Manager);
  });

  it('caches resolved roles in Redis after a successful API call', async () => {
    nock(ADMIN_API_BASE)
      .get(GROUPS_PATH)
      .query(queryForUser('user@company.com'))
      .reply(200, HTTP_GROUPS_RESPONSE_SINGLE);

    await service.resolveRoles('sub-cache-001', 'user@company.com');

    expect(redisClient.setex).toHaveBeenCalledWith(
      'role_cache:sub-cache-001',
      300,
      JSON.stringify([AppRole.SE]),
    );
  });

  it('returns cached roles on second call without hitting the API again', async () => {
    // First call — API is hit
    nock(ADMIN_API_BASE)
      .get(GROUPS_PATH)
      .query(queryForUser('user@company.com'))
      .times(1)
      .reply(200, HTTP_GROUPS_RESPONSE_SINGLE);

    await service.resolveRoles('sub-double-001', 'user@company.com');

    // Simulate cache hit on second call
    redisClient.get.mockResolvedValueOnce(JSON.stringify([AppRole.SE]));

    // Second call should use cache — no additional nock request
    const roles = await service.resolveRoles('sub-double-001', 'user@company.com');
    expect(roles).toEqual([AppRole.SE]);
    // All nock interceptors consumed — no unexpected requests made
    expect(nock.pendingMocks()).toHaveLength(0);
  });

  it('invalidates Redis cache and next call re-fetches from API', async () => {
    // First call — cache hit
    redisClient.get
      .mockResolvedValueOnce(JSON.stringify([AppRole.SE])) // cache hit
      .mockResolvedValueOnce(null);                          // post-invalidation miss

    const cached = await service.resolveRoles('sub-inv-001', 'user@company.com');
    expect(cached).toEqual([AppRole.SE]);

    // Invalidate
    await service.invalidateRoleCache('sub-inv-001');
    expect(redisClient.del).toHaveBeenCalledWith('role_cache:sub-inv-001');

    // Set up API for the post-invalidation call
    nock(ADMIN_API_BASE)
      .get(GROUPS_PATH)
      .query(queryForUser('user@company.com'))
      .reply(200, HTTP_GROUPS_RESPONSE_SINGLE);

    // Third call goes to API (cache miss after invalidation)
    const fresh = await service.resolveRoles('sub-inv-001', 'user@company.com');
    expect(fresh).toEqual([AppRole.SE]);
  });
});
