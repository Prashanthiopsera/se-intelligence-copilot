/**
 * Test fixtures for OIDC / OAuth 2.0 unit and integration tests.
 *
 * These fixtures represent realistic (but not cryptographically valid) samples of:
 * - Google OIDC discovery documents
 * - JWKS responses
 * - ID token claim sets (valid, expired, wrong issuer, wrong audience)
 * - Userinfo responses
 * - PKCE state entries
 *
 * IMPORTANT: These tokens are NOT signed with a real private key and will fail
 * signature verification if passed to real openid-client validation. Use them by
 * mocking client.callback() to return specific claim sets rather than by parsing
 * the token strings directly.
 */

import { OidcConfig, PkceState, UserClaims } from '../../src/types/auth.types';

// ── OIDC Configuration ─────────────────────────────────────────────────────

export const SAMPLE_OIDC_CONFIG: OidcConfig = {
  clientId: 'test-client-id.apps.googleusercontent.com',
  clientSecret: 'test-client-secret-never-use-in-prod',
  redirectUri: 'http://localhost:3000/auth/callback',
  discoveryUrl: 'https://accounts.google.com',
  scopes: ['openid', 'email', 'profile'],
  clockTolerance: 30,
};

// ── Discovery Document ─────────────────────────────────────────────────────

/**
 * Sample Google Workspace OIDC discovery document (well-known endpoint response).
 * Matches the structure returned by https://accounts.google.com/.well-known/openid-configuration
 */
export const GOOGLE_DISCOVERY_DOCUMENT = {
  issuer: 'https://accounts.google.com',
  authorization_endpoint: 'https://accounts.google.com/o/oauth2/v2/auth',
  device_authorization_endpoint: 'https://oauth2.googleapis.com/device/code',
  token_endpoint: 'https://oauth2.googleapis.com/token',
  userinfo_endpoint: 'https://openidconnect.googleapis.com/v1/userinfo',
  revocation_endpoint: 'https://oauth2.googleapis.com/revoke',
  jwks_uri: 'https://www.googleapis.com/oauth2/v3/certs',
  response_types_supported: ['code', 'token', 'id_token', 'code token', 'code id_token'],
  subject_types_supported: ['public'],
  id_token_signing_alg_values_supported: ['RS256'],
  scopes_supported: ['openid', 'email', 'profile'],
  token_endpoint_auth_methods_supported: [
    'client_secret_post',
    'client_secret_basic',
  ],
  claims_supported: [
    'aud',
    'email',
    'email_verified',
    'exp',
    'family_name',
    'given_name',
    'iat',
    'iss',
    'locale',
    'name',
    'picture',
    'sub',
  ],
  code_challenge_methods_supported: ['plain', 'S256'],
  grant_types_supported: ['authorization_code', 'refresh_token'],
};

// ── JWKS Response ──────────────────────────────────────────────────────────

/**
 * Sample JWKS (JSON Web Key Set) response from Google's /oauth2/v3/certs endpoint.
 * Contains a mock RSA public key — NOT a real key, for structural reference only.
 */
export const SAMPLE_JWKS = {
  keys: [
    {
      kid: 'test-key-id-1',
      kty: 'RSA',
      alg: 'RS256',
      use: 'sig',
      // Mock RSA modulus (base64url) — not a real key
      n: 'pjdss8ZaDfEH6K6U7GeW2nxDqR4IP049fk1fK0lndimbMMVBdPv_hSpm8T8EtBDx' +
         'rp28ay-oAh1qrYaZgQ',
      e: 'AQAB',
    },
    {
      kid: 'test-key-id-2',
      kty: 'RSA',
      alg: 'RS256',
      use: 'sig',
      n: 'xSHa01KCRaGzPKB0ENFLlF7T8uG5cPwqLQJUQ8f4hpjG2tBZWB7xGiTJXrHwL9y' +
         'mRqPXf4uPfAkPLqdVqpg',
      e: 'AQAB',
    },
  ],
};

// ── ID Token Claims ────────────────────────────────────────────────────────

const FUTURE_EXP = 9999999999; // Year 2286 — effectively never expires in tests
const PAST_EXP = 1600003600;   // 2020-09-13 — definitely expired

/** Valid ID token claims (all checks should pass). */
export const VALID_ID_TOKEN_CLAIMS = {
  iss: 'https://accounts.google.com',
  sub: '109876543210987654321',
  aud: 'test-client-id.apps.googleusercontent.com',
  iat: 1700000000,
  exp: FUTURE_EXP,
  email: 'se-user@workspace.example.com',
  email_verified: true,
  name: 'SE User',
  given_name: 'SE',
  family_name: 'User',
  picture: 'https://lh3.googleusercontent.com/a/test-photo',
  hd: 'workspace.example.com',
  nonce: 'test-nonce-abc123def456',
};

/** Valid ID token claims that include Google Workspace group membership. */
export const VALID_ID_TOKEN_CLAIMS_WITH_GROUPS = {
  ...VALID_ID_TOKEN_CLAIMS,
  groups: ['se-team@workspace.example.com', 'presales@workspace.example.com'],
};

/** ID token claims where the token has expired. */
export const EXPIRED_ID_TOKEN_CLAIMS = {
  ...VALID_ID_TOKEN_CLAIMS,
  iat: 1600000000,
  exp: PAST_EXP,
};

/** ID token claims issued by a different (unexpected) issuer. */
export const WRONG_ISSUER_ID_TOKEN_CLAIMS = {
  ...VALID_ID_TOKEN_CLAIMS,
  iss: 'https://malicious-provider.attacker.example.com',
};

/** ID token claims intended for a different OAuth client (aud mismatch). */
export const WRONG_AUDIENCE_ID_TOKEN_CLAIMS = {
  ...VALID_ID_TOKEN_CLAIMS,
  aud: 'different-client-id.apps.googleusercontent.com',
};

/** ID token claims with a mismatched nonce (replay attempt). */
export const WRONG_NONCE_ID_TOKEN_CLAIMS = {
  ...VALID_ID_TOKEN_CLAIMS,
  nonce: 'wrong-nonce-xyz',
};

/** ID token claims with no email (misconfigured scope). */
export const NO_EMAIL_ID_TOKEN_CLAIMS = {
  ...VALID_ID_TOKEN_CLAIMS,
  email: undefined,
};

// ── Encoded Token Strings ──────────────────────────────────────────────────

/**
 * Encodes claims as the payload section of a mock JWT.
 * NOTE: The resulting token has NO valid signature. Use by mocking client.callback()
 * rather than by passing to real signature validation.
 */
function encodeMockJwtPayload(claims: object): string {
  const header = Buffer.from(
    JSON.stringify({ alg: 'RS256', typ: 'JWT', kid: 'test-key-id-1' }),
  )
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=/g, '');

  const payload = Buffer.from(JSON.stringify(claims))
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=/g, '');

  return `${header}.${payload}.mock-signature-not-cryptographically-valid`;
}

/** Mock JWT string with valid claims (unsigned — for structural documentation). */
export const SAMPLE_VALID_ID_TOKEN = encodeMockJwtPayload(VALID_ID_TOKEN_CLAIMS);

/** Mock JWT string with expired claims (unsigned). */
export const SAMPLE_EXPIRED_ID_TOKEN = encodeMockJwtPayload(EXPIRED_ID_TOKEN_CLAIMS);

/** Mock JWT string with wrong issuer (unsigned). */
export const SAMPLE_WRONG_ISSUER_ID_TOKEN = encodeMockJwtPayload(WRONG_ISSUER_ID_TOKEN_CLAIMS);

/** Mock JWT string with wrong audience (unsigned). */
export const SAMPLE_WRONG_AUDIENCE_ID_TOKEN = encodeMockJwtPayload(WRONG_AUDIENCE_ID_TOKEN_CLAIMS);

// ── Userinfo Response ──────────────────────────────────────────────────────

/**
 * Sample response from Google's userinfo endpoint.
 * https://openidconnect.googleapis.com/v1/userinfo
 */
export const SAMPLE_USERINFO_RESPONSE = {
  sub: '109876543210987654321',
  name: 'SE User',
  given_name: 'SE',
  family_name: 'User',
  picture: 'https://lh3.googleusercontent.com/a/test-photo',
  email: 'se-user@workspace.example.com',
  email_verified: true,
  locale: 'en',
  hd: 'workspace.example.com',
};

// ── PKCE State ─────────────────────────────────────────────────────────────

/**
 * Sample PKCE state entry as stored in Redis during login initiation.
 * The codeVerifier is a valid 43-character base64url string.
 */
export const SAMPLE_PKCE_STATE: PkceState = {
  // 43-char base64url: represents a real-format code verifier (not the actual value)
  codeVerifier: 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk',
  nonce: 'test-nonce-abc123def456',
  createdAt: 1700000000000,
};

// ── Expected UserClaims ────────────────────────────────────────────────────

/** Expected UserClaims extracted from VALID_ID_TOKEN_CLAIMS. */
export const EXPECTED_USER_CLAIMS: UserClaims = {
  sub: '109876543210987654321',
  email: 'se-user@workspace.example.com',
  name: 'SE User',
  groups: [],
  emailVerified: true,
};

/** Expected UserClaims when group claims are present. */
export const EXPECTED_USER_CLAIMS_WITH_GROUPS: UserClaims = {
  ...EXPECTED_USER_CLAIMS,
  groups: ['se-team@workspace.example.com', 'presales@workspace.example.com'],
};

// ── Callback URLs ──────────────────────────────────────────────────────────

/** Sample authorization code returned by Google's authorization endpoint. */
export const SAMPLE_AUTH_CODE = '4/0AfJohXmV8Z9test-authorization-code-sample123';

/** Sample state parameter generated during login initiation. */
export const SAMPLE_STATE = 'a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6';
