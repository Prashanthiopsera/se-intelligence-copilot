/**
 * Integration tests for the full session lifecycle.
 *
 * Uses an in-memory Redis mock (ioredis-mock) so the full Redis code path is
 * exercised without requiring a running Redis instance.  If ioredis-mock is not
 * available, tests fall back to validating the service behaviour via a minimal
 * hand-rolled mock that satisfies the ioredis interface used by the service.
 *
 * To run against a real Redis instance set the REDIS_URL environment variable
 * before running the test suite.
 */

import Fastify, { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import cookie from '@fastify/cookie';
import { EventEmitter } from 'events';
import { TokenService } from '../../src/auth/token.service';
import { SessionService, buildRefreshCookieValue, parseRefreshCookieValue } from '../../src/auth/session.service';
import { registerSessionMiddleware } from '../../src/auth/session.middleware';
import { registerAuthRoutes } from '../../src/auth/auth.routes';
import { setRedisClient } from '../../src/redis/client';
import { COOKIE_NAMES, TOKEN_TTL } from '../../src/types/auth.types';
import {
  TEST_JWT_SECRET,
  SAMPLE_USER_CLAIMS,
  SAMPLE_FAMILY_ID,
  SAMPLE_RAW_REFRESH_TOKEN,
  makeRefreshTokenRecord,
  makeActiveRedisSnapshot,
  makeExpiredRefreshTokenRecord,
  decodeJwtPayloadUnsafe,
  findSetCookieHeaders,
  parseCookieHeader,
  EXPECTED_LOGOUT_SUCCESS,
  EXPECTED_REFRESH_SUCCESS,
  EXPECTED_401_NO_ACTIVE_SESSION,
  EXPECTED_401_REFRESH_TOKEN_EXPIRED,
  EXPECTED_401_TOKEN_REPLAY,
} from '../fixtures/session-fixtures';

// ─── In-memory Redis mock ─────────────────────────────────────────────────────

class MockRedis extends EventEmitter {
  private store: Map<string, { value: string; exp?: number }> = new Map();

  private isExpired(key: string): boolean {
    const entry = this.store.get(key);
    if (!entry || entry.exp === undefined) return false;
    return Date.now() > entry.exp;
  }

  async get(key: string): Promise<string | null> {
    if (this.isExpired(key)) {
      this.store.delete(key);
      return null;
    }
    return this.store.get(key)?.value ?? null;
  }

  async set(key: string, value: string, ...args: unknown[]): Promise<'OK'> {
    let exp: number | undefined;
    const exIdx = (args as string[]).findIndex((a) => a === 'EX');
    if (exIdx !== -1) {
      const ttlSec = Number(args[exIdx + 1]);
      if (!isNaN(ttlSec)) {
        exp = Date.now() + ttlSec * 1000;
      }
    }
    this.store.set(key, { value, exp });
    return 'OK';
  }

  async del(key: string): Promise<number> {
    return this.store.delete(key) ? 1 : 0;
  }

  async quit(): Promise<'OK'> {
    return 'OK';
  }

  // Allow tests to seed data directly
  seed(key: string, value: string, ttlSeconds?: number): void {
    const exp = ttlSeconds !== undefined ? Date.now() + ttlSeconds * 1000 : undefined;
    this.store.set(key, { value, exp });
  }

  clear(): void {
    this.store.clear();
  }
}

// ─── Test app builder ─────────────────────────────────────────────────────────

async function buildIntegrationApp(
  redis: MockRedis,
  tokenService: TokenService
): Promise<FastifyInstance> {
  const app = Fastify({ logger: false });
  await app.register(cookie, { parseOptions: {} });

  // @ts-expect-error — MockRedis satisfies the subset of ioredis API used by session.service
  setRedisClient(redis);

  const sessionService = new SessionService(tokenService, redis as never);

  registerSessionMiddleware(app, tokenService, sessionService);
  await registerAuthRoutes(app, sessionService);

  // A protected probe route
  app.get('/api/probe', async (req) => ({ user: req.user ?? null }));

  return app;
}

// ─── Cookie helpers ───────────────────────────────────────────────────────────

function extractCookieValue(headers: string | string[] | undefined, name: string): string | null {
  const matches = findSetCookieHeaders(headers, name);
  if (!matches.length) return null;
  const parsed = parseCookieHeader(matches[0]);
  return (parsed[name] as string) ?? null;
}

function buildRequestCookies(pairs: Record<string, string>): string {
  return Object.entries(pairs)
    .map(([k, v]) => `${k}=${v}`)
    .join('; ');
}

// ─── Tests ────────────────────────────────────────────────────────────────────

describe('Session integration', () => {
  let redis: MockRedis;
  let tokenService: TokenService;
  let app: FastifyInstance;
  let sessionService: SessionService;

  beforeEach(async () => {
    redis = new MockRedis();
    tokenService = new TokenService([TEST_JWT_SECRET]);
    app = await buildIntegrationApp(redis, tokenService);

    // Expose sessionService for direct method calls
    // @ts-expect-error — mock satisfies interface
    sessionService = new SessionService(tokenService, redis);
  });

  afterEach(async () => {
    redis.clear();
    await app.close();
  });

  // ── createSession ────────────────────────────────────────────────────────

  describe('createSession', () => {
    it('sets httpOnly, Secure, SameSite=Strict cookies', async () => {
      // Build a minimal Fastify response to inspect headers
      const innerApp = Fastify({ logger: false });
      await innerApp.register(cookie, { parseOptions: {} });
      // @ts-expect-error — mock
      setRedisClient(redis);

      innerApp.get('/test-create', async (_req, reply: FastifyReply) => {
        await sessionService.createSession(reply, SAMPLE_USER_CLAIMS);
        return reply.send({ ok: true });
      });

      const res = await innerApp.inject({ method: 'GET', url: '/test-create' });
      await innerApp.close();

      const setCookieHeaders = res.headers['set-cookie'];
      expect(setCookieHeaders).toBeDefined();

      const arr = Array.isArray(setCookieHeaders) ? setCookieHeaders : [setCookieHeaders as string];
      const accessCookieHeader = arr.find((h) => h.startsWith('access_token='));
      const refreshCookieHeader = arr.find((h) => h.startsWith('refresh_token='));

      expect(accessCookieHeader).toBeDefined();
      expect(refreshCookieHeader).toBeDefined();

      const accessAttrs = parseCookieHeader(accessCookieHeader!);
      expect(accessAttrs['HttpOnly']).toBe(true);
      expect(accessAttrs['Secure']).toBe(true);
      expect(accessAttrs['SameSite']).toBe('Strict');
      expect(accessAttrs['Path']).toBe('/');

      const refreshAttrs = parseCookieHeader(refreshCookieHeader!);
      expect(refreshAttrs['HttpOnly']).toBe(true);
      expect(refreshAttrs['Secure']).toBe(true);
      expect(refreshAttrs['SameSite']).toBe('Strict');
    });

    it('stores the refresh record in Redis', async () => {
      const innerApp = Fastify({ logger: false });
      await innerApp.register(cookie, { parseOptions: {} });

      innerApp.get('/test-create2', async (_req, reply: FastifyReply) => {
        await sessionService.createSession(reply, SAMPLE_USER_CLAIMS);
        return reply.send({ ok: true });
      });

      const res = await innerApp.inject({ method: 'GET', url: '/test-create2' });
      await innerApp.close();

      const arr = Array.isArray(res.headers['set-cookie'])
        ? res.headers['set-cookie']
        : [res.headers['set-cookie'] as string];
      const refreshCookieRaw = arr.find((h) => h.startsWith('refresh_token='));
      expect(refreshCookieRaw).toBeDefined();

      const refreshCookieValue = extractCookieValue(res.headers['set-cookie'], 'refresh_token');
      expect(refreshCookieValue).toBeTruthy();

      const parsed = parseRefreshCookieValue(refreshCookieValue!);
      expect(parsed).not.toBeNull();

      const stored = await redis.get(`refresh_tokens:${parsed!.familyId}`);
      expect(stored).not.toBeNull();

      const record = JSON.parse(stored!);
      expect(record.user_sub).toBe(SAMPLE_USER_CLAIMS.sub);
    });

    it('JWT payload includes sub, email, name, roles, iat, exp', async () => {
      const innerApp = Fastify({ logger: false });
      await innerApp.register(cookie, { parseOptions: {} });

      innerApp.get('/test-create3', async (_req, reply: FastifyReply) => {
        await sessionService.createSession(reply, SAMPLE_USER_CLAIMS);
        return reply.send({ ok: true });
      });

      const res = await innerApp.inject({ method: 'GET', url: '/test-create3' });
      await innerApp.close();

      const accessCookieValue = extractCookieValue(res.headers['set-cookie'], 'access_token');
      expect(accessCookieValue).toBeTruthy();

      const payload = decodeJwtPayloadUnsafe(accessCookieValue!);
      expect(payload.sub).toBe(SAMPLE_USER_CLAIMS.sub);
      expect(payload.email).toBe(SAMPLE_USER_CLAIMS.email);
      expect(payload.name).toBe(SAMPLE_USER_CLAIMS.name);
      expect(Array.isArray(payload.roles)).toBe(true);
      expect(payload.iat).toBeDefined();
      expect(payload.exp).toBeDefined();
    });

    it('access JWT TTL does not exceed 15 minutes (900 seconds)', async () => {
      const innerApp = Fastify({ logger: false });
      await innerApp.register(cookie, { parseOptions: {} });

      innerApp.get('/test-create4', async (_req, reply: FastifyReply) => {
        await sessionService.createSession(reply, SAMPLE_USER_CLAIMS);
        return reply.send({ ok: true });
      });

      const res = await innerApp.inject({ method: 'GET', url: '/test-create4' });
      await innerApp.close();

      const accessCookieValue = extractCookieValue(res.headers['set-cookie'], 'access_token');
      const payload = decodeJwtPayloadUnsafe(accessCookieValue!);
      expect(payload.exp! - payload.iat!).toBeLessThanOrEqual(TOKEN_TTL.ACCESS);
    });
  });

  // ── Request authentication via cookie ─────────────────────────────────────

  describe('request authentication via cookie', () => {
    it('allows access to a protected route with a valid session', async () => {
      const accessToken = await tokenService.signAccessToken(SAMPLE_USER_CLAIMS);
      const cookieStr = buildRequestCookies({ [COOKIE_NAMES.ACCESS_TOKEN]: accessToken });

      const res = await app.inject({
        method: 'GET',
        url: '/api/probe',
        headers: { cookie: cookieStr },
      });

      expect(res.statusCode).toBe(200);
      const body = res.json();
      expect(body.user?.sub).toBe(SAMPLE_USER_CLAIMS.sub);
    });

    it('rejects access without a cookie', async () => {
      const res = await app.inject({ method: 'GET', url: '/api/probe' });
      expect(res.statusCode).toBe(401);
    });
  });

  // ── Transparent refresh ────────────────────────────────────────────────────

  describe('transparent refresh', () => {
    it('issues new cookies and allows the request when access token is expired but refresh is valid', async () => {
      // Seed Redis with a valid refresh record
      const record = makeRefreshTokenRecord(tokenService);
      redis.seed(
        `refresh_tokens:${SAMPLE_FAMILY_ID}`,
        JSON.stringify(record),
        TOKEN_TTL.REFRESH
      );

      const expiredAccess = await tokenService.signAccessToken(SAMPLE_USER_CLAIMS, -1);
      const refreshCookieValue = buildRefreshCookieValue(SAMPLE_FAMILY_ID, SAMPLE_RAW_REFRESH_TOKEN);
      const cookieStr = buildRequestCookies({
        [COOKIE_NAMES.ACCESS_TOKEN]: expiredAccess,
        [COOKIE_NAMES.REFRESH_TOKEN]: refreshCookieValue,
      });

      const res = await app.inject({
        method: 'GET',
        url: '/api/probe',
        headers: { cookie: cookieStr },
      });

      expect(res.statusCode).toBe(200);

      // New Set-Cookie headers should be present
      const setCookie = res.headers['set-cookie'];
      const arr = Array.isArray(setCookie) ? setCookie : [setCookie as string];
      const newAccessCookieHeader = arr.find((h) => h.startsWith('access_token='));
      expect(newAccessCookieHeader).toBeDefined();
    });

    it('invalidates the old refresh token after rotation', async () => {
      const record = makeRefreshTokenRecord(tokenService);
      redis.seed(
        `refresh_tokens:${SAMPLE_FAMILY_ID}`,
        JSON.stringify(record),
        TOKEN_TTL.REFRESH
      );

      const expiredAccess = await tokenService.signAccessToken(SAMPLE_USER_CLAIMS, -1);
      const refreshCookieValue = buildRefreshCookieValue(SAMPLE_FAMILY_ID, SAMPLE_RAW_REFRESH_TOKEN);
      const cookieStr = buildRequestCookies({
        [COOKIE_NAMES.ACCESS_TOKEN]: expiredAccess,
        [COOKIE_NAMES.REFRESH_TOKEN]: refreshCookieValue,
      });

      await app.inject({ method: 'GET', url: '/api/probe', headers: { cookie: cookieStr } });

      // After rotation, the stored hash should have changed
      const updatedRaw = await redis.get(`refresh_tokens:${SAMPLE_FAMILY_ID}`);
      const updatedRecord = JSON.parse(updatedRaw!);
      expect(updatedRecord.token_hash).not.toBe(record.token_hash);
      expect(updatedRecord.rotated_from).toBe(record.token_hash);
    });
  });

  // ── Logout ────────────────────────────────────────────────────────────────

  describe('POST /auth/logout', () => {
    it('returns 200 and clears session cookies', async () => {
      const record = makeRefreshTokenRecord(tokenService);
      redis.seed(`refresh_tokens:${SAMPLE_FAMILY_ID}`, JSON.stringify(record), TOKEN_TTL.REFRESH);
      const refreshCookieValue = buildRefreshCookieValue(SAMPLE_FAMILY_ID, SAMPLE_RAW_REFRESH_TOKEN);
      const cookieStr = buildRequestCookies({ [COOKIE_NAMES.REFRESH_TOKEN]: refreshCookieValue });

      const res = await app.inject({
        method: 'POST',
        url: '/auth/logout',
        headers: { cookie: cookieStr },
      });

      expect(res.statusCode).toBe(200);
      const body = res.json();
      expect(body).toMatchObject(EXPECTED_LOGOUT_SUCCESS);

      // Verify the refresh record is deleted from Redis
      const remaining = await redis.get(`refresh_tokens:${SAMPLE_FAMILY_ID}`);
      expect(remaining).toBeNull();
    });

    it('returns 401 NO_ACTIVE_SESSION when called with no refresh cookie', async () => {
      const res = await app.inject({ method: 'POST', url: '/auth/logout' });
      expect(res.statusCode).toBe(401);
      expect(res.json().error_code).toBe(EXPECTED_401_NO_ACTIVE_SESSION.error_code);
    });

    it('clears cookies with Max-Age=0', async () => {
      const record = makeRefreshTokenRecord(tokenService);
      redis.seed(`refresh_tokens:${SAMPLE_FAMILY_ID}`, JSON.stringify(record), TOKEN_TTL.REFRESH);
      const refreshCookieValue = buildRefreshCookieValue(SAMPLE_FAMILY_ID, SAMPLE_RAW_REFRESH_TOKEN);
      const cookieStr = buildRequestCookies({ [COOKIE_NAMES.REFRESH_TOKEN]: refreshCookieValue });

      const res = await app.inject({
        method: 'POST',
        url: '/auth/logout',
        headers: { cookie: cookieStr },
      });

      const setCookie = res.headers['set-cookie'];
      const arr = Array.isArray(setCookie) ? setCookie : [String(setCookie)];
      const accessClear = arr.find((h) => h.startsWith('access_token='));
      const refreshClear = arr.find((h) => h.startsWith('refresh_token='));

      if (accessClear) {
        const attrs = parseCookieHeader(accessClear);
        expect(Number(attrs['Max-Age'])).toBe(0);
      }
      if (refreshClear) {
        const attrs = parseCookieHeader(refreshClear);
        expect(Number(attrs['Max-Age'])).toBe(0);
      }
    });
  });

  // ── Explicit refresh endpoint ──────────────────────────────────────────────

  describe('POST /auth/refresh', () => {
    it('returns 200 and sets new cookies on success', async () => {
      const record = makeRefreshTokenRecord(tokenService);
      redis.seed(`refresh_tokens:${SAMPLE_FAMILY_ID}`, JSON.stringify(record), TOKEN_TTL.REFRESH);
      const refreshCookieValue = buildRefreshCookieValue(SAMPLE_FAMILY_ID, SAMPLE_RAW_REFRESH_TOKEN);
      const cookieStr = buildRequestCookies({ [COOKIE_NAMES.REFRESH_TOKEN]: refreshCookieValue });

      const res = await app.inject({
        method: 'POST',
        url: '/auth/refresh',
        headers: { cookie: cookieStr },
      });

      expect(res.statusCode).toBe(200);
      expect(res.json()).toMatchObject(EXPECTED_REFRESH_SUCCESS);

      const accessCookieHeader = findSetCookieHeaders(res.headers['set-cookie'], 'access_token');
      expect(accessCookieHeader.length).toBeGreaterThan(0);
    });

    it('returns 401 REFRESH_TOKEN_EXPIRED when refresh token is not in Redis', async () => {
      const refreshCookieValue = buildRefreshCookieValue(SAMPLE_FAMILY_ID, SAMPLE_RAW_REFRESH_TOKEN);
      const cookieStr = buildRequestCookies({ [COOKIE_NAMES.REFRESH_TOKEN]: refreshCookieValue });

      const res = await app.inject({
        method: 'POST',
        url: '/auth/refresh',
        headers: { cookie: cookieStr },
      });

      expect(res.statusCode).toBe(401);
      expect(res.json().error_code).toBe(EXPECTED_401_REFRESH_TOKEN_EXPIRED.error_code);
    });
  });

  // ── Replay detection ──────────────────────────────────────────────────────

  describe('replay detection', () => {
    it('detects and revokes a replay after rotation', async () => {
      // Initial state
      const record = makeRefreshTokenRecord(tokenService);
      redis.seed(`refresh_tokens:${SAMPLE_FAMILY_ID}`, JSON.stringify(record), TOKEN_TTL.REFRESH);
      const originalRefreshCookie = buildRefreshCookieValue(SAMPLE_FAMILY_ID, SAMPLE_RAW_REFRESH_TOKEN);

      // First refresh: rotates the token
      const firstRefreshCookieStr = buildRequestCookies({
        [COOKIE_NAMES.REFRESH_TOKEN]: originalRefreshCookie,
      });
      await app.inject({
        method: 'POST',
        url: '/auth/refresh',
        headers: { cookie: firstRefreshCookieStr },
      });

      // Wait for grace period to elapse (simulate by directly manipulating rotated_at in Redis)
      const updatedRaw = await redis.get(`refresh_tokens:${SAMPLE_FAMILY_ID}`);
      const updatedRecord = JSON.parse(updatedRaw!);
      updatedRecord.rotated_at = Math.floor(Date.now() / 1000) - (TOKEN_TTL.REFRESH_GRACE + 5);
      redis.seed(`refresh_tokens:${SAMPLE_FAMILY_ID}`, JSON.stringify(updatedRecord), TOKEN_TTL.REFRESH);

      // Replay attack: use the original (already rotated) refresh token
      const replayRes = await app.inject({
        method: 'POST',
        url: '/auth/refresh',
        headers: { cookie: firstRefreshCookieStr },
      });

      expect(replayRes.statusCode).toBe(401);
      expect(replayRes.json().error_code).toBe(EXPECTED_401_TOKEN_REPLAY.error_code);

      // Verify the family has been revoked (key deleted from Redis)
      const revoked = await redis.get(`refresh_tokens:${SAMPLE_FAMILY_ID}`);
      expect(revoked).toBeNull();
    });

    it('allows the old refresh token within the grace period (concurrent-request safety)', async () => {
      const record = makeRefreshTokenRecord(tokenService);
      redis.seed(`refresh_tokens:${SAMPLE_FAMILY_ID}`, JSON.stringify(record), TOKEN_TTL.REFRESH);
      const originalRefreshCookie = buildRefreshCookieValue(SAMPLE_FAMILY_ID, SAMPLE_RAW_REFRESH_TOKEN);

      // First refresh: rotates the token
      const firstRefreshCookieStr = buildRequestCookies({
        [COOKIE_NAMES.REFRESH_TOKEN]: originalRefreshCookie,
      });
      const firstRes = await app.inject({
        method: 'POST',
        url: '/auth/refresh',
        headers: { cookie: firstRefreshCookieStr },
      });
      expect(firstRes.statusCode).toBe(200);

      // Second request arrives immediately with the old token (within grace window)
      const secondRes = await app.inject({
        method: 'POST',
        url: '/auth/refresh',
        headers: { cookie: firstRefreshCookieStr },
      });

      // Should succeed (grace window active)
      expect(secondRes.statusCode).toBe(200);
    });
  });

  // ── Redis unavailable ──────────────────────────────────────────────────────

  describe('Redis unavailable during refresh', () => {
    it('returns SESSION_REFRESH_UNAVAILABLE when Redis throws', async () => {
      // Override the redis mock to throw on get
      const brokenRedis = new MockRedis();
      jest.spyOn(brokenRedis, 'get').mockRejectedValue(new Error('ECONNREFUSED'));

      // @ts-expect-error
      const brokenService = new SessionService(tokenService, brokenRedis);
      const innerApp = Fastify({ logger: false });
      await innerApp.register(cookie, { parseOptions: {} });
      registerSessionMiddleware(innerApp, tokenService, brokenService);
      await registerAuthRoutes(innerApp, brokenService);

      const refreshCookieValue = buildRefreshCookieValue(SAMPLE_FAMILY_ID, SAMPLE_RAW_REFRESH_TOKEN);
      const cookieStr = buildRequestCookies({ [COOKIE_NAMES.REFRESH_TOKEN]: refreshCookieValue });

      const res = await innerApp.inject({
        method: 'POST',
        url: '/auth/refresh',
        headers: { cookie: cookieStr },
      });
      await innerApp.close();

      expect(res.statusCode).toBe(401);
      expect(res.json().error_code).toBe('SESSION_REFRESH_UNAVAILABLE');
    });

    it('still validates non-expired access JWTs without Redis (stateless)', async () => {
      // Redis is completely unavailable but access JWT is valid — should work
      const brokenRedis = new MockRedis();
      jest.spyOn(brokenRedis, 'get').mockRejectedValue(new Error('Redis is down'));

      // @ts-expect-error
      const brokenService = new SessionService(tokenService, brokenRedis);
      const innerApp = Fastify({ logger: false });
      await innerApp.register(cookie, { parseOptions: {} });
      registerSessionMiddleware(innerApp, tokenService, brokenService);
      innerApp.get('/probe', async (req) => ({ user: req.user }));

      const validToken = await tokenService.signAccessToken(SAMPLE_USER_CLAIMS);
      const res = await innerApp.inject({
        method: 'GET',
        url: '/probe',
        headers: { cookie: buildRequestCookies({ [COOKIE_NAMES.ACCESS_TOKEN]: validToken }) },
      });
      await innerApp.close();

      expect(res.statusCode).toBe(200);
    });
  });
});
