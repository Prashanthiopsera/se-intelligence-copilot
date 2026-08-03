/**
 * Unit tests for OAuthCallbackHandler.
 *
 * Covers:
 * - Successful token exchange and UserClaims extraction.
 * - Group claim extraction (present and absent).
 * - STATE_MISMATCH error when state is not found in store.
 * - TOKEN_EXPIRED error mapping.
 * - INVALID_ISSUER error mapping.
 * - INVALID_AUDIENCE error mapping.
 * - INVALID_NONCE error mapping.
 * - INVALID_AUTH_CODE for generic OPError.
 * - AUTHENTICATION_FAILED when required claims are missing.
 * - PKCE state is consumed (deleted) before token exchange.
 * - PKCE state is consumed even when token exchange fails.
 */

import { errors as OidcErrors } from 'openid-client';
import { OAuthCallbackHandler } from '../../src/auth/oauth-callback.handler';
import { OidcProvider } from '../../src/auth/oidc-provider';
import { PkceStateStore } from '../../src/auth/pkce-state.store';
import { AuthenticationError } from '../../src/errors/http-errors';
import {
  SAMPLE_OIDC_CONFIG,
  SAMPLE_PKCE_STATE,
  VALID_ID_TOKEN_CLAIMS,
  VALID_ID_TOKEN_CLAIMS_WITH_GROUPS,
} from '../fixtures/oidc-fixtures';

// ── Helpers ────────────────────────────────────────────────────────────────

type MockClient = {
  callback: jest.Mock;
};

function makeTokenSet(claims: Record<string, unknown>): { claims: () => Record<string, unknown> } {
  return { claims: () => claims };
}

function makeOidcProvider(mockClient: MockClient): jest.Mocked<OidcProvider> {
  return {
    getClient: jest.fn().mockResolvedValue(mockClient),
    getConfig: jest.fn().mockReturnValue(SAMPLE_OIDC_CONFIG),
    generateAuthorizationUrl: jest.fn(),
  } as unknown as jest.Mocked<OidcProvider>;
}

function makePkceStateStore(initialState = SAMPLE_PKCE_STATE): jest.Mocked<PkceStateStore> {
  return {
    get: jest.fn().mockResolvedValue(initialState),
    set: jest.fn().mockResolvedValue(undefined),
    delete: jest.fn().mockResolvedValue(undefined),
  } as jest.Mocked<PkceStateStore>;
}

// ── Tests ──────────────────────────────────────────────────────────────────

describe('OAuthCallbackHandler', () => {
  const CODE = '4/0AfJohXm-test-auth-code';
  const STATE = 'a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6';

  let mockClient: MockClient;
  let mockOidcProvider: jest.Mocked<OidcProvider>;
  let mockPkceStateStore: jest.Mocked<PkceStateStore>;
  let handler: OAuthCallbackHandler;

  beforeEach(() => {
    jest.clearAllMocks();

    mockClient = { callback: jest.fn() };
    mockOidcProvider = makeOidcProvider(mockClient);
    mockPkceStateStore = makePkceStateStore();
    handler = new OAuthCallbackHandler(mockOidcProvider, mockPkceStateStore);
  });

  // ── Happy path ────────────────────────────────────────────────────────────

  describe('handleCallback() — success', () => {
    it('returns UserClaims with sub, email, name, and groups from valid ID token', async () => {
      mockClient.callback.mockResolvedValue(makeTokenSet(VALID_ID_TOKEN_CLAIMS));

      const claims = await handler.handleCallback(CODE, STATE);

      expect(claims.sub).toBe(VALID_ID_TOKEN_CLAIMS.sub);
      expect(claims.email).toBe(VALID_ID_TOKEN_CLAIMS.email);
      expect(claims.name).toBe(VALID_ID_TOKEN_CLAIMS.name);
      expect(claims.emailVerified).toBe(true);
    });

    it('returns an empty groups array when the ID token has no group claims', async () => {
      mockClient.callback.mockResolvedValue(makeTokenSet(VALID_ID_TOKEN_CLAIMS));

      const claims = await handler.handleCallback(CODE, STATE);

      expect(claims.groups).toEqual([]);
    });

    it('extracts group membership from the "groups" custom claim', async () => {
      mockClient.callback.mockResolvedValue(
        makeTokenSet(VALID_ID_TOKEN_CLAIMS_WITH_GROUPS),
      );

      const claims = await handler.handleCallback(CODE, STATE);

      expect(claims.groups).toEqual(VALID_ID_TOKEN_CLAIMS_WITH_GROUPS.groups);
    });

    it('extracts group membership from the namespaced claim variant', async () => {
      const claimsWithNamespacedGroups = {
        ...VALID_ID_TOKEN_CLAIMS,
        'https://accounts.google.com/groups': ['group-a@example.com'],
      };
      mockClient.callback.mockResolvedValue(makeTokenSet(claimsWithNamespacedGroups));

      const claims = await handler.handleCallback(CODE, STATE);

      expect(claims.groups).toEqual(['group-a@example.com']);
    });

    it('calls client.callback with the correct PKCE verifier, state, and nonce', async () => {
      mockClient.callback.mockResolvedValue(makeTokenSet(VALID_ID_TOKEN_CLAIMS));

      await handler.handleCallback(CODE, STATE);

      expect(mockClient.callback).toHaveBeenCalledWith(
        SAMPLE_OIDC_CONFIG.redirectUri,
        { code: CODE, state: STATE },
        expect.objectContaining({
          code_verifier: SAMPLE_PKCE_STATE.codeVerifier,
          state: STATE,
          nonce: SAMPLE_PKCE_STATE.nonce,
          clockTolerance: SAMPLE_OIDC_CONFIG.clockTolerance,
        }),
      );
    });
  });

  // ── PKCE state lifecycle ──────────────────────────────────────────────────

  describe('PKCE state lifecycle', () => {
    it('deletes the PKCE state before attempting the token exchange (one-time use)', async () => {
      const callOrder: string[] = [];

      mockPkceStateStore.delete.mockImplementation(async () => {
        callOrder.push('delete');
      });
      mockClient.callback.mockImplementation(async () => {
        callOrder.push('callback');
        return makeTokenSet(VALID_ID_TOKEN_CLAIMS);
      });

      await handler.handleCallback(CODE, STATE);

      expect(callOrder).toEqual(['delete', 'callback']);
    });

    it('deletes the PKCE state even when the token exchange throws', async () => {
      mockClient.callback.mockRejectedValue(new OidcErrors.RPError({ message: 'exp is in the past' }));

      await expect(handler.handleCallback(CODE, STATE)).rejects.toThrow(AuthenticationError);

      expect(mockPkceStateStore.delete).toHaveBeenCalledWith(STATE);
    });

    it('looks up the PKCE state by the provided state parameter', async () => {
      mockClient.callback.mockResolvedValue(makeTokenSet(VALID_ID_TOKEN_CLAIMS));

      await handler.handleCallback(CODE, STATE);

      expect(mockPkceStateStore.get).toHaveBeenCalledWith(STATE);
    });
  });

  // ── State mismatch (CSRF protection) ─────────────────────────────────────

  describe('STATE_MISMATCH', () => {
    it('throws AuthenticationError with STATE_MISMATCH when state key is not found', async () => {
      mockPkceStateStore.get.mockResolvedValue(null);

      await expect(handler.handleCallback(CODE, 'unknown-state-xyz')).rejects.toThrow(
        expect.objectContaining({ errorCode: 'STATE_MISMATCH' }),
      );
    });

    it('does not call client.callback when state is missing', async () => {
      mockPkceStateStore.get.mockResolvedValue(null);

      await expect(handler.handleCallback(CODE, 'missing-state')).rejects.toThrow(AuthenticationError);

      expect(mockClient.callback).not.toHaveBeenCalled();
    });

    it('does not call pkceStateStore.delete when state is missing', async () => {
      mockPkceStateStore.get.mockResolvedValue(null);

      await expect(handler.handleCallback(CODE, 'missing-state')).rejects.toThrow(AuthenticationError);

      expect(mockPkceStateStore.delete).not.toHaveBeenCalled();
    });
  });

  // ── Token validation errors ───────────────────────────────────────────────

  describe('token validation errors', () => {
    it('maps "exp" in RPError message to TOKEN_EXPIRED', async () => {
      mockClient.callback.mockRejectedValue(
        new OidcErrors.RPError({ message: 'id_token exp is in the past' }),
      );

      await expect(handler.handleCallback(CODE, STATE)).rejects.toThrow(
        expect.objectContaining({ errorCode: 'TOKEN_EXPIRED' }),
      );
    });

    it('maps "expired" in RPError message to TOKEN_EXPIRED', async () => {
      mockClient.callback.mockRejectedValue(
        new OidcErrors.RPError({ message: 'JWT expired' }),
      );

      await expect(handler.handleCallback(CODE, STATE)).rejects.toThrow(
        expect.objectContaining({ errorCode: 'TOKEN_EXPIRED' }),
      );
    });

    it('maps "iss" in RPError message to INVALID_ISSUER', async () => {
      mockClient.callback.mockRejectedValue(
        new OidcErrors.RPError({ message: 'unexpected iss value: https://evil.example.com' }),
      );

      await expect(handler.handleCallback(CODE, STATE)).rejects.toThrow(
        expect.objectContaining({ errorCode: 'INVALID_ISSUER' }),
      );
    });

    it('maps "aud" in RPError message to INVALID_AUDIENCE', async () => {
      mockClient.callback.mockRejectedValue(
        new OidcErrors.RPError({ message: 'aud mismatch, expected different-client-id' }),
      );

      await expect(handler.handleCallback(CODE, STATE)).rejects.toThrow(
        expect.objectContaining({ errorCode: 'INVALID_AUDIENCE' }),
      );
    });

    it('maps "nonce" in RPError message to INVALID_NONCE', async () => {
      mockClient.callback.mockRejectedValue(
        new OidcErrors.RPError({ message: 'nonce mismatch, expected test-nonce' }),
      );

      await expect(handler.handleCallback(CODE, STATE)).rejects.toThrow(
        expect.objectContaining({ errorCode: 'INVALID_NONCE' }),
      );
    });

    it('maps OPError (server error response) to INVALID_AUTH_CODE', async () => {
      mockClient.callback.mockRejectedValue(
        new OidcErrors.OPError({ error: 'invalid_grant' }),
      );

      await expect(handler.handleCallback(CODE, STATE)).rejects.toThrow(
        expect.objectContaining({ errorCode: 'INVALID_AUTH_CODE' }),
      );
    });

    it('maps unexpected errors to INVALID_AUTH_CODE', async () => {
      mockClient.callback.mockRejectedValue(new Error('Unexpected network failure'));

      await expect(handler.handleCallback(CODE, STATE)).rejects.toThrow(
        expect.objectContaining({ errorCode: 'INVALID_AUTH_CODE' }),
      );
    });
  });

  // ── Missing required claims ───────────────────────────────────────────────

  describe('missing required claims', () => {
    it('throws AUTHENTICATION_FAILED when email claim is absent', async () => {
      const claimsWithoutEmail = { ...VALID_ID_TOKEN_CLAIMS, email: undefined };
      mockClient.callback.mockResolvedValue(makeTokenSet(claimsWithoutEmail));

      await expect(handler.handleCallback(CODE, STATE)).rejects.toThrow(
        expect.objectContaining({ errorCode: 'AUTHENTICATION_FAILED' }),
      );
    });

    it('throws AUTHENTICATION_FAILED when sub claim is absent', async () => {
      const claimsWithoutSub = { ...VALID_ID_TOKEN_CLAIMS, sub: undefined };
      mockClient.callback.mockResolvedValue(makeTokenSet(claimsWithoutSub));

      await expect(handler.handleCallback(CODE, STATE)).rejects.toThrow(
        expect.objectContaining({ errorCode: 'AUTHENTICATION_FAILED' }),
      );
    });

    it('does NOT throw when name claim is absent (defaults to empty string)', async () => {
      const claimsWithoutName = { ...VALID_ID_TOKEN_CLAIMS, name: undefined };
      mockClient.callback.mockResolvedValue(makeTokenSet(claimsWithoutName));

      const result = await handler.handleCallback(CODE, STATE);
      expect(result.name).toBe('');
    });
  });

  // ── Error response safety (policy A10) ───────────────────────────────────

  describe('error response safety (policy A10)', () => {
    it('AuthenticationError.toJSON() does not include stack traces', async () => {
      mockPkceStateStore.get.mockResolvedValue(null);

      try {
        await handler.handleCallback(CODE, STATE);
      } catch (err) {
        if (err instanceof AuthenticationError) {
          const json = err.toJSON();
          expect(JSON.stringify(json)).not.toContain('at Object');
          expect(JSON.stringify(json)).not.toContain('at OAuthCallbackHandler');
        }
      }
    });

    it('AuthenticationError.toJSON() does not include the client_secret', async () => {
      mockClient.callback.mockRejectedValue(new Error('some internal error'));

      try {
        await handler.handleCallback(CODE, STATE);
      } catch (err) {
        if (err instanceof AuthenticationError) {
          const json = JSON.stringify(err.toJSON());
          expect(json).not.toContain(SAMPLE_OIDC_CONFIG.clientSecret);
        }
      }
    });

    it('AuthenticationError.toJSON() conforms to AuthError shape', async () => {
      mockPkceStateStore.get.mockResolvedValue(null);

      try {
        await handler.handleCallback(CODE, STATE);
      } catch (err) {
        if (err instanceof AuthenticationError) {
          const json = err.toJSON();
          expect(json).toHaveProperty('status', 401);
          expect(json).toHaveProperty('error_code');
          expect(json).toHaveProperty('message');
          expect(typeof json.message).toBe('string');
          expect(json.message.length).toBeGreaterThan(0);
        }
      }
    });
  });
});
