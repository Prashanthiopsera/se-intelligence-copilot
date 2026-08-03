/**
 * OAuth 2.0 Authorization Code callback handler.
 *
 * Responsibilities:
 * 1. Validate the state parameter — rejects CSRF/replay attempts.
 * 2. Consume (delete) the server-side PKCE state so it cannot be replayed.
 * 3. Exchange the authorization code for tokens via openid-client.
 * 4. Validate the ID token (signature via JWKS, iss, aud, exp, nonce, clock tolerance).
 * 5. Extract and return typed UserClaims for downstream session creation (WO-002).
 *
 * Error handling (policy A10):
 * - All errors are mapped to AuthenticationError with a specific error_code.
 * - Raw token values, client_secret, and stack traces are NEVER included in errors.
 * - openid-client RPError messages are translated to structured codes before surfacing.
 *
 * Group membership:
 * - Groups are extracted from the 'groups' custom claim in the ID token (configured by
 *   the Google Workspace admin via schema extensions on the OIDC client).
 * - If absent, authentication succeeds with an empty groups array and a warning is logged.
 */

import { errors as OidcErrors } from 'openid-client';
import { OidcProvider } from './oidc-provider';
import { PkceStateStore } from './pkce-state.store';
import { UserClaims } from '../types/auth.types';
import { AuthenticationError } from '../errors/http-errors';

export class OAuthCallbackHandler {
  constructor(
    private readonly oidcProvider: OidcProvider,
    private readonly pkceStateStore: PkceStateStore,
    private readonly logger?: { warn: (obj: object, msg: string) => void },
  ) {}

  /**
   * Handles the GET /auth/callback request by exchanging the authorization code
   * for validated identity claims.
   *
   * @param code   Authorization code from Google's redirect.
   * @param state  Opaque state parameter returned by Google (must match stored value).
   * @returns      Verified UserClaims ready for session creation (WO-002).
   * @throws AuthenticationError on any validation failure (state, token, claims).
   */
  async handleCallback(code: string, state: string): Promise<UserClaims> {
    // 1. Retrieve stored PKCE state (validates state and guards against CSRF).
    const pkceState = await this.pkceStateStore.get(state);
    if (pkceState === null) {
      this.logger?.warn(
        { operation: 'auth.callback', state },
        'State not found in store — possible CSRF attempt or expired session',
      );
      throw new AuthenticationError(
        'Invalid or expired login session. Please initiate login again.',
        'STATE_MISMATCH',
      );
    }

    // 2. Consume the PKCE state immediately (one-time use, prevent replay).
    //    Deletion happens before the token exchange so that even a failed exchange
    //    cannot be retried with the same state/verifier pair.
    await this.pkceStateStore.delete(state);

    // 3. Exchange the authorization code for tokens and validate the ID token.
    const client = await this.oidcProvider.getClient();
    const config = this.oidcProvider.getConfig();

    let rawClaims: Record<string, unknown>;
    try {
      const tokenSet = await client.callback(
        config.redirectUri,
        { code, state },
        {
          code_verifier: pkceState.codeVerifier,
          state,
          nonce: pkceState.nonce,
          clockTolerance: config.clockTolerance ?? 30,
        },
      );
      rawClaims = tokenSet.claims() as Record<string, unknown>;
    } catch (err) {
      throw this.mapTokenError(err);
    }

    // 4. Extract and validate required claims.
    return this.extractUserClaims(rawClaims);
  }

  // ── Private ───────────────────────────────────────────────────────────────

  /**
   * Maps openid-client errors to structured AuthenticationErrors.
   * Never surfaces the original error message to callers (may contain token fragments).
   */
  private mapTokenError(err: unknown): AuthenticationError {
    const message = err instanceof Error ? err.message.toLowerCase() : '';

    // openid-client throws RPError for protocol-level validation failures.
    if (err instanceof OidcErrors.RPError) {
      if (message.includes('exp') || message.includes('expired')) {
        return new AuthenticationError('The ID token has expired. Please log in again.', 'TOKEN_EXPIRED');
      }
      if (message.includes('iss') || message.includes('issuer')) {
        return new AuthenticationError('The ID token was issued by an unexpected provider.', 'INVALID_ISSUER');
      }
      if (message.includes('aud') || message.includes('audience')) {
        return new AuthenticationError('The ID token is not intended for this application.', 'INVALID_AUDIENCE');
      }
      if (message.includes('nonce')) {
        return new AuthenticationError('The ID token nonce is invalid. Possible replay attack.', 'INVALID_NONCE');
      }
    }

    // OPError = error response from the authorization server
    if (err instanceof OidcErrors.OPError) {
      return new AuthenticationError(
        'The authorization server returned an error. Please try again.',
        'INVALID_AUTH_CODE',
      );
    }

    // Catch-all for unexpected failures (e.g., network issues during token exchange).
    return new AuthenticationError(
      'Authorization code exchange failed. Please try again.',
      'INVALID_AUTH_CODE',
    );
  }

  /**
   * Extracts and validates UserClaims from raw ID token claims.
   *
   * Group membership is read from the 'groups' custom claim when present.
   * If absent, authentication succeeds with an empty groups array.
   */
  private extractUserClaims(rawClaims: Record<string, unknown>): UserClaims {
    const sub = typeof rawClaims['sub'] === 'string' ? rawClaims['sub'] : '';
    const email = typeof rawClaims['email'] === 'string' ? rawClaims['email'] : '';
    const name = typeof rawClaims['name'] === 'string' ? rawClaims['name'] : '';
    const emailVerified = rawClaims['email_verified'] === true;

    if (!sub) {
      throw new AuthenticationError('ID token missing required sub claim.', 'AUTHENTICATION_FAILED');
    }
    if (!email) {
      throw new AuthenticationError('ID token missing required email claim.', 'AUTHENTICATION_FAILED');
    }

    const groups = this.extractGroups(rawClaims);

    if (groups.length === 0) {
      this.logger?.warn(
        { operation: 'auth.callback', sub, email },
        'No group claims present in ID token — Directory API custom claims may not be configured. ' +
          'User will have no group-derived roles.',
      );
    }

    return { sub, email, name, groups, emailVerified };
  }

  /**
   * Extracts group membership from ID token custom claims.
   *
   * Google Workspace admins can configure a custom schema to include group membership
   * in the OIDC ID token. If not configured, this returns an empty array gracefully.
   */
  private extractGroups(rawClaims: Record<string, unknown>): readonly string[] {
    // Try the standard 'groups' claim first, then the namespaced variant.
    const groupsClaim =
      rawClaims['groups'] ??
      rawClaims['https://accounts.google.com/groups'];

    if (!Array.isArray(groupsClaim)) {
      return [];
    }

    return groupsClaim.filter((g): g is string => typeof g === 'string');
  }
}
