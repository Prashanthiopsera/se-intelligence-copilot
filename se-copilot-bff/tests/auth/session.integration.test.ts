/**
 * Session integration tests — verifies that the JWT produced by SessionService
 * contains the resolved roles claim (WO-003 change).
 */

import jwt from 'jsonwebtoken';
import { SessionService } from '../../src/auth/session.service';
import { RoleMappingService } from '../../src/auth/role-mapping.service';
import { GoogleDirectoryClient } from '../../src/auth/google-directory.client';
import { RedisClientInterface } from '../../src/auth/redis-client.interface';
import { AppRole, JwtPayload } from '../../src/types/roles.types';
import { STANDARD_ROLE_MAPPING_CONFIG, FAKE_SERVICE_ACCOUNT_CREDENTIALS, TEST_USER } from '../fixtures/role-mapping-fixtures';

jest.mock('googleapis', () => ({
  google: {
    auth: { JWT: jest.fn().mockImplementation((o: unknown) => o) },
    admin: jest.fn(() => ({ groups: { list: jest.fn() } })),
  },
}));

const JWT_SECRET = 'test-session-secret-xyzABC123';

function makeMockRedis(): jest.Mocked<RedisClientInterface> {
  return {
    get: jest.fn().mockResolvedValue(null),
    setex: jest.fn().mockResolvedValue('OK'),
    del: jest.fn().mockResolvedValue(1),
  } as unknown as jest.Mocked<RedisClientInterface>;
}

function setupSessionService(getUserGroupsImpl: () => Promise<string[]>): SessionService {
  const redisClient = makeMockRedis();
  const directoryClient = new GoogleDirectoryClient(
    FAKE_SERVICE_ACCOUNT_CREDENTIALS,
    { retrySleepMs: 0 },
  );
  directoryClient.getUserGroups = jest.fn().mockImplementation(getUserGroupsImpl);

  const roleMappingService = new RoleMappingService(
    STANDARD_ROLE_MAPPING_CONFIG,
    directoryClient,
    redisClient,
    300,
  );

  return new SessionService(JWT_SECRET, 900, roleMappingService);
}

// ---------------------------------------------------------------------------

describe('SessionService — roles in JWT (WO-003)', () => {
  it('JWT access token contains a roles claim after createSession', async () => {
    const sessionService = setupSessionService(() => Promise.resolve(['se-team@company.com']));
    const { accessToken } = await sessionService.createSession(TEST_USER);
    const payload = jwt.decode(accessToken) as JwtPayload;
    expect(payload).toHaveProperty('roles');
    expect(Array.isArray(payload.roles)).toBe(true);
  });

  it('JWT contains the resolved SE role for an SE team member', async () => {
    const sessionService = setupSessionService(() => Promise.resolve(['se-team@company.com']));
    const { accessToken } = await sessionService.createSession(TEST_USER);
    const payload = jwt.decode(accessToken) as JwtPayload;
    expect(payload.roles).toContain(AppRole.SE);
  });

  it('JWT contains SE_Manager and SE roles for a manager', async () => {
    const sessionService = setupSessionService(() => Promise.resolve(['se-managers@company.com']));
    const { accessToken } = await sessionService.createSession(TEST_USER);
    const payload = jwt.decode(accessToken) as JwtPayload;
    expect(payload.roles).toContain(AppRole.SE_Manager);
    expect(payload.roles).toContain(AppRole.SE);
  });

  it('JWT contains empty roles array for a user with no mapped groups', async () => {
    const sessionService = setupSessionService(() => Promise.resolve([]));
    const { accessToken } = await sessionService.createSession(TEST_USER);
    const payload = jwt.decode(accessToken) as JwtPayload;
    expect(payload.roles).toEqual([]);
  });

  it('verifySession returns the same roles as the original JWT payload', async () => {
    const sessionService = setupSessionService(() => Promise.resolve(['se-team@company.com']));
    const { accessToken } = await sessionService.createSession(TEST_USER);
    const verified = sessionService.verifySession(accessToken);
    expect(verified.roles).toContain(AppRole.SE);
  });

  it('refreshSession preserves roles from the refresh token', async () => {
    const sessionService = setupSessionService(() => Promise.resolve(['se-team@company.com']));
    const { refreshToken } = await sessionService.createSession(TEST_USER);
    const { accessToken: newAccessToken } = await sessionService.refreshSession(refreshToken);
    const payload = jwt.decode(newAccessToken) as JwtPayload;
    expect(payload.roles).toContain(AppRole.SE);
  });

  it('destroySession invalidates the role cache', async () => {
    const redisClient = makeMockRedis();
    const directoryClient = new GoogleDirectoryClient(
      FAKE_SERVICE_ACCOUNT_CREDENTIALS,
      { retrySleepMs: 0 },
    );
    directoryClient.getUserGroups = jest.fn().mockResolvedValue([]);

    const roleMappingService = new RoleMappingService(
      STANDARD_ROLE_MAPPING_CONFIG,
      directoryClient,
      redisClient,
      300,
    );
    const sessionService = new SessionService(JWT_SECRET, 900, roleMappingService);

    await sessionService.destroySession(TEST_USER.sub);
    expect(redisClient.del).toHaveBeenCalledWith(`role_cache:${TEST_USER.sub}`);
  });
});
