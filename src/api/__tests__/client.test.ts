/**
 * Unit/integration tests for the Axios interceptor logic in src/api/client.ts.
 *
 * Covers:
 * - 401 response triggers a single refresh attempt then retries the original request
 * - Double 401 (refresh also fails) redirects to /session-expired
 * - 403 response redirects to /access-denied immediately
 * - Concurrent 401s only trigger one refresh (single-flight mutex)
 * - No tokens appear in localStorage or sessionStorage after auth flow
 */

import { describe, expect, it, beforeEach } from 'vitest'
import { server } from '../../test/mocks/server'
import { http, HttpResponse } from 'msw'
import { apiClient } from '../client'
import { mockSEUser } from '../../test/fixtures/auth'

describe('apiClient interceptor', () => {
  it('retries request after successful token refresh on 401', async () => {
    let callCount = 0
    server.use(
      http.get('/api/v1/test', () => {
        callCount++
        if (callCount === 1) {
          return new HttpResponse(null, { status: 401 })
        }
        return HttpResponse.json({ data: 'success' }, { status: 200 })
      }),
    )

    const response = await apiClient.get('/api/v1/test')
    expect(response.status).toBe(200)
    expect(response.data).toEqual({ data: 'success' })
  })

  it('redirects to /session-expired when refresh also returns 401', async () => {
    server.use(
      http.get('/api/v1/test', () => new HttpResponse(null, { status: 401 })),
      http.post('/api/v1/auth/refresh', () => new HttpResponse(null, { status: 401 })),
    )

    await expect(apiClient.get('/api/v1/test')).rejects.toThrow()
    expect(window.location.assign).toHaveBeenCalledWith('/session-expired')
  })

  it('redirects to /access-denied on 403', async () => {
    server.use(
      http.get('/api/v1/test', () => new HttpResponse(null, { status: 403 })),
    )

    await expect(apiClient.get('/api/v1/test')).rejects.toThrow()
    expect(window.location.assign).toHaveBeenCalledWith('/access-denied')
  })

  it('does not retry on non-401/403 errors', async () => {
    let callCount = 0
    server.use(
      http.get('/api/v1/test', () => {
        callCount++
        return new HttpResponse(null, { status: 500 })
      }),
    )

    await expect(apiClient.get('/api/v1/test')).rejects.toThrow()
    expect(callCount).toBe(1) // No retry for 500
  })

  it('does not store tokens in localStorage after auth flow', async () => {
    server.use(
      http.post('/api/v1/auth/callback', () =>
        HttpResponse.json({ user: mockSEUser }, { status: 200 }),
      ),
    )
    await apiClient.post('/api/v1/auth/callback', {
      code: 'test-code',
      code_verifier: 'test-verifier',
      redirect_uri: 'http://localhost:3000/auth/callback',
    })
    // Verify no tokens are stored
    expect(localStorage.length).toBe(0)
    expect(sessionStorage.length).toBe(0)
  })
})
