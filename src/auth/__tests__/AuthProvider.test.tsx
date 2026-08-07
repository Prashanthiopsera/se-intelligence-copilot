/**
 * Unit tests for AuthProvider state machine.
 *
 * Covers:
 * - Initial loading → authenticated transition when session exists
 * - Initial loading → unauthenticated transition when no session
 * - logout() transition: authenticated → unauthenticated
 * - isAuthorized() role hierarchy checks
 */

import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi, beforeEach } from 'vitest'
import { server } from '../../test/mocks/server'
import { unauthenticatedMeHandler } from '../../test/mocks/handlers'
import { AuthProvider } from '../AuthProvider'
import { useAuth } from '../useAuth'

// ── Helper component ──────────────────────────────────────────────────────────

function AuthStateDisplay() {
  const { user, authState, isAuthorized, logout } = useAuth()
  return (
    <div>
      <p data-testid="auth-state">{authState}</p>
      <p data-testid="user-name">{user?.displayName ?? 'none'}</p>
      <p data-testid="user-role">{user?.role ?? 'none'}</p>
      <p data-testid="is-authorized-se">{String(isAuthorized('SE' as never))}</p>
      <button type="button" onClick={logout}>
        Logout
      </button>
    </div>
  )
}

function renderWithAuth() {
  return render(
    <AuthProvider>
      <AuthStateDisplay />
    </AuthProvider>,
  )
}

// ── Tests ─────────────────────────────────────────────────────────────────────

describe('AuthProvider', () => {
  it('starts in loading state', () => {
    renderWithAuth()
    expect(screen.getByTestId('auth-state').textContent).toBe('loading')
  })

  it('transitions to authenticated when GET /me succeeds', async () => {
    renderWithAuth()
    await waitFor(() =>
      expect(screen.getByTestId('auth-state').textContent).toBe('authenticated'),
    )
    expect(screen.getByTestId('user-name').textContent).toBe('Alex Demo')
    expect(screen.getByTestId('user-role').textContent).toBe('SE')
  })

  it('transitions to unauthenticated when GET /me returns 401', async () => {
    server.use(unauthenticatedMeHandler)
    renderWithAuth()
    await waitFor(() =>
      expect(screen.getByTestId('auth-state').textContent).toBe('unauthenticated'),
    )
    expect(screen.getByTestId('user-name').textContent).toBe('none')
  })

  it('transitions to unauthenticated on logout()', async () => {
    renderWithAuth()
    await waitFor(() =>
      expect(screen.getByTestId('auth-state').textContent).toBe('authenticated'),
    )
    await userEvent.click(screen.getByRole('button', { name: /logout/i }))
    await waitFor(() =>
      expect(screen.getByTestId('auth-state').textContent).toBe('unauthenticated'),
    )
    expect(screen.getByTestId('user-name').textContent).toBe('none')
  })

  it('logout() calls window.location.assign(/login)', async () => {
    renderWithAuth()
    await waitFor(() =>
      expect(screen.getByTestId('auth-state').textContent).toBe('authenticated'),
    )
    await userEvent.click(screen.getByRole('button', { name: /logout/i }))
    await waitFor(() => {
      expect(window.location.assign).toHaveBeenCalledWith('/login')
    })
  })

  it('isAuthorized returns true for SE role when user is SE', async () => {
    renderWithAuth()
    await waitFor(() =>
      expect(screen.getByTestId('auth-state').textContent).toBe('authenticated'),
    )
    expect(screen.getByTestId('is-authorized-se').textContent).toBe('true')
  })
})
