/**
 * Google Workspace OIDC Provider for the SE Intelligence Copilot BFF.
 *
 * Uses the openid-client library (certified OIDC Relying Party) to:
 * - Discover the Google OIDC configuration from the well-known endpoint.
 * - Create an OAuth 2.0 client with PKCE support.
 * - Generate authorization URLs for the Authorization Code + PKCE flow.
 *
 * Resilience features:
 * - Discovery is cached with a 24-hour TTL to reduce latency and dependency on
 *   Google's infrastructure for every request.
 * - Discovery is retried with exponential backoff on transient failures (up to 3 attempts).
 *
 * Dependency injection:
 * - OidcConfig is passed via constructor (never read from globals) to enable test doubles.
 * - An optional delayFn parameter allows tests to skip actual delays.
 */

import { Issuer, Client } from 'openid-client';
import { OidcConfig } from '../types/auth.types';
import { IdentityProviderError } from '../errors/http-errors';

/** How long (ms) to cache a successful issuer discovery before re-discovering. */
const DISCOVERY_CACHE_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours

/** Maximum number of discovery attempts before raising IdentityProviderError. */
const MAX_RETRY_ATTEMPTS = 3;

/** Base delay (ms) for exponential backoff between discovery retries. */
const RETRY_BASE_DELAY_MS = 1000;

/** Default delay function — wraps setTimeout. Injected in tests to avoid real waits. */
function defaultDelay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export class OidcProvider {
  private client: Client | null = null;
  private discoveredAt: number = 0;
  private readonly config: OidcConfig;
  private readonly delayFn: (ms: number) => Promise<void>;

  /**
   * @param config    OIDC configuration (client_id, client_secret, redirect_uri, etc.)
   * @param delayFn   Optional delay function — replace with a no-op in tests to skip waits.
   */
  constructor(
    config: OidcConfig,
    delayFn: (ms: number) => Promise<void> = defaultDelay,
  ) {
    this.config = config;
    this.delayFn = delayFn;
  }

  /**
   * Returns a ready-to-use openid-client Client.
   *
   * On first call (or after the cache TTL expires), discovers the issuer from
   * Google's well-known endpoint. Subsequent calls within the TTL window return
   * the cached client without a network round-trip.
   *
   * @throws IdentityProviderError if discovery fails after all retry attempts.
   */
  async getClient(): Promise<Client> {
    const now = Date.now();
    if (this.client !== null && now - this.discoveredAt < DISCOVERY_CACHE_TTL_MS) {
      return this.client;
    }
    await this.discoverWithRetry();
    // discoverWithRetry guarantees this.client is set or has thrown.
    return this.client as Client;
  }

  /**
   * Generates an OAuth 2.0 authorization URL for the PKCE flow.
   *
   * The returned URL redirects the user to Google's authorization endpoint.
   * Required parameters (state, code_challenge, nonce) must be stored server-side
   * and verified on callback.
   *
   * @param state          Opaque anti-CSRF state parameter (32 hex chars).
   * @param codeChallenge  S256 PKCE challenge derived from the code verifier.
   * @param nonce          Random nonce for replay attack prevention.
   * @returns Fully-formed authorization redirect URL.
   * @throws IdentityProviderError if the OIDC client is not available.
   */
  async generateAuthorizationUrl(
    state: string,
    codeChallenge: string,
    nonce: string,
  ): Promise<string> {
    const client = await this.getClient();
    return client.authorizationUrl({
      scope: [...this.config.scopes].join(' '),
      state,
      code_challenge: codeChallenge,
      code_challenge_method: 'S256',
      nonce,
      // Request offline_access to obtain a refresh token from Google.
      access_type: 'offline',
    });
  }

  /**
   * Returns a read-only view of the OIDC configuration.
   * The client_secret is included (needed for token exchange) — never log the result.
   */
  getConfig(): Readonly<OidcConfig> {
    return this.config;
  }

  // ── Private ───────────────────────────────────────────────────────────────

  /**
   * Discovers the Google OIDC issuer with exponential backoff.
   * Sets this.client and this.discoveredAt on success.
   *
   * @throws IdentityProviderError after MAX_RETRY_ATTEMPTS failed attempts.
   */
  private async discoverWithRetry(): Promise<void> {
    let lastError: Error | undefined;

    for (let attempt = 0; attempt < MAX_RETRY_ATTEMPTS; attempt++) {
      if (attempt > 0) {
        const backoffMs = RETRY_BASE_DELAY_MS * Math.pow(2, attempt - 1);
        await this.delayFn(backoffMs);
      }

      try {
        const issuer = await Issuer.discover(this.config.discoveryUrl);
        this.client = new issuer.Client({
          client_id: this.config.clientId,
          client_secret: this.config.clientSecret,
          redirect_uris: [this.config.redirectUri],
          response_types: ['code'],
        });
        this.discoveredAt = Date.now();
        return;
      } catch (err) {
        lastError = err instanceof Error ? err : new Error(String(err));
      }
    }

    throw new IdentityProviderError(
      `OIDC issuer discovery failed after ${MAX_RETRY_ATTEMPTS} attempts. ` +
        'Please try again later.',
    );
  }
}
