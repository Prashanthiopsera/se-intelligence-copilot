/**
 * MSW request handlers for BFF auth endpoints.
 *
 * Handlers simulate the BFF contract:
 *   POST /api/v1/auth/callback  — code exchange, returns SE user
 *   POST /api/v1/auth/refresh   — token refresh, returns SE user
 *   POST /api/v1/auth/logout    — 204 no content
 *   GET  /api/v1/auth/me        — returns SE user (authenticated by default)
 *
 * Tests can override individual handlers via server.use() for specific scenarios.
 */

import { http, HttpResponse } from 'msw'
import { mockSEUser } from '../fixtures/auth'

export const handlers = [
  // POST /api/v1/auth/callback — exchange authorization code for session cookie
  http.post('/api/v1/auth/callback', () => {
    return HttpResponse.json({ user: mockSEUser }, { status: 200 })
  }),

  // POST /api/v1/auth/refresh — rotate refresh token
  http.post('/api/v1/auth/refresh', () => {
    return HttpResponse.json({ user: mockSEUser }, { status: 200 })
  }),

  // POST /api/v1/auth/logout — clear session cookie
  http.post('/api/v1/auth/logout', () => {
    return new HttpResponse(null, { status: 204 })
  }),

  // GET /api/v1/auth/me — return current authenticated user
  http.get('/api/v1/auth/me', () => {
    return HttpResponse.json({ user: mockSEUser }, { status: 200 })
  }),
]

/** Handler variant: unauthenticated /me (401) */
export const unauthenticatedMeHandler = http.get('/api/v1/auth/me', () => {
  return new HttpResponse(null, { status: 401 })
})

/** Handler variant: failed refresh (401) */
export const failedRefreshHandler = http.post('/api/v1/auth/refresh', () => {
  return new HttpResponse(null, { status: 401 })
})

/** Handler variant: 403 on any request */
export const forbiddenHandler = http.get('/api/v1/auth/me', () => {
  return new HttpResponse(null, { status: 403 })
})
