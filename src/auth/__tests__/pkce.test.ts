/**
 * Unit tests for PKCE utilities.
 *
 * Covers:
 * - generateCodeVerifier() produces a URL-safe base64 string of appropriate length
 * - generateCodeChallenge() returns a different string from the verifier (SHA-256)
 * - storeCodeVerifier / consumeCodeVerifier single-use lifecycle
 * - consumeCodeVerifier removes the value from sessionStorage
 * - consumePostLoginRedirect returns default '/' and removes the item
 */

import { describe, expect, it, beforeEach } from 'vitest'
import {
  generateCodeVerifier,
  generateCodeChallenge,
  storeCodeVerifier,
  consumeCodeVerifier,
  storePostLoginRedirect,
  consumePostLoginRedirect,
} from '../pkce'

describe('PKCE utilities', () => {
  beforeEach(() => {
    sessionStorage.clear()
  })

  it('generateCodeVerifier produces a URL-safe base64 string', () => {
    const verifier = generateCodeVerifier()
    expect(verifier).toMatch(/^[A-Za-z0-9\-_]+$/) // URL-safe base64
    expect(verifier.length).toBeGreaterThanOrEqual(43) // RFC 7636 minimum
  })

  it('generateCodeVerifier produces unique values', () => {
    const a = generateCodeVerifier()
    const b = generateCodeVerifier()
    expect(a).not.toBe(b)
  })

  it('generateCodeChallenge returns a different string from the verifier', async () => {
    const verifier = generateCodeVerifier()
    const challenge = await generateCodeChallenge(verifier)
    expect(challenge).not.toBe(verifier)
    expect(challenge.length).toBeGreaterThan(0)
  })

  it('storeCodeVerifier persists to sessionStorage and consumeCodeVerifier retrieves it once', () => {
    const verifier = 'test-verifier-abc123'
    storeCodeVerifier(verifier)
    expect(sessionStorage.getItem('pkce_code_verifier')).toBe(verifier)

    const retrieved = consumeCodeVerifier()
    expect(retrieved).toBe(verifier)
    // After consuming, it should be gone
    expect(sessionStorage.getItem('pkce_code_verifier')).toBeNull()
  })

  it('consumeCodeVerifier returns null if nothing was stored', () => {
    expect(consumeCodeVerifier()).toBeNull()
  })

  it('consumePostLoginRedirect returns "/" by default', () => {
    expect(consumePostLoginRedirect()).toBe('/')
  })

  it('storePostLoginRedirect + consumePostLoginRedirect round-trips correctly', () => {
    storePostLoginRedirect('/engagements/123')
    expect(consumePostLoginRedirect()).toBe('/engagements/123')
    // Second call returns default
    expect(consumePostLoginRedirect()).toBe('/')
  })
})
