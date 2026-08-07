/**
 * Unit tests for ProtectedRoute component.
 *
 * Covers all combinations:
 * - loading state → renders null (no redirect, no children)
 * - unauthenticated → redirects to /login
 * - authenticated, no requiredRole → renders children
 * - authenticated, matching role → renders children
 * - authenticated, insufficient role → redirects to /access-denied
 */

import { render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Routes, Route } from 'react-router-dom'
import { describe, expect, it, beforeEach } from 'vitest'
import { ProtectedRoute } from '../ProtectedRoute'
import { AuthProvider } from '../AuthProvider'
import { UserRole } from '../../types/auth'
import { server } from '../../test/mocks/server'
import {
  unauthenticatedMeHandler,
  failedRefreshHandler,
} from '../../test/mocks/handlers'
import { http, HttpResponse } from 'msw'
import { mockSEManagerUser, mockSEUser } from '../../test/fixtures/auth'

function ProtectedPage() {
  return <p data-testid="protected-content">Protected Content</p>
}

function LoginPage() {
  return <p data-testid="login-page">Login</p>
}

function AccessDeniedPage() {
  return <p data-testid="access-denied-page">Access Denied</p>
}

function renderWithRoute(requiredRole?: UserRole) {
  return render(
    <AuthProvider>
      <MemoryRouter initialEntries={['/protected']}>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/access-denied" element={<AccessDeniedPage />} />
          <Route
            path="/protected"
            element={
              <ProtectedRoute requiredRole={requiredRole}>
                <ProtectedPage />
              </ProtectedRoute>
            }
          />
        </Routes>
      </MemoryRouter>
    </AuthProvider>,
  )
}

describe('ProtectedRoute', () => {
  it('renders nothing during loading state', () => {
    // Delay the /me response so we stay in loading state
    server.use(
      http.get('/api/v1/auth/me', async () => {
        await new Promise((r) => setTimeout(r, 200))
        return HttpResponse.json({ user: mockSEUser }, { status: 200 })
      }),
    )
    const { container } = renderWithRoute()
    // During loading, ProtectedRoute returns null
    expect(container.firstChild).toBeNull()
  })

  it('redirects to /login when unauthenticated', async () => {
    server.use(unauthenticatedMeHandler)
    renderWithRoute()
    await waitFor(() =>
      expect(screen.getByTestId('login-page')).toBeInTheDocument(),
    )
    expect(screen.queryByTestId('protected-content')).not.toBeInTheDocument()
  })

  it('renders children when authenticated and no requiredRole', async () => {
    renderWithRoute()
    await waitFor(() =>
      expect(screen.getByTestId('protected-content')).toBeInTheDocument(),
    )
  })

  it('renders children when user role meets required role', async () => {
    // SE user, SE required — should pass
    renderWithRoute(UserRole.SE)
    await waitFor(() =>
      expect(screen.getByTestId('protected-content')).toBeInTheDocument(),
    )
  })

  it('redirects to /access-denied when SE user tries SE_Manager route', async () => {
    // mockSEUser (SE role) attempts to access a SE_Manager route
    renderWithRoute(UserRole.SE_Manager)
    await waitFor(() =>
      expect(screen.getByTestId('access-denied-page')).toBeInTheDocument(),
    )
    expect(screen.queryByTestId('protected-content')).not.toBeInTheDocument()
  })

  it('renders children when SE_Manager user accesses SE route', async () => {
    // SE_Manager has higher role, should be authorized for SE routes
    server.use(
      http.get('/api/v1/auth/me', () =>
        HttpResponse.json({ user: mockSEManagerUser }, { status: 200 }),
      ),
    )
    renderWithRoute(UserRole.SE)
    await waitFor(() =>
      expect(screen.getByTestId('protected-content')).toBeInTheDocument(),
    )
  })
})
