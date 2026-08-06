/**
 * Test fixtures for session management tests.
 *
 * Fixtures are built dynamically using the TokenService so they are always
 * consistent with the signing key used in tests.  Pre-built static base64 JWTs
 * would become stale when the jose library or key derivation changes.
 */

import { TokenService } from '../../src/auth/token.service';
import {
  UserClaims,
  RefreshTokenRecord,
  SessionPayload,
  COOKIE_NAMES,
  TOKEN_TTL,
} from '../../src/types/auth.types';
import { buildRefreshCookieValue } from '../../src/auth/session.service';

// ─── Static test constants ────────────────────────────────────────────────────

/** Deterministic JWT signing key for tests — NOT used in production */
export const TEST_JWT_SECRET = 'test-secret-key-at-least-32-characters!!';

/** Secondary key for testing key-rotation verification */
export const TEST_JWT_SECRET_OLD = 'old-test-secret-key-at-least-32-chars!';

/** Fixed user claims used across all test scenarios */
export const SAMPLE_USER_CLAIMS: UserClaims = {
  sub: 'google-sub-12345',
  email: 'se-user@example.com',
  name: 'SE User',
  roles: [],
};

/** A second user to verify session isolation */
export const SAMPLE_USER_CLAIMS_2: UserClaims = {
  sub: 'google-sub-67890',
  email: 'se-manager@example.com',
  name: 'SE Manager',
  roles: ['SE_Manager'],
};

/** UUID used as a deterministic family ID in fixtures */
export const SAMPLE_FAMILY_ID = '00000000-0000-0000-0000-000000000001';

/** A raw refresh token (UUID) */
export const SAMPLE_RAW_REFRESH_TOKEN = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';

/** A second raw token simulating rotation */
export const SAMPLE_RAW_REFRESH_TOKEN_2 = 'ffffffff-1111-2222-3333-444444444444';

// ─── Factory helpers ──────────────────────────────────────────────────────────

/**
 * Creates a TokenService bound to the deterministic test key.
 */
export function makeTokenService(keys?: string[]): TokenService {
  return new TokenService(keys ?? [TEST_JWT_SECRET]);
}

/**
 * Returns a valid (non-expired) signed access JWT for SAMPLE_USER_CLAIMS.
 */
export async function makeValidAccessToken(
  tokenService?: TokenService,
  claims?: UserClaims
): Promise<string> {
  const ts = tokenService ?? makeTokenService();
  return ts.signAccessToken(claims ?? SAMPLE_USER_CLAIMS, TOKEN_TTL.ACCESS);
}

/**
 * Returns an expired access JWT (issued 16 minutes in the past).
 */
export async function makeExpiredAccessToken(tokenService?: TokenService): Promise<string> {
  const ts = tokenService ?? makeTokenService();
  // TTL of 0 produces a token that expires immediately;
  // signing with ttl=-1 ensures it is already past.
  return ts.signAccessToken(SAMPLE_USER_CLAIMS, -1);
}

/**
 * Returns a JWT signed with a different (unknown) key — signature will not verify.
 */
export async function makeWrongSignatureToken(): Promise<string> {
  const ts = new TokenService(['completely-wrong-secret-key-abcdef12345']);
  return ts.signAccessToken(SAMPLE_USER_CLAIMS);
}

/**
 * Returns an obviously malformed JWT string.
 */
export function makeMalformedToken(): string {
  return 'not.a.valid.jwt.at.all';
}

/**
 * Returns a minimal but structurally invalid JWT (only one segment).
 */
export function makeTruncatedToken(): string {
  return 'eyJhbGciOiJIUzI1NiJ9';
}

/**
 * Builds a RefreshTokenRecord for the SAMPLE_USER_CLAIMS / SAMPLE_FAMILY_ID fixtures.
 */
export function makeRefreshTokenRecord(
  tokenService?: TokenService,
  overrides?: Partial<RefreshTokenRecord>
): RefreshTokenRecord {
  const ts = tokenService ?? makeTokenService();
  const now = Math.floor(Date.now() / 1000);
  return {
    token_hash: ts.hashRefreshToken(SAMPLE_RAW_REFRESH_TOKEN),
    family_id: SAMPLE_FAMILY_ID,
    user_sub: SAMPLE_USER_CLAIMS.sub,
    user_email: SAMPLE_USER_CLAIMS.email,
    user_name: SAMPLE_USER_CLAIMS.name,
    expires_at: now + TOKEN_TTL.REFRESH,
    rotated_from: null,
    created_at: now,
    ...overrides,
  };
}

/**
 * Builds an already-expired RefreshTokenRecord.
 */
export function makeExpiredRefreshTokenRecord(tokenService?: TokenService): RefreshTokenRecord {
  const now = Math.floor(Date.now() / 1000);
  return makeRefreshTokenRecord(tokenService, {
    expires_at: now - 1, // expired 1 second ago
  });
}

/**
 * Builds the cookie string that would arrive in a client request for the valid refresh token.
 */
export function makeRefreshCookieString(): string {
  return buildRefreshCookieValue(SAMPLE_FAMILY_ID, SAMPLE_RAW_REFRESH_TOKEN);
}

/**
 * Builds a cookie header string as sent by the browser:
 * "access_token=<jwt>; refresh_token=<family>.<raw>"
 */
export async function makeRequestCookieHeader(
  tokenService?: TokenService,
  claims?: UserClaims,
  customRefreshCookie?: string
): Promise<string> {
  const accessToken = await makeValidAccessToken(tokenService, claims);
  const refreshCookie = customRefreshCookie ?? makeRefreshCookieString();
  return `${COOKIE_NAMES.ACCESS_TOKEN}=${accessToken}; ${COOKIE_NAMES.REFRESH_TOKEN}=${refreshCookie}`;
}

// ─── Redis state snapshots ────────────────────────────────────────────────────

/**
 * Represents what would be stored in Redis for an active session.
 * Used by integration tests to pre-seed Redis state.
 */
export interface RedisStateSnapshot {
  key: string;
  value: string;
  ttl: number;
}

export function makeActiveRedisSnapshot(tokenService?: TokenService): RedisStateSnapshot {
  const record = makeRefreshTokenRecord(tokenService);
  return {
    key: `refresh_tokens:${SAMPLE_FAMILY_ID}`,
    value: JSON.stringify(record),
    ttl: TOKEN_TTL.REFRESH,
  };
}

// ─── Expected response shapes ─────────────────────────────────────────────────

export const EXPECTED_LOGOUT_SUCCESS = { status: 200, message: 'Session terminated' };
export const EXPECTED_REFRESH_SUCCESS = { status: 200, message: 'Session refreshed' };

export const EXPECTED_401_SESSION_REQUIRED = {
  status: 401,
  error_code: 'SESSION_REQUIRED',
};

export const EXPECTED_401_INVALID_TOKEN = {
  status: 401,
  error_code: 'INVALID_TOKEN',
};

export const EXPECTED_401_SESSION_EXPIRED = {
  status: 401,
  error_code: 'SESSION_EXPIRED',
};

export const EXPECTED_401_REFRESH_TOKEN_EXPIRED = {
  status: 401,
  error_code: 'REFRESH_TOKEN_EXPIRED',
};

export const EXPECTED_401_TOKEN_REPLAY = {
  status: 401,
  error_code: 'TOKEN_REPLAY_DETECTED',
};

export const EXPECTED_401_NO_ACTIVE_SESSION = {
  status: 401,
  error_code: 'NO_ACTIVE_SESSION',
};

// ─── Cookie attribute assertions ──────────────────────────────────────────────

/**
 * Parses a Set-Cookie header value into an attribute map for easy assertion.
 * e.g. "access_token=abc; HttpOnly; Secure; SameSite=Strict; Path=/"
 * → { access_token: 'abc', HttpOnly: true, Secure: true, SameSite: 'Strict', Path: '/' }
 */
export function parseCookieHeader(header: string): Record<string, string | true> {
  const parts = header.split(';').map((p) => p.trim());
  const result: Record<string, string | true> = {};
  for (const part of parts) {
    const eqIdx = part.indexOf('=');
    if (eqIdx === -1) {
      result[part] = true;
    } else {
      result[part.substring(0, eqIdx).trim()] = part.substring(eqIdx + 1).trim();
    }
  }
  return result;
}

/**
 * Returns all Set-Cookie headers matching a given cookie name.
 */
export function findSetCookieHeaders(
  headers: string | string[] | undefined,
  cookieName: string
): string[] {
  if (!headers) return [];
  const arr = Array.isArray(headers) ? headers : [headers];
  return arr.filter((h) => h.startsWith(`${cookieName}=`));
}

/**
 * Parses the SessionPayload that was embedded in a signed access_token cookie.
 * Useful for asserting payload contents in integration tests without re-verifying.
 */
export function decodeJwtPayloadUnsafe(jwt: string): Partial<SessionPayload> {
  try {
    const parts = jwt.split('.');
    if (parts.length !== 3) return {};
    const payload = Buffer.from(parts[1], 'base64url').toString('utf8');
    return JSON.parse(payload) as Partial<SessionPayload>;
  } catch {
    return {};
  }
}
