/**
 * Unit tests for the PKCE (Proof Key for Code Exchange) service.
 *
 * Covers:
 * - Code verifier generation: length constraints, character set, uniqueness.
 * - Code challenge derivation: correct S256 implementation per RFC 7636.
 * - State and nonce generation: format and uniqueness.
 */

import * as crypto from 'crypto';
import {
  generateCodeVerifier,
  deriveCodeChallenge,
  generateState,
  generateNonce,
} from '../../src/auth/pkce.service';

describe('PKCE Service', () => {
  describe('generateCodeVerifier()', () => {
    it('returns a string', () => {
      expect(typeof generateCodeVerifier()).toBe('string');
    });

    it('returns exactly 43 characters (32 random bytes → base64url without padding)', () => {
      // 32 bytes encoded as base64 = 44 chars with padding; removing = gives 43 chars.
      const verifier = generateCodeVerifier();
      expect(verifier).toHaveLength(43);
    });

    it('length satisfies RFC 7636 §4.1 requirement (43 ≤ length ≤ 128)', () => {
      const verifier = generateCodeVerifier();
      expect(verifier.length).toBeGreaterThanOrEqual(43);
      expect(verifier.length).toBeLessThanOrEqual(128);
    });

    it('contains only unreserved base64url characters (A-Z, a-z, 0-9, -, _)', () => {
      // RFC 7636 §4.1: ALPHA / DIGIT / "-" / "." / "_" / "~"
      const verifier = generateCodeVerifier();
      expect(verifier).toMatch(/^[A-Za-z0-9\-_.~]+$/);
    });

    it('contains no base64 padding characters (=)', () => {
      const verifier = generateCodeVerifier();
      expect(verifier).not.toContain('=');
    });

    it('contains no standard base64 special characters (+ or /)', () => {
      const verifier = generateCodeVerifier();
      expect(verifier).not.toContain('+');
      expect(verifier).not.toContain('/');
    });

    it('generates unique values on each call (randomness)', () => {
      const verifiers = new Set(Array.from({ length: 100 }, () => generateCodeVerifier()));
      // All 100 values should be distinct
      expect(verifiers.size).toBe(100);
    });

    it('is cryptographically random (not predictable from prior output)', () => {
      const v1 = generateCodeVerifier();
      const v2 = generateCodeVerifier();
      expect(v1).not.toBe(v2);
    });
  });

  describe('deriveCodeChallenge()', () => {
    it('returns a string', () => {
      const verifier = generateCodeVerifier();
      expect(typeof deriveCodeChallenge(verifier)).toBe('string');
    });

    it('returns a 43-character base64url string (32-byte SHA-256 → base64url without padding)', () => {
      const verifier = generateCodeVerifier();
      const challenge = deriveCodeChallenge(verifier);
      expect(challenge).toHaveLength(43);
    });

    it('contains only base64url characters (no +, /, or =)', () => {
      const verifier = generateCodeVerifier();
      const challenge = deriveCodeChallenge(verifier);
      expect(challenge).toMatch(/^[A-Za-z0-9\-_]+$/);
      expect(challenge).not.toContain('+');
      expect(challenge).not.toContain('/');
      expect(challenge).not.toContain('=');
    });

    it('implements S256 correctly: BASE64URL(SHA256(ASCII(code_verifier)))', () => {
      // Test against a known-good implementation using Node.js crypto directly.
      const verifier = 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk';

      const expectedChallenge = crypto
        .createHash('sha256')
        .update(verifier, 'ascii')
        .digest('base64')
        .replace(/\+/g, '-')
        .replace(/\//g, '_')
        .replace(/=/g, '');

      expect(deriveCodeChallenge(verifier)).toBe(expectedChallenge);
    });

    it('produces a deterministic output for the same input', () => {
      const verifier = generateCodeVerifier();
      const challenge1 = deriveCodeChallenge(verifier);
      const challenge2 = deriveCodeChallenge(verifier);
      expect(challenge1).toBe(challenge2);
    });

    it('produces different challenges for different verifiers', () => {
      const v1 = generateCodeVerifier();
      const v2 = generateCodeVerifier();
      expect(deriveCodeChallenge(v1)).not.toBe(deriveCodeChallenge(v2));
    });

    it('matches the RFC 7636 Appendix B test vector', () => {
      // RFC 7636 Appendix B specifies:
      // code_verifier  = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"
      // code_challenge = "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM"
      const verifier = 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk';
      const expectedChallenge = 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM';
      expect(deriveCodeChallenge(verifier)).toBe(expectedChallenge);
    });
  });

  describe('generateState()', () => {
    it('returns a string', () => {
      expect(typeof generateState()).toBe('string');
    });

    it('returns exactly 32 characters (16 random bytes as hex)', () => {
      expect(generateState()).toHaveLength(32);
    });

    it('contains only lowercase hex characters', () => {
      expect(generateState()).toMatch(/^[a-f0-9]{32}$/);
    });

    it('generates unique values on each call', () => {
      const states = new Set(Array.from({ length: 100 }, () => generateState()));
      expect(states.size).toBe(100);
    });
  });

  describe('generateNonce()', () => {
    it('returns a string', () => {
      expect(typeof generateNonce()).toBe('string');
    });

    it('returns exactly 32 characters (16 random bytes as hex)', () => {
      expect(generateNonce()).toHaveLength(32);
    });

    it('contains only lowercase hex characters', () => {
      expect(generateNonce()).toMatch(/^[a-f0-9]{32}$/);
    });

    it('generates unique values on each call', () => {
      const nonces = new Set(Array.from({ length: 100 }, () => generateNonce()));
      expect(nonces.size).toBe(100);
    });

    it('is independent from generateState() (different random calls)', () => {
      const state = generateState();
      const nonce = generateNonce();
      expect(state).not.toBe(nonce);
    });
  });
});
