/**
 * Integration tests for the /auth/login and /auth/callback routes.
 *
 * These tests wire up real route handlers against mocked OIDC infrastructure
 * (OidcProvider and PkceStateStore are replaced with Jest mocks) using Fastify's
 * built-in inject() — no actual HTTP server is started.
 *
 * Validates:
 * - GET /auth/login: redirects with all required OAuth 2.0 + PKCE parameters.
 * - GET /auth/login: returns 503 when the identity provider is unavailable.
 * - GET /auth/callback: successful flow returns 302 redirect to SPA root.
 * - GET /auth/callback: returns 401 when state is missing or invalid.
 * - GET /auth/callback: returns 401 for state mismatch (CSRF protection).
 * - GET /auth/callback: returns 401 for token validation failures.
 * - GET /auth/callback: returns 401 for authorization errors from provider.
 * - GET /auth/callback: error responses never include stack traces or secrets.
 * - Input sanitization: rejects malformed state and code parameters.
 */

import Fastify, { FastifyInstance } from 'fastify';
import { OidcProvider } from '../../src/auth/oidc-provider';
import { PkceStateStore } from '../../src/auth/pkce-state.store';
import { OAuthCallbackHandler } from '../../src/auth/oauth-callback.handler';
import { AuthenticationError, IdentityProviderError } from '../../src/errors/http-errors';
import { registerAuthRoutes } from '../../src/auth/auth.routes';
import {
  SAMPLE_OIDC_CONFIG,
  SAMPLE_PKCE_STATE,
  VALID_ID_TOKEN_CLAIMS,
  SAMPLE_AUTH_CODE,
  SAMPLE_STATE,
} from '../fixtures/oidc-fixtures';

// ── Helpers ────────────────────────────────────────────────────────────────

function buildMockDependencies() {
  const mockPkceStateStore: jest.Mocked<PkceStateStore> = {
    get: jest.fn().mockResolvedValue(SAMPLE_PKCE_STATE),
    set: jest.fn().mockResolvedValue(undefined),
    delete: jest.fn().mockResolvedValue(undefined),
  };

  const mockOidcProvider: jest.Mocked<OidcProvider> = {
    getClient: jest.fn(),
    getConfig: jest.fn().mockReturnValue(SAMPLE_OIDC_CONFIG),
    generateAuthorizationUrl: jest
      .fn()
      .mockResolvedValue(
        'https://accounts.google.com/o/oauth2/v2/auth?client_id=test&state=abc&code_challenge=xyz',
      ),
  } as unknown as jest.Mocked<OidcProvider>;

  const mockCallbackHandler: jest.Mocked<OAuthCallbackHandler> = {
    handleCallback: jest.fn().mockResolvedValue({
      sub: VALID_ID_TOKEN_CLAIMS.sub,
      email: VALID_ID_TOKEN_CLAIMS.email,
      name: VALID_ID_TOKEN_CLAIMS.name,
      groups: [],
      emailVerified: true,
    }),
  } as unknown as jest.Mocked<OAuthCallbackHandler>;

  return { mockPkceStateStore, mockOidcProvider, mockCallbackHandler };
}

async function buildTestApp(
  mocks: ReturnType<typeof buildMockDependencies>,
): Promise<FastifyInstance> {
  const fastify = Fastify({ logger: false });

  await registerAuthRoutes(
    fastify,
    mocks.mockOidcProvider,
    mocks.mockPkceStateStore,
    mocks.mockCallbackHandler,
  );

  return fastify;
}

// ── Tests ──────────────────────────────────────────────────────────────────

describe('Auth Routes Integration', () => {
  let mocks: ReturnType<typeof buildMockDependencies>;
  let app: FastifyInstance;

  beforeEach(async () => {
    jest.clearAllMocks();
    mocks = buildMockDependencies();
    app = await buildTestApp(mocks);
  });

  afterEach(async () => {
    await app.close();
  });

  // ── GET /auth/login ────────────────────────────────────────────────────

  describe('GET /auth/login', () => {
    it('responds with 302 redirect', async () => {
      const response = await app.inject({
        method: 'GET',
        url: '/auth/login',
      });

      expect(response.statusCode).toBe(302);
    });

    it('redirects to the Google authorization URL', async () => {
      const response = await app.inject({
        method: 'GET',
        url: '/auth/login',
      });

      const location = response.headers['location'] as string;
      expect(location).toContain('accounts.google.com');
    });

    it('generates and stores PKCE state before redirecting', async () => {
      await app.inject({ method: 'GET', url: '/auth/login' });

      expect(mocks.mockPkceStateStore.set).toHaveBeenCalledTimes(1);
      const [stateArg, pkceStateArg] = mocks.mockPkceStateStore.set.mock.calls[0] ?? [];
      expect(typeof stateArg).toBe('string');
      expect(stateArg).toMatch(/^[a-f0-9]{32}$/);
      expect(pkceStateArg).toHaveProperty('codeVerifier');
      expect(pkceStateArg).toHaveProperty('nonce');
    });

    it('calls generateAuthorizationUrl with generated state, challenge, and nonce', async () => {
      await app.inject({ method: 'GET', url: '/auth/login' });

      expect(mocks.mockOidcProvider.generateAuthorizationUrl).toHaveBeenCalledTimes(1);
      const [state, challenge, nonce] = mocks.mockOidcProvider.generateAuthorizationUrl
        .mock.calls[0] as [string, string, string];

      expect(state).toMatch(/^[a-f0-9]{32}$/);
      expect(typeof challenge).toBe('string');
      expect(challenge.length).toBeGreaterThan(0);
      expect(typeof nonce).toBe('string');
      expect(nonce.length).toBeGreaterThan(0);
    });

    it('returns 503 when the identity provider is unavailable', async () => {
      mocks.mockOidcProvider.generateAuthorizationUrl.mockRejectedValue(
        new IdentityProviderError('OIDC discovery failed'),
      );

      const response = await app.inject({ method: 'GET', url: '/auth/login' });

      expect(response.statusCode).toBe(503);
      const body = JSON.parse(response.body) as Record<string, unknown>;
      expect(body['error_code']).toBe('IDENTITY_PROVIDER_UNAVAILABLE');
    });

    it('503 response does not include stack traces or internal details', async () => {
      mocks.mockOidcProvider.generateAuthorizationUrl.mockRejectedValue(
        new IdentityProviderError(),
      );

      const response = await app.inject({ method: 'GET', url: '/auth/login' });

      expect(response.body).not.toContain('at Object');
      expect(response.body).not.toContain(SAMPLE_OIDC_CONFIG.clientSecret);
    });
  });

  // ── GET /auth/callback — success ─────────────────────────────────────────

  describe('GET /auth/callback — success path', () => {
    it('responds with 302 redirect to SPA root on success', async () => {
      const response = await app.inject({
        method: 'GET',
        url: `/auth/callback?code=${SAMPLE_AUTH_CODE}&state=${SAMPLE_STATE}`,
      });

      expect(response.statusCode).toBe(302);
      expect(response.headers['location']).toBe('/');
    });

    it('invokes the callback handler with the code and state from the query string', async () => {
      await app.inject({
        method: 'GET',
        url: `/auth/callback?code=${SAMPLE_AUTH_CODE}&state=${SAMPLE_STATE}`,
      });

      expect(mocks.mockCallbackHandler.handleCallback).toHaveBeenCalledWith(
        SAMPLE_AUTH_CODE,
        SAMPLE_STATE,
      );
    });
  });

  // ── GET /auth/callback — input validation ─────────────────────────────────

  describe('GET /auth/callback — input validation (policy A05)', () => {
    it('returns 401 when code parameter is missing', async () => {
      const response = await app.inject({
        method: 'GET',
        url: `/auth/callback?state=${SAMPLE_STATE}`,
      });

      expect(response.statusCode).toBe(401);
      const body = JSON.parse(response.body) as Record<string, unknown>;
      expect(body['error_code']).toBe('INVALID_AUTH_CODE');
    });

    it('returns 401 when state parameter is missing', async () => {
      const response = await app.inject({
        method: 'GET',
        url: `/auth/callback?code=${SAMPLE_AUTH_CODE}`,
      });

      expect(response.statusCode).toBe(401);
    });

    it('returns 401 for state with invalid format (not 32 hex chars)', async () => {
      const response = await app.inject({
        method: 'GET',
        url: `/auth/callback?code=${SAMPLE_AUTH_CODE}&state=not-a-valid-state`,
      });

      expect(response.statusCode).toBe(401);
      const body = JSON.parse(response.body) as Record<string, unknown>;
      expect(body['error_code']).toBe('STATE_MISMATCH');
    });

    it('returns 401 for state with SQL injection attempt', async () => {
      const maliciousState = "' OR 1=1--aaaaaaaaaaaaaaaaaaaaaaaaaa";
      const response = await app.inject({
        method: 'GET',
        url: `/auth/callback?code=${SAMPLE_AUTH_CODE}&state=${encodeURIComponent(maliciousState)}`,
      });

      expect(response.statusCode).toBe(401);
    });

    it('returns 401 for an excessively long code (> 512 chars)', async () => {
      const longCode = 'a'.repeat(600);
      const response = await app.inject({
        method: 'GET',
        url: `/auth/callback?code=${longCode}&state=${SAMPLE_STATE}`,
      });

      expect(response.statusCode).toBe(401);
    });
  });

  // ── GET /auth/callback — OAuth error responses ────────────────────────────

  describe('GET /auth/callback — OAuth error responses', () => {
    it('returns 401 when the authorization server returns an error', async () => {
      const response = await app.inject({
        method: 'GET',
        url: '/auth/callback?error=access_denied&error_description=User+denied+access',
      });

      expect(response.statusCode).toBe(401);
      const body = JSON.parse(response.body) as Record<string, unknown>;
      expect(body['error_code']).toBe('AUTHENTICATION_FAILED');
    });

    it('does not call the callback handler when OAuth error is present', async () => {
      await app.inject({
        method: 'GET',
        url: '/auth/callback?error=access_denied',
      });

      expect(mocks.mockCallbackHandler.handleCallback).not.toHaveBeenCalled();
    });
  });

  // ── GET /auth/callback — authentication failures ──────────────────────────

  describe('GET /auth/callback — authentication failures', () => {
    it('returns 401 with STATE_MISMATCH error code for CSRF attempts', async () => {
      mocks.mockCallbackHandler.handleCallback.mockRejectedValue(
        new AuthenticationError('State mismatch', 'STATE_MISMATCH'),
      );

      const response = await app.inject({
        method: 'GET',
        url: `/auth/callback?code=${SAMPLE_AUTH_CODE}&state=${SAMPLE_STATE}`,
      });

      expect(response.statusCode).toBe(401);
      const body = JSON.parse(response.body) as Record<string, unknown>;
      expect(body['error_code']).toBe('STATE_MISMATCH');
    });

    it('returns 401 with TOKEN_EXPIRED error code', async () => {
      mocks.mockCallbackHandler.handleCallback.mockRejectedValue(
        new AuthenticationError('Token expired', 'TOKEN_EXPIRED'),
      );

      const response = await app.inject({
        method: 'GET',
        url: `/auth/callback?code=${SAMPLE_AUTH_CODE}&state=${SAMPLE_STATE}`,
      });

      expect(response.statusCode).toBe(401);
      const body = JSON.parse(response.body) as Record<string, unknown>;
      expect(body['error_code']).toBe('TOKEN_EXPIRED');
    });

    it('returns 401 with INVALID_ISSUER error code', async () => {
      mocks.mockCallbackHandler.handleCallback.mockRejectedValue(
        new AuthenticationError('Invalid issuer', 'INVALID_ISSUER'),
      );

      const response = await app.inject({
        method: 'GET',
        url: `/auth/callback?code=${SAMPLE_AUTH_CODE}&state=${SAMPLE_STATE}`,
      });

      expect(response.statusCode).toBe(401);
      const body = JSON.parse(response.body) as Record<string, unknown>;
      expect(body['error_code']).toBe('INVALID_ISSUER');
    });

    it('returns 401 with INVALID_AUDIENCE error code', async () => {
      mocks.mockCallbackHandler.handleCallback.mockRejectedValue(
        new AuthenticationError('Invalid audience', 'INVALID_AUDIENCE'),
      );

      const response = await app.inject({
        method: 'GET',
        url: `/auth/callback?code=${SAMPLE_AUTH_CODE}&state=${SAMPLE_STATE}`,
      });

      expect(response.statusCode).toBe(401);
      const body = JSON.parse(response.body) as Record<string, unknown>;
      expect(body['error_code']).toBe('INVALID_AUDIENCE');
    });

    it('returns 503 when the identity provider is unavailable during callback', async () => {
      mocks.mockCallbackHandler.handleCallback.mockRejectedValue(
        new IdentityProviderError(),
      );

      const response = await app.inject({
        method: 'GET',
        url: `/auth/callback?code=${SAMPLE_AUTH_CODE}&state=${SAMPLE_STATE}`,
      });

      expect(response.statusCode).toBe(503);
      const body = JSON.parse(response.body) as Record<string, unknown>;
      expect(body['error_code']).toBe('IDENTITY_PROVIDER_UNAVAILABLE');
    });
  });

  // ── Error response safety (policy A10) ───────────────────────────────────

  describe('error response safety (policy A10)', () => {
    it('callback error responses never include the client_secret', async () => {
      mocks.mockCallbackHandler.handleCallback.mockRejectedValue(
        new AuthenticationError('State mismatch', 'STATE_MISMATCH'),
      );

      const response = await app.inject({
        method: 'GET',
        url: `/auth/callback?code=${SAMPLE_AUTH_CODE}&state=${SAMPLE_STATE}`,
      });

      expect(response.body).not.toContain(SAMPLE_OIDC_CONFIG.clientSecret);
    });

    it('callback error responses never include stack traces', async () => {
      mocks.mockCallbackHandler.handleCallback.mockRejectedValue(
        new AuthenticationError('Token expired', 'TOKEN_EXPIRED'),
      );

      const response = await app.inject({
        method: 'GET',
        url: `/auth/callback?code=${SAMPLE_AUTH_CODE}&state=${SAMPLE_STATE}`,
      });

      expect(response.body).not.toContain('at Object');
      expect(response.body).not.toContain('at Function');
    });

    it('error responses are valid JSON with required fields', async () => {
      mocks.mockCallbackHandler.handleCallback.mockRejectedValue(
        new AuthenticationError('Token expired', 'TOKEN_EXPIRED'),
      );

      const response = await app.inject({
        method: 'GET',
        url: `/auth/callback?code=${SAMPLE_AUTH_CODE}&state=${SAMPLE_STATE}`,
      });

      const body = JSON.parse(response.body) as Record<string, unknown>;
      expect(body).toHaveProperty('status');
      expect(body).toHaveProperty('error_code');
      expect(body).toHaveProperty('message');
      expect(typeof body['message']).toBe('string');
    });
  });
});
