/**
 * Auth API client — thin wrappers around BFF auth endpoints.
 * All session management is delegated to the BFF which sets httpOnly
 * Secure SameSite cookies.  The SPA never reads or stores tokens.
 *
 * Endpoints:
 *   POST /api/v1/auth/callback  — exchange code + code_verifier for session cookie
 *   POST /api/v1/auth/refresh   — rotate refresh token (cookie-based)
 *   POST /api/v1/auth/logout    — clear session cookie
 *   GET  /api/v1/auth/me        — return current user or 401
 */

import {
  generateCodeChallenge,
  generateCodeVerifier,
  storeCodeVerifier,
} from '../auth/pkce'
import { getOidcConfig as loadOidcConfig } from '../auth/oidc-config'
import type { User } from '../types/auth'
import { apiClient } from './client'

export interface CallbackResponse {
  user: User
}

export interface MeResponse {
  user: User
}

/**
 * Builds the Google OIDC authorization URL with PKCE and redirects the browser.
 * The code_verifier is stored in sessionStorage and consumed by handleCallback().
 */
export async function initiateLogin(): Promise<void> {
  const config = loadOidcConfig()
  const verifier = generateCodeVerifier()
  const challenge = await generateCodeChallenge(verifier)

  storeCodeVerifier(verifier)

  const params = new URLSearchParams({
    response_type: 'code',
    client_id: config.clientId,
    redirect_uri: config.redirectUri,
    scope: config.scopes.join(' '),
    code_challenge: challenge,
    code_challenge_method: 'S256',
  })

  window.location.assign(`${config.authorizationEndpoint}?${params.toString()}`)
}

/**
 * Exchanges the authorization code for a session cookie via the BFF.
 * Called by the /auth/callback page after the OIDC redirect.
 */
export async function handleCallback(
  code: string,
  codeVerifier: string,
): Promise<User> {
  const config = loadOidcConfig()
  const response = await apiClient.post<CallbackResponse>(
    '/api/v1/auth/callback',
    {
      code,
      code_verifier: codeVerifier,
      redirect_uri: config.redirectUri,
    },
  )
  return response.data.user
}

/**
 * Silently refreshes the session using the rotating refresh token stored in the
 * httpOnly cookie.  Returns the refreshed user object.
 */
export async function refreshSession(): Promise<User> {
  const response = await apiClient.post<CallbackResponse>('/api/v1/auth/refresh')
  return response.data.user
}

/**
 * Logs out the current user by clearing the session cookie via the BFF.
 * Triggers an audit log entry on the server.
 */
export async function logoutUser(): Promise<void> {
  await apiClient.post('/api/v1/auth/logout')
}

/**
 * Returns the currently authenticated user or throws if no session exists.
 * Called on SPA mount to hydrate the AuthContext without a full login redirect.
 */
export async function getCurrentUser(): Promise<User | null> {
  try {
    const response = await apiClient.get<MeResponse>('/api/v1/auth/me')
    return response.data.user
  } catch {
    // 401 means no active session — return null, not an error
    return null
  }
}
