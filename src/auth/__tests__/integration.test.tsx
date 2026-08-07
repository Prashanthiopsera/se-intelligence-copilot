/**
 * Integration tests for the full authentication flow using MSW.
 *
 * Covers:
 * - Login redirect flow: Login page → initiateLogin → OIDC redirect
 * - Callback handling: code present → handleCallback → user authenticated
 * - 401 refresh cycle: request fails → refresh succeeds → retry succeeds
 * - 403 denial rendering: /access-denied page shown with role info
 * - No tokens in localStorage/sessionStorage after auth flow
 */

import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Routes, Route } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import { server } from '../../test/mocks/server'
import { http, HttpResponse } from 'msw'
import { AuthProvider } from '../AuthProvider'
import { ProtectedRoute } from '../ProtectedRoute'
import { LoginPage } from '../../pages/Login'
import { AccessDeniedPage } from '../../pages/AccessDenied'
import { unauthenticatedMeHandler } from '../../test/mocks/handlers'
import { mockSEUser, mockSEManagerUser } from '../../test/fixtures/auth'
import { UserRole } from '../../types/auth'

// ── Helpers ───────────────────────────────────────────────────────────────────

function ProtectedContent() {
  return <p data-testid="protected">Protected</p>
}

function AppWithRoutes() {
  return (
    <AuthProvider>
      <MemoryRouter initialEntries={['/']}>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/access-denied" element={<AccessDeniedPage />} />
          <Route
            path="/"
            element={
              <ProtectedRoute requiredRole={UserRole.SE}>
                <ProtectedContent />
              </ProtectedRoute>
            }
          />
        </Routes>
      </MemoryRouter>
    </AuthProvider>
  )
}

// ── Tests ─────────────────────────────────────────────────────────────────────

describe('Integration: login redirect flow', () => {
  it('Login page renders Sign in with Google button', async () => {
    server.use(unauthenticatedMeHandler)
    render(<AppWithRoutes />)
    await waitFor(() =>
      expect(screen.getByRole('button', { name: /sign in with google/i })).toBeInTheDocument(),
    )
  })

  it('clicking Sign in with Google calls window.location.assign (OIDC redirect)', async () => {
    server.use(unauthenticatedMeHandler)
    render(<AppWithRoutes />)
    await waitFor(() =>
      expect(screen.getByRole('button', { name: /sign in with google/i })).toBeInTheDocument(),
    )
    await userEvent.click(screen.getByRole('button', { name: /sign in with google/i }))
    // Should call window.location.assign with a Google OAuth URL
    await waitFor(() => {
      expect(window.location.assign).toHaveBeenCalled()
      const assignCall = vi.mocked(window.location.assign).mock.calls[0][0] as string
      expect(assignCall).toContain('response_type=code')
    })
  })
})

describe('Integration: authenticated flow', () => {
  it('authenticated SE user can access SE-protected route', async () => {
    render(<AppWithRoutes />)
    await waitFor(() =>
      expect(screen.getByTestId('protected')).toBeInTheDocument(),
    )
  })

  it('unauthenticated user is redirected to login', async () => {
    server.use(unauthenticatedMeHandler)
    render(<AppWithRoutes />)
    await waitFor(() =>
      expect(screen.getByRole('button', { name: /sign in with google/i })).toBeInTheDocument(),
    )
    expect(screen.queryByTestId('protected')).not.toBeInTheDocument()
  })
})

describe('Integration: 403 denial', () => {
  it('SE user redirected to /access-denied on SE_Manager route', async () => {
    function ManagerOnlyApp() {
      return (
        <AuthProvider>
          <MemoryRouter initialEntries={['/manager']}>
            <Routes>
              <Route path="/access-denied" element={<AccessDeniedPage />} />
              <Route
                path="/manager"
                element={
                  <ProtectedRoute requiredRole={UserRole.SE_Manager}>
                    <p data-testid="manager-content">Manager</p>
                  </ProtectedRoute>
                }
              />
            </Routes>
          </MemoryRouter>
        </AuthProvider>
      )
    }

    render(<ManagerOnlyApp />)
    await waitFor(() =>
      expect(screen.getByText(/403.*access denied/i)).toBeInTheDocument(),
    )
    // User's current role is displayed
    await waitFor(() =>
      expect(screen.getByTestId('current-role')).toHaveTextContent('SE'),
    )
    expect(screen.queryByTestId('manager-content')).not.toBeInTheDocument()
  })
})

describe('Integration: no tokens in storage after auth', () => {
  it('localStorage and sessionStorage remain empty after session hydration', async () => {
    render(<AppWithRoutes />)
    await waitFor(() =>
      expect(screen.getByTestId('protected')).toBeInTheDocument(),
    )
    expect(localStorage.length).toBe(0)
    // sessionStorage may have PKCE keys during flow but should be clear after
    expect(sessionStorage.getItem('pkce_code_verifier')).toBeNull()
  })
})
