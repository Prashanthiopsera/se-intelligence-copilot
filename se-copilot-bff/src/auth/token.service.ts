import { SignJWT, jwtVerify, errors as joseErrors } from 'jose';
import { createHash, randomUUID } from 'crypto';
import { UserClaims, SessionPayload, TOKEN_TTL } from '../types/auth.types';

/**
 * Loads the signing key(s) from the environment.
 * JWT_SECRET is a comma-separated list of base64 or plain-text keys so that
 * key rotation is non-breaking: the first key is used for signing; all keys
 * are tried during verification.
 */
function loadSigningKeys(): string[] {
  const raw = process.env.JWT_SECRET ?? '';
  const keys = raw
    .split(',')
    .map((k) => k.trim())
    .filter((k) => k.length > 0);
  return keys.length > 0 ? keys : ['default-dev-secret-at-least-32-chars!!'];
}

/**
 * Encodes a string key to the Uint8Array that jose expects for HS256.
 */
function encodeKey(key: string): Uint8Array {
  return new TextEncoder().encode(key);
}

/**
 * Provides JWT signing / verification plus refresh-token generation and hashing.
 *
 * Key rotation:
 *   • The first key in the list is used for *signing* new tokens.
 *   • All keys are tried *in order* during verification; the first match wins.
 *   This means you can add a new key at position 0, redeploy, and existing
 *   tokens signed with the old key will still verify until they expire.
 */
export class TokenService {
  private readonly keys: string[];

  constructor(keys?: string[]) {
    this.keys = keys && keys.length > 0 ? keys : loadSigningKeys();
  }

  // ─── Access-token operations ──────────────────────────────────────────────

  /**
   * Signs a new short-lived access JWT (HS256).
   * @param claims  User identity claims.
   * @param ttl     Token lifetime in seconds (default: 900 = 15 min).
   */
  async signAccessToken(claims: UserClaims, ttl: number = TOKEN_TTL.ACCESS): Promise<string> {
    const now = Math.floor(Date.now() / 1000);
    const signingKey = encodeKey(this.keys[0]);

    return new SignJWT({
      sub: claims.sub,
      email: claims.email,
      name: claims.name,
      roles: claims.roles ?? [],
    })
      .setProtectedHeader({ alg: 'HS256' })
      .setIssuedAt(now)
      .setExpirationTime(now + ttl)
      .sign(signingKey);
  }

  /**
   * Verifies a JWT, trying each key in rotation order.
   * Throws the error from the last attempted key if none succeed.
   */
  async verifyAccessToken(jwt: string): Promise<SessionPayload> {
    let lastError: Error | null = null;

    for (const keyStr of this.keys) {
      try {
        const { payload } = await jwtVerify(jwt, encodeKey(keyStr));
        return payload as unknown as SessionPayload;
      } catch (err) {
        lastError = err as Error;
        // Only continue to the next key for signature errors.
        // Expiry, not-before, etc. are not key-specific.
        if (!isSignatureError(err)) {
          break;
        }
      }
    }

    throw lastError;
  }

  // ─── Refresh-token operations ─────────────────────────────────────────────

  /**
   * Generates a cryptographically random refresh token using crypto.randomUUID().
   */
  generateRefreshToken(): string {
    return randomUUID();
  }

  /**
   * Returns the SHA-256 hex digest of the raw refresh token.
   * Only the hash is stored in Redis; the raw token lives only in the cookie.
   */
  hashRefreshToken(token: string): string {
    return createHash('sha256').update(token).digest('hex');
  }

  /**
   * Constant-time comparison of a raw token against a stored hash.
   */
  verifyRefreshToken(rawToken: string, storedHash: string): boolean {
    const candidateHash = this.hashRefreshToken(rawToken);
    // Use timingSafeEqual to prevent timing attacks
    try {
      const { timingSafeEqual } = require('crypto') as typeof import('crypto');
      const a = Buffer.from(candidateHash, 'hex');
      const b = Buffer.from(storedHash, 'hex');
      if (a.length !== b.length) return false;
      return timingSafeEqual(a, b);
    } catch {
      return candidateHash === storedHash;
    }
  }

  /**
   * Generates a fresh family ID for a new refresh-token lineage.
   */
  generateFamilyId(): string {
    return randomUUID();
  }
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

/**
 * Returns true when the jose error is a signature/algorithm mismatch
 * (i.e., worth retrying with a different key).
 */
export function isSignatureError(err: unknown): boolean {
  return (
    err instanceof joseErrors.JWSSignatureVerificationFailed ||
    err instanceof joseErrors.JWSInvalid
  );
}

/**
 * Returns true when the jose error indicates a genuinely expired token
 * (the access JWT is past its `exp` claim).
 */
export function isExpiredError(err: unknown): boolean {
  return err instanceof joseErrors.JWTExpired;
}

/**
 * Returns true when the JWT is malformed (not a valid JWS compact structure).
 */
export function isMalformedError(err: unknown): boolean {
  return (
    err instanceof joseErrors.JWTInvalid ||
    err instanceof joseErrors.JWSInvalid ||
    err instanceof joseErrors.JOSENotSupported
  );
}
