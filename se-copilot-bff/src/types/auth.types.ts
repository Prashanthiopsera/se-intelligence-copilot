/**
 * Authentication and authorization type definitions for the SE Intelligence Copilot BFF.
 *
 * These types form the contract for the OIDC/OAuth 2.0 + PKCE authentication flow.
 * All credentials are injected via environment variables; never hardcode values here.
 */

/**
 * Configuration for the OIDC relying party (the BFF acting as the OAuth client).
 * All sensitive fields (clientSecret) are injected at runtime; see .env.example.
 */
export interface OidcConfig {
  /** OAuth 2.0 client ID registered with Google Cloud Console */
  readonly clientId: string;
  /** OAuth 2.0 client secret — injected from secrets manager, never logged */
  readonly clientSecret: string;
  /** The callback URL registered in Google Cloud Console */
  readonly redirectUri: string;
  /** OIDC discovery URL — defaults to https://accounts.google.com */
  readonly discoveryUrl: string;
  /** Requested OAuth scopes — must include 'openid', 'email', 'profile' */
  readonly scopes: readonly string[];
  /**
   * Maximum allowed clock skew between server and Google in seconds.
   * Policy cap: 30 seconds. Defaults to 30 if not specified.
   */
  readonly clockTolerance?: number;
}

/**
 * Token set returned by the Google OIDC token endpoint.
 * Represents an opaque handle — never log or serialize raw token values.
 */
export interface TokenSet {
  readonly accessToken: string;
  readonly idToken: string;
  readonly refreshToken?: string;
  /** Unix epoch seconds when the access token expires */
  readonly expiresAt?: number;
  readonly tokenType: string;
}

/**
 * Verified identity claims extracted from the Google ID token.
 * These claims are safe to use for application-level decisions after validation.
 *
 * Group membership approach:
 * Google Workspace group membership is extracted from a custom claim in the ID token
 * (configured by the Google Workspace admin via schema extensions). This avoids an
 * additional Directory API call per authentication. If the 'groups' claim is absent
 * (e.g., Directory API permissions not yet configured), authentication still succeeds
 * and groups defaults to an empty array — downstream RBAC will treat the user as having
 * no group-derived roles.
 */
export interface UserClaims {
  /** Google's unique subject identifier for the user */
  readonly sub: string;
  /** Verified email address from Google Workspace */
  readonly email: string;
  /** Display name from Google profile */
  readonly name: string;
  /**
   * Google Workspace group email addresses the user belongs to.
   * Empty array if group claims are not configured — authentication still succeeds.
   */
  readonly groups: readonly string[];
  /** Whether Google has verified the email address */
  readonly emailVerified?: boolean;
}

/**
 * Structured error response shape (policy A10 — never leak secrets or stack traces).
 * All error responses from auth endpoints use this format.
 */
export interface AuthError {
  readonly status: number;
  readonly error_code: string;
  readonly message: string;
}

/**
 * Ephemeral PKCE state stored server-side (in Redis) during login initiation.
 * Keyed by the opaque 'state' parameter; expires after STATE_TTL_SECONDS.
 */
export interface PkceState {
  /** Base64url-encoded PKCE code verifier (43 chars, S256 method) */
  readonly codeVerifier: string;
  /** OIDC nonce to prevent replay attacks */
  readonly nonce: string;
  /** Optional post-login redirect path within the SPA */
  readonly redirectTo?: string;
  /** Unix ms timestamp when this state was created */
  readonly createdAt: number;
}
