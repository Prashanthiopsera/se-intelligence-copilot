/**
 * User claims extracted from the Google OIDC ID token.
 */
export interface UserClaims {
  /** Subject identifier (Google account ID) */
  sub: string;
  /** User email address */
  email: string;
  /** Full display name */
  name: string;
  /** Assigned application roles (populated by WO-003 role mapping) */
  roles: string[];
}

/**
 * Payload embedded in the short-lived access JWT (15-minute TTL).
 * Extends UserClaims with standard JWT timing fields.
 */
export interface SessionPayload extends UserClaims {
  /** Issued-at timestamp (Unix epoch seconds) */
  iat: number;
  /** Expiration timestamp (Unix epoch seconds) */
  exp: number;
}

/**
 * Record persisted in Redis for each active refresh-token family.
 * Key structure: refresh_tokens:{family_id}
 */
export interface RefreshTokenRecord {
  /** SHA-256 hash of the current raw refresh token */
  token_hash: string;
  /** UUID identifying this token's family (constant across rotations) */
  family_id: string;
  /** Subject identifier linking to the owning user */
  user_sub: string;
  /** User email — stored so JWT can be re-issued on refresh without decoding the expired access token */
  user_email: string;
  /** User display name — same reason as user_email */
  user_name: string;
  /** Absolute expiry as Unix epoch seconds */
  expires_at: number;
  /** Hash of the token that was rotated to produce this one; null for the initial token */
  rotated_from: string | null;
  /** Creation timestamp (Unix epoch seconds) */
  created_at: number;
  /** SHA-256 hash of the immediately previous token, kept for the 10-second grace window */
  previous_token_hash?: string;
  /** Timestamp when the rotation occurred, used to enforce the grace window */
  rotated_at?: number;
}

/**
 * Cookie configuration shared between the access-token and refresh-token cookies.
 */
export interface CookieConfig {
  httpOnly: boolean;
  secure: boolean;
  sameSite: 'Strict' | 'Lax' | 'None';
  path: string;
  domain?: string;
  maxAge?: number;
}

/** Names of the HTTP cookies set/read by the session layer */
export const COOKIE_NAMES = {
  ACCESS_TOKEN: 'access_token',
  REFRESH_TOKEN: 'refresh_token',
} as const;

/** Time-to-live constants (seconds) */
export const TOKEN_TTL = {
  /** 15 minutes for the access JWT */
  ACCESS: 900,
  /** 8 hours for the refresh token */
  REFRESH: 28800,
  /** Grace window allowing old refresh token after rotation (concurrent-request safety) */
  REFRESH_GRACE: 10,
} as const;
