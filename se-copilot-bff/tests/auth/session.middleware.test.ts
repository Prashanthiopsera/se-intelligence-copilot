/**
 * Unit tests for the session middleware (registerSessionMiddleware).
 *
 * Uses a lightweight Fastify instance with mocked TokenService and SessionService
 * to test all middleware behaviour in isolation, without Redis or network calls.
 */

import Fastify, { FastifyInstance } from 'fastify';
import cookie from '@fastify/cookie';
import { TokenService } from '../../src/auth/token.service';
import { SessionService } from '../../src/auth/session.service';
import { registerSessionMiddleware } from '../../src/auth/session.middleware';
import { COOKIE_NAMES, SessionPayload } from '../../src/types/auth.types';
import { HttpErrors } from '../../src/errors/http-errors';
import {
  TEST_JWT_SECRET,
  SAMPLE_USER_CLAIMS,
  makeValidAccessToken,
  makeExpiredAccessToken,
  makeWrongSignatureToken,
  makeMalformedToken,
  makeRefreshCookieString,
  EXPECTED_401_SESSION_REQUIRED,
  EXPECTED_401_INVALID_TOKEN,
  EXPECTED_401_SESSION_EXPIRED,
} from '../fixtures/session-fixtures';

// ─── Helpers ──────────────────────────────────────────────────────────────────

async function buildTestApp(
  tokenService: TokenService,
  sessionService: SessionService
): Promise<FastifyInstance> {
  const app = Fastify({ logger: false });
  await app.register(cookie, { parseOptions: {} });

  registerSessionMiddleware(app, tokenService, sessionService);

  // Protected probe route — if middleware allows the request through,
  // this returns 200 with the user claims attached to req.user.
  app.get('/protected', async (req) => {
    return { user: req.user ?? null };
  });

  return app;
}

function cookieHeader(name: string, value: string, extra?: string): string {
  return extra ? `${name}=${value}; ${extra}` : `${name}=${value}`;
}

// ─── Tests ────────────────────────────────────────────────────────────────────

describe('sessionMiddleware', () => {
  let tokenService: TokenService;
  let sessionService: SessionService;
  let app: FastifyInstance;

  beforeEach(async () => {
    tokenService = new TokenService([TEST_JWT_SECRET]);

    // Default sessionService: refreshSession just throws SESSION_REQUIRED
    sessionService = {
      createSession: jest.fn(),
      refreshSession: jest.fn().mockRejectedValue(HttpErrors.sessionRequired()),
      destroySession: jest.fn(),
    } as unknown as SessionService;

    app = await buildTestApp(tokenService, sessionService);
  });

  afterEach(async () => {
    await app.close();
  });

  // ── Public path bypass ─────────────────────────────────────────────────

  describe('public path bypass', () => {
    it.each([
      ['/auth/login'],
      ['/auth/callback'],
      ['/auth/logout'],
      ['/auth/refresh'],
      ['/health'],
      ['/ready'],
    ])('bypasses authentication for %s', async (path) => {
      // These routes are not registered, so 404 means middleware let it through
      const res = await app.inject({ method: 'GET', url: path });
      expect(res.statusCode).not.toBe(401);
    });

    it('does NOT bypass authentication for /api/data', async () => {
      const res = await app.inject({ method: 'GET', url: '/api/data' });
      expect(res.statusCode).toBe(401);
    });

    it('bypasses public paths with query strings', async () => {
      const res = await app.inject({ method: 'GET', url: '/health?verbose=true' });
      expect(res.statusCode).not.toBe(401);
    });
  });

  // ── Missing cookie ─────────────────────────────────────────────────────

  describe('missing access_token cookie', () => {
    it('returns 401 SESSION_REQUIRED when no cookie is present', async () => {
      const res = await app.inject({ method: 'GET', url: '/protected' });
      expect(res.statusCode).toBe(401);
      const body = res.json();
      expect(body.error_code).toBe(EXPECTED_401_SESSION_REQUIRED.error_code);
    });

    it('returns 401 SESSION_REQUIRED when only the refresh cookie is present', async () => {
      const res = await app.inject({
        method: 'GET',
        url: '/protected',
        headers: { cookie: cookieHeader(COOKIE_NAMES.REFRESH_TOKEN, makeRefreshCookieString()) },
      });
      expect(res.statusCode).toBe(401);
      const body = res.json();
      expect(body.error_code).toBe(EXPECTED_401_SESSION_REQUIRED.error_code);
    });
  });

  // ── Valid JWT ──────────────────────────────────────────────────────────

  describe('valid access JWT', () => {
    it('allows the request and populates req.user with the parsed claims', async () => {
      const jwt = await makeValidAccessToken(tokenService);
      const res = await app.inject({
        method: 'GET',
        url: '/protected',
        headers: { cookie: cookieHeader(COOKIE_NAMES.ACCESS_TOKEN, jwt) },
      });
      expect(res.statusCode).toBe(200);
      const body = res.json<{ user: SessionPayload }>();
      expect(body.user).toBeDefined();
      expect(body.user.sub).toBe(SAMPLE_USER_CLAIMS.sub);
      expect(body.user.email).toBe(SAMPLE_USER_CLAIMS.email);
    });

    it('populates roles array', async () => {
      const jwt = await makeValidAccessToken(tokenService);
      const res = await app.inject({
        method: 'GET',
        url: '/protected',
        headers: { cookie: cookieHeader(COOKIE_NAMES.ACCESS_TOKEN, jwt) },
      });
      const body = res.json<{ user: SessionPayload }>();
      expect(Array.isArray(body.user.roles)).toBe(true);
    });
  });

  // ── Invalid / malformed JWT ─────────────────────────────────────────────

  describe('invalid or malformed JWT', () => {
    it('returns 401 INVALID_TOKEN for a malformed token', async () => {
      const res = await app.inject({
        method: 'GET',
        url: '/protected',
        headers: { cookie: cookieHeader(COOKIE_NAMES.ACCESS_TOKEN, makeMalformedToken()) },
      });
      expect(res.statusCode).toBe(401);
      expect(res.json().error_code).toBe(EXPECTED_401_INVALID_TOKEN.error_code);
    });

    it('returns 401 INVALID_TOKEN for a wrong-signature token', async () => {
      const wrongToken = await makeWrongSignatureToken();
      const res = await app.inject({
        method: 'GET',
        url: '/protected',
        headers: { cookie: cookieHeader(COOKIE_NAMES.ACCESS_TOKEN, wrongToken) },
      });
      expect(res.statusCode).toBe(401);
      expect(res.json().error_code).toBe(EXPECTED_401_INVALID_TOKEN.error_code);
    });
  });

  // ── Expired JWT without refresh token ─────────────────────────────────

  describe('expired JWT without refresh token', () => {
    it('returns 401 SESSION_EXPIRED when access token is expired and no refresh token', async () => {
      const expired = await makeExpiredAccessToken(tokenService);
      const res = await app.inject({
        method: 'GET',
        url: '/protected',
        headers: { cookie: cookieHeader(COOKIE_NAMES.ACCESS_TOKEN, expired) },
      });
      expect(res.statusCode).toBe(401);
      expect(res.json().error_code).toBe(EXPECTED_401_SESSION_EXPIRED.error_code);
    });
  });

  // ── Transparent refresh ────────────────────────────────────────────────

  describe('transparent refresh', () => {
    it('calls refreshSession when access token is expired and refresh token is present', async () => {
      // Make refreshSession succeed (simulate rotation)
      const mockRefresh = jest.fn().mockImplementation(async (_req, reply) => {
        const newJwt = await tokenService.signAccessToken(SAMPLE_USER_CLAIMS);
        reply.setCookie(COOKIE_NAMES.ACCESS_TOKEN, newJwt, { httpOnly: true, path: '/' });
      });
      (sessionService.refreshSession as jest.Mock).mockImplementation(mockRefresh);

      const expired = await makeExpiredAccessToken(tokenService);
      const refreshCookie = makeRefreshCookieString();
      const cookieStr = `${COOKIE_NAMES.ACCESS_TOKEN}=${expired}; ${COOKIE_NAMES.REFRESH_TOKEN}=${refreshCookie}`;

      const res = await app.inject({
        method: 'GET',
        url: '/protected',
        headers: { cookie: cookieStr },
      });

      expect(mockRefresh).toHaveBeenCalledTimes(1);
      expect(res.statusCode).toBe(200);
    });

    it('returns the refresh error code when refresh fails with a known HttpError', async () => {
      const mockRefresh = jest.fn().mockRejectedValue(HttpErrors.tokenReplayDetected());
      (sessionService.refreshSession as jest.Mock).mockImplementation(mockRefresh);

      const expired = await makeExpiredAccessToken(tokenService);
      const refreshCookie = makeRefreshCookieString();
      const cookieStr = `${COOKIE_NAMES.ACCESS_TOKEN}=${expired}; ${COOKIE_NAMES.REFRESH_TOKEN}=${refreshCookie}`;

      const res = await app.inject({
        method: 'GET',
        url: '/protected',
        headers: { cookie: cookieStr },
      });

      expect(res.statusCode).toBe(401);
      expect(res.json().error_code).toBe('TOKEN_REPLAY_DETECTED');
    });

    it('returns SESSION_REFRESH_UNAVAILABLE when refresh throws an unknown error', async () => {
      const mockRefresh = jest.fn().mockRejectedValue(new Error('Redis connection refused'));
      (sessionService.refreshSession as jest.Mock).mockImplementation(mockRefresh);

      const expired = await makeExpiredAccessToken(tokenService);
      const refreshCookie = makeRefreshCookieString();
      const cookieStr = `${COOKIE_NAMES.ACCESS_TOKEN}=${expired}; ${COOKIE_NAMES.REFRESH_TOKEN}=${refreshCookie}`;

      const res = await app.inject({
        method: 'GET',
        url: '/protected',
        headers: { cookie: cookieStr },
      });

      expect(res.statusCode).toBe(401);
      expect(res.json().error_code).toBe('SESSION_REFRESH_UNAVAILABLE');
    });
  });

  // ── Error response shape ───────────────────────────────────────────────

  describe('error response structure', () => {
    it('includes status, error_code, and message in every 401 response', async () => {
      const res = await app.inject({ method: 'GET', url: '/protected' });
      const body = res.json();
      expect(body).toHaveProperty('status', 401);
      expect(body).toHaveProperty('error_code');
      expect(body).toHaveProperty('message');
    });
  });
});
