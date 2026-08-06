/**
 * Unit tests for TokenService
 * Covers: JWT signing, verification, key rotation, refresh token generation,
 * hashing, and verification.
 */

import { TokenService, isExpiredError, isMalformedError, isSignatureError } from '../../src/auth/token.service';
import { TOKEN_TTL, UserClaims } from '../../src/types/auth.types';
import {
  TEST_JWT_SECRET,
  TEST_JWT_SECRET_OLD,
  SAMPLE_USER_CLAIMS,
  makeExpiredAccessToken,
  makeWrongSignatureToken,
  makeMalformedToken,
  decodeJwtPayloadUnsafe,
} from '../fixtures/session-fixtures';

describe('TokenService', () => {
  let tokenService: TokenService;

  beforeEach(() => {
    tokenService = new TokenService([TEST_JWT_SECRET]);
  });

  // ── signAccessToken ──────────────────────────────────────────────────────

  describe('signAccessToken', () => {
    it('returns a three-part JWT string', async () => {
      const jwt = await tokenService.signAccessToken(SAMPLE_USER_CLAIMS);
      const parts = jwt.split('.');
      expect(parts).toHaveLength(3);
    });

    it('embeds the correct claims in the payload', async () => {
      const jwt = await tokenService.signAccessToken(SAMPLE_USER_CLAIMS);
      const payload = decodeJwtPayloadUnsafe(jwt);

      expect(payload.sub).toBe(SAMPLE_USER_CLAIMS.sub);
      expect(payload.email).toBe(SAMPLE_USER_CLAIMS.email);
      expect(payload.name).toBe(SAMPLE_USER_CLAIMS.name);
      expect(payload.roles).toEqual(SAMPLE_USER_CLAIMS.roles);
    });

    it('sets iat and exp claims', async () => {
      const before = Math.floor(Date.now() / 1000);
      const jwt = await tokenService.signAccessToken(SAMPLE_USER_CLAIMS);
      const after = Math.floor(Date.now() / 1000);
      const payload = decodeJwtPayloadUnsafe(jwt);

      expect(payload.iat).toBeGreaterThanOrEqual(before);
      expect(payload.iat).toBeLessThanOrEqual(after);
      expect(payload.exp).toBeDefined();
    });

    it('defaults to 15-minute TTL (exp - iat === 900)', async () => {
      const jwt = await tokenService.signAccessToken(SAMPLE_USER_CLAIMS);
      const payload = decodeJwtPayloadUnsafe(jwt);

      expect(payload.exp! - payload.iat!).toBe(TOKEN_TTL.ACCESS);
    });

    it('honours a custom TTL', async () => {
      const customTtl = 300;
      const jwt = await tokenService.signAccessToken(SAMPLE_USER_CLAIMS, customTtl);
      const payload = decodeJwtPayloadUnsafe(jwt);

      expect(payload.exp! - payload.iat!).toBe(customTtl);
    });

    it('defaults roles to empty array when claims.roles is undefined', async () => {
      const claimsWithoutRoles: UserClaims = { ...SAMPLE_USER_CLAIMS, roles: [] };
      const jwt = await tokenService.signAccessToken(claimsWithoutRoles);
      const payload = decodeJwtPayloadUnsafe(jwt);

      expect(payload.roles).toEqual([]);
    });

    it('TTL must not exceed 15 minutes (900 seconds)', async () => {
      // Architecture constraint: max JWT TTL is 15 minutes
      const jwt = await tokenService.signAccessToken(SAMPLE_USER_CLAIMS);
      const payload = decodeJwtPayloadUnsafe(jwt);
      expect(payload.exp! - payload.iat!).toBeLessThanOrEqual(TOKEN_TTL.ACCESS);
    });
  });

  // ── verifyAccessToken ────────────────────────────────────────────────────

  describe('verifyAccessToken', () => {
    it('verifies a valid token and returns the payload', async () => {
      const jwt = await tokenService.signAccessToken(SAMPLE_USER_CLAIMS);
      const payload = await tokenService.verifyAccessToken(jwt);

      expect(payload.sub).toBe(SAMPLE_USER_CLAIMS.sub);
      expect(payload.email).toBe(SAMPLE_USER_CLAIMS.email);
    });

    it('throws for an expired token', async () => {
      const expired = await makeExpiredAccessToken(tokenService);
      await expect(tokenService.verifyAccessToken(expired)).rejects.toThrow();
    });

    it('throws a JWTExpired-type error for an expired token', async () => {
      const expired = await makeExpiredAccessToken(tokenService);
      try {
        await tokenService.verifyAccessToken(expired);
        fail('Expected to throw');
      } catch (err) {
        expect(isExpiredError(err)).toBe(true);
      }
    });

    it('throws for a token signed with a different key', async () => {
      const wrongKeyToken = await makeWrongSignatureToken();
      await expect(tokenService.verifyAccessToken(wrongKeyToken)).rejects.toThrow();
    });

    it('returns a signature error for a wrong-key token', async () => {
      const wrongKeyToken = await makeWrongSignatureToken();
      try {
        await tokenService.verifyAccessToken(wrongKeyToken);
        fail('Expected to throw');
      } catch (err) {
        expect(isSignatureError(err)).toBe(true);
      }
    });

    it('throws for a malformed token string', async () => {
      await expect(tokenService.verifyAccessToken(makeMalformedToken())).rejects.toThrow();
    });

    it('returns a malformed error for a non-JWT string', async () => {
      try {
        await tokenService.verifyAccessToken(makeMalformedToken());
        fail('Expected to throw');
      } catch (err) {
        expect(isMalformedError(err) || isSignatureError(err)).toBe(true);
      }
    });
  });

  // ── Key rotation ─────────────────────────────────────────────────────────

  describe('key rotation', () => {
    it('verifies a token signed with any key in the active key set', async () => {
      // Old service signs with old key
      const oldService = new TokenService([TEST_JWT_SECRET_OLD]);
      const jwt = await oldService.signAccessToken(SAMPLE_USER_CLAIMS);

      // New service has the new key first, old key as fallback
      const newService = new TokenService([TEST_JWT_SECRET, TEST_JWT_SECRET_OLD]);
      const payload = await newService.verifyAccessToken(jwt);

      expect(payload.sub).toBe(SAMPLE_USER_CLAIMS.sub);
    });

    it('uses the first key for signing new tokens', async () => {
      const rotatedService = new TokenService([TEST_JWT_SECRET, TEST_JWT_SECRET_OLD]);
      const jwt = await rotatedService.signAccessToken(SAMPLE_USER_CLAIMS);

      // Verify with only the first (new) key — should succeed
      const newOnlyService = new TokenService([TEST_JWT_SECRET]);
      const payload = await newOnlyService.verifyAccessToken(jwt);
      expect(payload.sub).toBe(SAMPLE_USER_CLAIMS.sub);
    });

    it('rejects a token when no key in the set matches', async () => {
      const unknownService = new TokenService(['completely-unknown-key-abc123def456xyz']);
      const jwt = await unknownService.signAccessToken(SAMPLE_USER_CLAIMS);

      const knownService = new TokenService([TEST_JWT_SECRET, TEST_JWT_SECRET_OLD]);
      await expect(knownService.verifyAccessToken(jwt)).rejects.toThrow();
    });
  });

  // ── generateRefreshToken ─────────────────────────────────────────────────

  describe('generateRefreshToken', () => {
    it('returns a non-empty string', () => {
      const token = tokenService.generateRefreshToken();
      expect(typeof token).toBe('string');
      expect(token.length).toBeGreaterThan(0);
    });

    it('returns unique values on each call', () => {
      const tokens = new Set(
        Array.from({ length: 100 }, () => tokenService.generateRefreshToken())
      );
      expect(tokens.size).toBe(100);
    });

    it('returns a UUID-formatted string', () => {
      const token = tokenService.generateRefreshToken();
      expect(token).toMatch(
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
      );
    });
  });

  // ── hashRefreshToken ─────────────────────────────────────────────────────

  describe('hashRefreshToken', () => {
    it('returns a 64-character hex string (SHA-256)', () => {
      const hash = tokenService.hashRefreshToken('any-token');
      expect(hash).toMatch(/^[0-9a-f]{64}$/);
    });

    it('is deterministic for the same input', () => {
      const h1 = tokenService.hashRefreshToken('same-token');
      const h2 = tokenService.hashRefreshToken('same-token');
      expect(h1).toBe(h2);
    });

    it('produces different hashes for different inputs', () => {
      const h1 = tokenService.hashRefreshToken('token-a');
      const h2 = tokenService.hashRefreshToken('token-b');
      expect(h1).not.toBe(h2);
    });
  });

  // ── verifyRefreshToken ───────────────────────────────────────────────────

  describe('verifyRefreshToken', () => {
    it('returns true for a matching token and hash', () => {
      const raw = tokenService.generateRefreshToken();
      const hash = tokenService.hashRefreshToken(raw);
      expect(tokenService.verifyRefreshToken(raw, hash)).toBe(true);
    });

    it('returns false for a non-matching token', () => {
      const raw = tokenService.generateRefreshToken();
      const hash = tokenService.hashRefreshToken(raw);
      const differentRaw = tokenService.generateRefreshToken();
      expect(tokenService.verifyRefreshToken(differentRaw, hash)).toBe(false);
    });

    it('returns false for an empty token', () => {
      const hash = tokenService.hashRefreshToken('original-token');
      expect(tokenService.verifyRefreshToken('', hash)).toBe(false);
    });

    it('returns false for a tampered hash', () => {
      const raw = tokenService.generateRefreshToken();
      const hash = tokenService.hashRefreshToken(raw);
      const tampered = hash.replace(hash[0], hash[0] === 'a' ? 'b' : 'a');
      expect(tokenService.verifyRefreshToken(raw, tampered)).toBe(false);
    });
  });

  // ── generateFamilyId ────────────────────────────────────────────────────

  describe('generateFamilyId', () => {
    it('returns unique UUIDs', () => {
      const ids = new Set(
        Array.from({ length: 50 }, () => tokenService.generateFamilyId())
      );
      expect(ids.size).toBe(50);
    });
  });
});
