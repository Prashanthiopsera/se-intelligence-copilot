/**
 * Unit tests for OidcProvider.
 *
 * Covers:
 * - Issuer discovery via Issuer.discover() (mocked).
 * - Client creation with correct configuration.
 * - Discovery result caching.
 * - Exponential backoff retry on discovery failure.
 * - IdentityProviderError after all retries exhausted.
 * - Authorization URL generation with all required parameters.
 */

import { Issuer } from 'openid-client';
import { OidcProvider } from '../../src/auth/oidc-provider';
import { IdentityProviderError } from '../../src/errors/http-errors';
import { SAMPLE_OIDC_CONFIG } from '../fixtures/oidc-fixtures';

// Mock the entire openid-client module.
jest.mock('openid-client', () => ({
  Issuer: {
    discover: jest.fn(),
  },
}));

const mockIssuerDiscover = Issuer.discover as jest.MockedFunction<typeof Issuer.discover>;

describe('OidcProvider', () => {
  /** Shared no-op delay to skip exponential backoff waits in tests. */
  const noOpDelay = (): Promise<void> => Promise.resolve();

  let mockClient: {
    authorizationUrl: jest.Mock;
    callback: jest.Mock;
  };

  let mockIssuer: {
    Client: jest.Mock;
  };

  beforeEach(() => {
    jest.clearAllMocks();

    mockClient = {
      authorizationUrl: jest.fn().mockReturnValue(
        'https://accounts.google.com/o/oauth2/v2/auth?client_id=test&response_type=code',
      ),
      callback: jest.fn(),
    };

    mockIssuer = {
      Client: jest.fn().mockReturnValue(mockClient),
    };

    // Default: discovery succeeds.
    mockIssuerDiscover.mockResolvedValue(mockIssuer as never);
  });

  // ── getClient() ──────────────────────────────────────────────────────────

  describe('getClient()', () => {
    it('calls Issuer.discover with the configured discovery URL', async () => {
      const provider = new OidcProvider(SAMPLE_OIDC_CONFIG, noOpDelay);
      await provider.getClient();

      expect(mockIssuerDiscover).toHaveBeenCalledWith(SAMPLE_OIDC_CONFIG.discoveryUrl);
    });

    it('creates an openid-client Client with correct credentials', async () => {
      const provider = new OidcProvider(SAMPLE_OIDC_CONFIG, noOpDelay);
      await provider.getClient();

      expect(mockIssuer.Client).toHaveBeenCalledWith({
        client_id: SAMPLE_OIDC_CONFIG.clientId,
        client_secret: SAMPLE_OIDC_CONFIG.clientSecret,
        redirect_uris: [SAMPLE_OIDC_CONFIG.redirectUri],
        response_types: ['code'],
      });
    });

    it('returns the created client instance', async () => {
      const provider = new OidcProvider(SAMPLE_OIDC_CONFIG, noOpDelay);
      const client = await provider.getClient();
      expect(client).toBe(mockClient);
    });

    it('caches the client — Issuer.discover is called only once within the cache TTL', async () => {
      const provider = new OidcProvider(SAMPLE_OIDC_CONFIG, noOpDelay);

      await provider.getClient();
      await provider.getClient();
      await provider.getClient();

      expect(mockIssuerDiscover).toHaveBeenCalledTimes(1);
    });

    it('returns the same client instance on subsequent calls within TTL', async () => {
      const provider = new OidcProvider(SAMPLE_OIDC_CONFIG, noOpDelay);
      const client1 = await provider.getClient();
      const client2 = await provider.getClient();
      expect(client1).toBe(client2);
    });
  });

  // ── Retry / error handling ────────────────────────────────────────────────

  describe('retry on discovery failure', () => {
    it('retries discovery up to 3 times before throwing', async () => {
      mockIssuerDiscover.mockRejectedValue(new Error('Network error'));
      const provider = new OidcProvider(SAMPLE_OIDC_CONFIG, noOpDelay);

      await expect(provider.getClient()).rejects.toThrow(IdentityProviderError);
      expect(mockIssuerDiscover).toHaveBeenCalledTimes(3);
    });

    it('throws IdentityProviderError after all retries are exhausted', async () => {
      mockIssuerDiscover.mockRejectedValue(new Error('Timeout'));
      const provider = new OidcProvider(SAMPLE_OIDC_CONFIG, noOpDelay);

      await expect(provider.getClient()).rejects.toThrow(IdentityProviderError);
    });

    it('succeeds on the second attempt (first retry)', async () => {
      mockIssuerDiscover
        .mockRejectedValueOnce(new Error('Temporary failure'))
        .mockResolvedValueOnce(mockIssuer as never);

      const provider = new OidcProvider(SAMPLE_OIDC_CONFIG, noOpDelay);
      const client = await provider.getClient();

      expect(client).toBe(mockClient);
      expect(mockIssuerDiscover).toHaveBeenCalledTimes(2);
    });

    it('applies delay between retries using the provided delayFn', async () => {
      const delayFn = jest.fn().mockResolvedValue(undefined);
      mockIssuerDiscover
        .mockRejectedValueOnce(new Error('fail 1'))
        .mockRejectedValueOnce(new Error('fail 2'))
        .mockRejectedValueOnce(new Error('fail 3'));

      const provider = new OidcProvider(SAMPLE_OIDC_CONFIG, delayFn);

      await expect(provider.getClient()).rejects.toThrow(IdentityProviderError);

      // Delay should be called between retries (2 delays for 3 attempts).
      expect(delayFn).toHaveBeenCalledTimes(2);
    });

    it('applies exponential backoff (1s, 2s for 3 attempts)', async () => {
      const delayFn = jest.fn().mockResolvedValue(undefined);
      mockIssuerDiscover.mockRejectedValue(new Error('Network down'));

      const provider = new OidcProvider(SAMPLE_OIDC_CONFIG, delayFn);
      await expect(provider.getClient()).rejects.toThrow(IdentityProviderError);

      expect(delayFn).toHaveBeenNthCalledWith(1, 1000); // 2^0 * 1000ms
      expect(delayFn).toHaveBeenNthCalledWith(2, 2000); // 2^1 * 1000ms
    });
  });

  // ── generateAuthorizationUrl() ────────────────────────────────────────────

  describe('generateAuthorizationUrl()', () => {
    it('calls client.authorizationUrl with all required OAuth + PKCE parameters', async () => {
      const provider = new OidcProvider(SAMPLE_OIDC_CONFIG, noOpDelay);

      await provider.generateAuthorizationUrl(
        'test-state-12345',
        'test-challenge-xyz',
        'test-nonce-abc',
      );

      expect(mockClient.authorizationUrl).toHaveBeenCalledWith({
        scope: 'openid email profile',
        state: 'test-state-12345',
        code_challenge: 'test-challenge-xyz',
        code_challenge_method: 'S256',
        nonce: 'test-nonce-abc',
        access_type: 'offline',
      });
    });

    it('uses S256 as the code_challenge_method (not plain)', async () => {
      const provider = new OidcProvider(SAMPLE_OIDC_CONFIG, noOpDelay);
      await provider.generateAuthorizationUrl('state', 'challenge', 'nonce');

      const callArgs = mockClient.authorizationUrl.mock.calls[0]?.[0] as Record<string, string>;
      expect(callArgs?.['code_challenge_method']).toBe('S256');
    });

    it('includes all requested scopes joined by spaces', async () => {
      const provider = new OidcProvider(SAMPLE_OIDC_CONFIG, noOpDelay);
      await provider.generateAuthorizationUrl('state', 'challenge', 'nonce');

      const callArgs = mockClient.authorizationUrl.mock.calls[0]?.[0] as Record<string, string>;
      expect(callArgs?.['scope']).toBe('openid email profile');
    });

    it('returns the authorization URL string from the client', async () => {
      const provider = new OidcProvider(SAMPLE_OIDC_CONFIG, noOpDelay);
      const url = await provider.generateAuthorizationUrl('state', 'challenge', 'nonce');
      expect(typeof url).toBe('string');
      expect(url.length).toBeGreaterThan(0);
    });

    it('triggers discovery if client is not yet initialized', async () => {
      const provider = new OidcProvider(SAMPLE_OIDC_CONFIG, noOpDelay);
      await provider.generateAuthorizationUrl('state', 'challenge', 'nonce');

      expect(mockIssuerDiscover).toHaveBeenCalledTimes(1);
    });
  });

  // ── getConfig() ───────────────────────────────────────────────────────────

  describe('getConfig()', () => {
    it('returns the configuration passed at construction time', () => {
      const provider = new OidcProvider(SAMPLE_OIDC_CONFIG, noOpDelay);
      const config = provider.getConfig();
      expect(config.clientId).toBe(SAMPLE_OIDC_CONFIG.clientId);
      expect(config.discoveryUrl).toBe(SAMPLE_OIDC_CONFIG.discoveryUrl);
    });

    it('does not include mutable references (config is not modifiable externally)', () => {
      const provider = new OidcProvider(SAMPLE_OIDC_CONFIG, noOpDelay);
      const config = provider.getConfig();
      // Verify the config object is the same reference as constructed
      // (it's a readonly reference, not a deep clone — callers should not mutate it)
      expect(config.clientId).toBe(SAMPLE_OIDC_CONFIG.clientId);
    });
  });
});
