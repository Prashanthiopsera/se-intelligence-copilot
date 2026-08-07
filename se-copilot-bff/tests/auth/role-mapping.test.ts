/**
 * Unit tests for RoleMappingService
 *
 * All dependencies (GoogleDirectoryClient, RedisClientInterface) are replaced
 * with Jest mocks so no real network or Redis calls are made.
 */

import { RoleMappingService } from '../../src/auth/role-mapping.service';
import { GoogleDirectoryClient } from '../../src/auth/google-directory.client';
import { RedisClientInterface } from '../../src/auth/redis-client.interface';
import { AppRole } from '../../src/types/roles.types';
import {
  STANDARD_ROLE_MAPPING_CONFIG,
  EMPTY_ROLE_MAPPING_CONFIG,
  OVERLAPPING_ROLE_CONFIG,
  CACHED_ROLES,
  TEST_USER,
  TEST_USER_2,
  FAKE_SERVICE_ACCOUNT_CREDENTIALS,
} from '../fixtures/role-mapping-fixtures';

// ---------------------------------------------------------------------------
// Mock the googleapis module so DirectoryClient tests don't make real calls
// ---------------------------------------------------------------------------

jest.mock('googleapis', () => ({
  google: {
    auth: { JWT: jest.fn().mockImplementation((o: unknown) => o) },
    admin: jest.fn(() => ({ groups: { list: jest.fn() } })),
  },
}));

// ---------------------------------------------------------------------------
// Factory helpers
// ---------------------------------------------------------------------------

function makeMockRedis(overrides: Partial<RedisClientInterface> = {}): jest.Mocked<RedisClientInterface> {
  return {
    get: jest.fn().mockResolvedValue(null),
    setex: jest.fn().mockResolvedValue('OK'),
    del: jest.fn().mockResolvedValue(1),
    ...overrides,
  } as unknown as jest.Mocked<RedisClientInterface>;
}

function makeMockDirectoryClient(overrides: Partial<GoogleDirectoryClient> = {}): jest.Mocked<GoogleDirectoryClient> {
  const client = new GoogleDirectoryClient(FAKE_SERVICE_ACCOUNT_CREDENTIALS, { retrySleepMs: 0 });
  client.getUserGroups = jest.fn().mockResolvedValue([]);
  return Object.assign(client, overrides) as jest.Mocked<GoogleDirectoryClient>;
}

function makeService(
  directoryClient: jest.Mocked<GoogleDirectoryClient>,
  redisClient: jest.Mocked<RedisClientInterface>,
  config = STANDARD_ROLE_MAPPING_CONFIG,
  ttl = 300,
): RoleMappingService {
  return new RoleMappingService(config, directoryClient, redisClient, ttl);
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('RoleMappingService', () => {
  let directoryClient: jest.Mocked<GoogleDirectoryClient>;
  let redisClient: jest.Mocked<RedisClientInterface>;
  let service: RoleMappingService;

  beforeEach(() => {
    jest.clearAllMocks();
    directoryClient = makeMockDirectoryClient();
    redisClient = makeMockRedis();
    service = makeService(directoryClient, redisClient);
  });

  // -------------------------------------------------------------------------
  // Cache hit
  // -------------------------------------------------------------------------

  describe('resolveRoles — cache hit', () => {
    it('returns cached roles without calling the Directory API', async () => {
      redisClient.get.mockResolvedValueOnce(CACHED_ROLES.SE);
      const roles = await service.resolveRoles(TEST_USER.sub, TEST_USER.email);
      expect(roles).toEqual([AppRole.SE]);
      expect(directoryClient.getUserGroups).not.toHaveBeenCalled();
    });

    it('returns cached SE_Manager and SE roles on hit', async () => {
      redisClient.get.mockResolvedValueOnce(CACHED_ROLES.SE_MANAGER_AND_SE);
      const roles = await service.resolveRoles(TEST_USER.sub, TEST_USER.email);
      expect(roles).toEqual([AppRole.SE_Manager, AppRole.SE]);
    });

    it('returns empty array from cache on hit (user with no roles)', async () => {
      redisClient.get.mockResolvedValueOnce(CACHED_ROLES.EMPTY);
      const roles = await service.resolveRoles(TEST_USER.sub, TEST_USER.email);
      expect(roles).toEqual([]);
      expect(directoryClient.getUserGroups).not.toHaveBeenCalled();
    });

    it('uses the correct cache key (role_cache:{userSub})', async () => {
      redisClient.get.mockResolvedValueOnce(CACHED_ROLES.SE);
      await service.resolveRoles(TEST_USER.sub, TEST_USER.email);
      expect(redisClient.get).toHaveBeenCalledWith(`role_cache:${TEST_USER.sub}`);
    });
  });

  // -------------------------------------------------------------------------
  // Cache miss — Directory API call
  // -------------------------------------------------------------------------

  describe('resolveRoles — cache miss triggers API call', () => {
    it('calls Directory API on cache miss', async () => {
      directoryClient.getUserGroups.mockResolvedValueOnce(['se-team@company.com']);
      await service.resolveRoles(TEST_USER.sub, TEST_USER.email);
      expect(directoryClient.getUserGroups).toHaveBeenCalledWith(TEST_USER.email);
    });

    it('returns a single role from a single matching group', async () => {
      directoryClient.getUserGroups.mockResolvedValueOnce(['se-team@company.com']);
      const roles = await service.resolveRoles(TEST_USER.sub, TEST_USER.email);
      expect(roles).toEqual([AppRole.SE]);
    });

    it('returns multiple roles for SE_Manager group (SE_Manager + SE)', async () => {
      directoryClient.getUserGroups.mockResolvedValueOnce(['se-managers@company.com']);
      const roles = await service.resolveRoles(TEST_USER.sub, TEST_USER.email);
      expect(roles).toContain(AppRole.SE_Manager);
      expect(roles).toContain(AppRole.SE);
    });

    it('deduplicates roles when user belongs to both SE team and SE managers groups', async () => {
      directoryClient.getUserGroups.mockResolvedValueOnce([
        'se-team@company.com',
        'se-managers@company.com',
      ]);
      const roles = await service.resolveRoles(TEST_USER.sub, TEST_USER.email);
      // SE appears in both mappings — should only appear once
      const seCount = roles.filter(r => r === AppRole.SE).length;
      expect(seCount).toBe(1);
    });

    it('returns empty array when user has no groups', async () => {
      directoryClient.getUserGroups.mockResolvedValueOnce([]);
      const roles = await service.resolveRoles(TEST_USER.sub, TEST_USER.email);
      expect(roles).toEqual([]);
    });

    it('silently ignores groups not present in the mapping config', async () => {
      directoryClient.getUserGroups.mockResolvedValueOnce(['unknown-group@company.com']);
      const roles = await service.resolveRoles(TEST_USER.sub, TEST_USER.email);
      expect(roles).toEqual([]);
    });

    it('caches resolved roles after successful API call', async () => {
      directoryClient.getUserGroups.mockResolvedValueOnce(['se-team@company.com']);
      await service.resolveRoles(TEST_USER.sub, TEST_USER.email);
      expect(redisClient.setex).toHaveBeenCalledWith(
        `role_cache:${TEST_USER.sub}`,
        300,
        JSON.stringify([AppRole.SE]),
      );
    });

    it('uses the configured TTL when caching', async () => {
      const customTtl = 600;
      const customService = makeService(directoryClient, redisClient, STANDARD_ROLE_MAPPING_CONFIG, customTtl);
      directoryClient.getUserGroups.mockResolvedValueOnce(['se-team@company.com']);
      await customService.resolveRoles(TEST_USER.sub, TEST_USER.email);
      expect(redisClient.setex).toHaveBeenCalledWith(
        expect.any(String),
        customTtl,
        expect.any(String),
      );
    });
  });

  // -------------------------------------------------------------------------
  // ID-token groups fast path
  // -------------------------------------------------------------------------

  describe('resolveRoles — idTokenGroups fast path', () => {
    it('skips Directory API call when idTokenGroups are provided', async () => {
      await service.resolveRoles(TEST_USER.sub, TEST_USER.email, ['se-team@company.com']);
      expect(directoryClient.getUserGroups).not.toHaveBeenCalled();
    });

    it('maps idTokenGroups to roles correctly', async () => {
      const roles = await service.resolveRoles(
        TEST_USER.sub,
        TEST_USER.email,
        ['se-managers@company.com'],
      );
      expect(roles).toContain(AppRole.SE_Manager);
      expect(roles).toContain(AppRole.SE);
    });

    it('returns empty array when idTokenGroups is an empty array', async () => {
      const roles = await service.resolveRoles(TEST_USER.sub, TEST_USER.email, []);
      expect(roles).toEqual([]);
    });
  });

  // -------------------------------------------------------------------------
  // Error handling — Redis
  // -------------------------------------------------------------------------

  describe('resolveRoles — Redis failures', () => {
    it('proceeds with API call when Redis read throws', async () => {
      redisClient.get.mockRejectedValueOnce(new Error('Redis connection refused'));
      directoryClient.getUserGroups.mockResolvedValueOnce(['se-team@company.com']);
      const roles = await service.resolveRoles(TEST_USER.sub, TEST_USER.email);
      expect(roles).toEqual([AppRole.SE]);
    });

    it('does not throw when Redis write fails — returns resolved roles', async () => {
      directoryClient.getUserGroups.mockResolvedValueOnce(['se-team@company.com']);
      redisClient.setex.mockRejectedValueOnce(new Error('Redis write timeout'));
      const roles = await service.resolveRoles(TEST_USER.sub, TEST_USER.email);
      expect(roles).toEqual([AppRole.SE]);
    });
  });

  // -------------------------------------------------------------------------
  // Error handling — Directory API
  // -------------------------------------------------------------------------

  describe('resolveRoles — Directory API failures', () => {
    it('returns empty array when Directory API throws', async () => {
      directoryClient.getUserGroups.mockRejectedValueOnce(new Error('API failure'));
      const roles = await service.resolveRoles(TEST_USER.sub, TEST_USER.email);
      expect(roles).toEqual([]);
    });

    it('does not re-throw Directory API errors', async () => {
      directoryClient.getUserGroups.mockRejectedValue(new Error('API failure'));
      await expect(service.resolveRoles(TEST_USER.sub, TEST_USER.email)).resolves.toBeDefined();
    });
  });

  // -------------------------------------------------------------------------
  // invalidateRoleCache
  // -------------------------------------------------------------------------

  describe('invalidateRoleCache', () => {
    it('deletes the correct Redis key on invalidation', async () => {
      await service.invalidateRoleCache(TEST_USER.sub);
      expect(redisClient.del).toHaveBeenCalledWith(`role_cache:${TEST_USER.sub}`);
    });

    it('does not throw when Redis del fails', async () => {
      redisClient.del.mockRejectedValueOnce(new Error('Redis unavailable'));
      await expect(service.invalidateRoleCache(TEST_USER.sub)).resolves.toBeUndefined();
    });

    it('invalidates correct key for a different user', async () => {
      await service.invalidateRoleCache(TEST_USER_2.sub);
      expect(redisClient.del).toHaveBeenCalledWith(`role_cache:${TEST_USER_2.sub}`);
    });
  });

  // -------------------------------------------------------------------------
  // Edge cases
  // -------------------------------------------------------------------------

  describe('edge cases', () => {
    it('handles empty mapping config — all users get no roles', async () => {
      const emptyService = makeService(directoryClient, redisClient, EMPTY_ROLE_MAPPING_CONFIG);
      directoryClient.getUserGroups.mockResolvedValueOnce(['se-team@company.com']);
      const roles = await emptyService.resolveRoles(TEST_USER.sub, TEST_USER.email);
      expect(roles).toEqual([]);
    });
  });
});
