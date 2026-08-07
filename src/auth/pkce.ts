/**
 * PKCE (Proof Key for Code Exchange) utilities for OAuth 2.0.
 *
 * The code_verifier is stored in sessionStorage only during the active
 * redirect flow — it is deleted immediately after the callback completes.
 * Tokens themselves are NEVER stored client-side; the BFF manages the
 * httpOnly Secure SameSite session cookie.
 *
 * Security: crypto.getRandomValues provides CSPRNG output per policy A07.
 */

const CODE_VERIFIER_KEY = 'pkce_code_verifier'
const POST_LOGIN_REDIRECT_KEY = 'post_login_redirect'

/**
 * Generates a cryptographically secure random code_verifier (43–128 chars, URL-safe base64).
 */
export function generateCodeVerifier(): string {
  const array = new Uint8Array(32)
  crypto.getRandomValues(array)
  return base64UrlEncode(array)
}

/**
 * Derives code_challenge from code_verifier using S256 method (SHA-256).
 */
export async function generateCodeChallenge(verifier: string): Promise<string> {
  const encoder = new TextEncoder()
  const data = encoder.encode(verifier)
  const digest = await crypto.subtle.digest('SHA-256', data)
  return base64UrlEncode(new Uint8Array(digest))
}

function base64UrlEncode(buffer: Uint8Array): string {
  return btoa(String.fromCharCode(...buffer))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '')
}

/** Persists the code_verifier in sessionStorage for the duration of the OIDC redirect flow. */
export function storeCodeVerifier(verifier: string): void {
  sessionStorage.setItem(CODE_VERIFIER_KEY, verifier)
}

/** Retrieves and removes the code_verifier from sessionStorage (single-use). */
export function consumeCodeVerifier(): string | null {
  const verifier = sessionStorage.getItem(CODE_VERIFIER_KEY)
  sessionStorage.removeItem(CODE_VERIFIER_KEY)
  return verifier
}

/** Stores the intended destination URL so we can redirect after login completes. */
export function storePostLoginRedirect(path: string): void {
  sessionStorage.setItem(POST_LOGIN_REDIRECT_KEY, path)
}

/** Retrieves and removes the post-login redirect path (single-use). */
export function consumePostLoginRedirect(): string {
  const path = sessionStorage.getItem(POST_LOGIN_REDIRECT_KEY) ?? '/'
  sessionStorage.removeItem(POST_LOGIN_REDIRECT_KEY)
  return path
}
