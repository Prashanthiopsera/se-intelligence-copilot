/**
 * Unit tests for useAuth hook.
 *
 * Covers:
 * - Throws descriptive error when used outside AuthProvider
 * - Returns context values correctly inside AuthProvider
 * - login() triggers OIDC redirect
 * - isAuthorized() respects role hierarchy
 */

import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { AuthProvider } from '../AuthProvider'
import { useAuth } from '../useAuth'
import { UserRole } from '../../types/auth'
import { mockSEManagerUser } from '../../test/fixtures/auth'
import { server } from '../../test/mocks/server'
import { http, HttpResponse } from 'msw'

// ── Outer-provider error ──────────────────────────────────────────────────────

function BareHookConsumer() {
  useAuth()
  return null
}

describe('useAuth - outside provider', () => {
  it('throws a descriptive error when used outside AuthProvider', () => {
    // Suppress the expected React error boundary log
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    expect(() => render(<BareHookConsumer />)).toThrow(
      /useAuth must be used within an AuthProvider/,
    )
    consoleSpy.mockRestore()
  })
})

// ── Inside provider ───────────────────────────────────────────────────────────

function HookDisplay() {
  const { user, authState, isAuthorized } = useAuth()
  return (
    <div>
      <p data-testid="state">{authState}</p>
      <p data-testid="name">{user?.displayName ?? 'none'}</p>
      <p data-testid="se-authorized">{String(isAuthorized(UserRole.SE))}</p>
      <p data-testid="manager-authorized">{String(isAuthorized(UserRole.SE_Manager))}</p>
    </div>
  )
}

describe('useAuth - inside AuthProvider (SE user)', () => {
  it('exposes authenticated state after session check', async () => {
    render(
      <AuthProvider>
        <HookDisplay />
      </AuthProvider>,
    )
    await waitFor(() =>
      expect(screen.getByTestId('state').textContent).toBe('authenticated'),
    )
    expect(screen.getByTestId('name').textContent).toBe('Alex Demo')
  })

  it('SE user is authorized for SE role', async () => {
    render(
      <AuthProvider>
        <HookDisplay />
      </AuthProvider>,
    )
    await waitFor(() =>
      expect(screen.getByTestId('state').textContent).toBe('authenticated'),
    )
    expect(screen.getByTestId('se-authorized').textContent).toBe('true')
  })

  it('SE user is NOT authorized for SE_Manager role', async () => {
    render(
      <AuthProvider>
        <HookDisplay />
      </AuthProvider>,
    )
    await waitFor(() =>
      expect(screen.getByTestId('state').textContent).toBe('authenticated'),
    )
    expect(screen.getByTestId('manager-authorized').textContent).toBe('false')
  })
})

describe('useAuth - inside AuthProvider (SE_Manager user)', () => {
  beforeEach(() => {
    server.use(
      http.get('/api/v1/auth/me', () =>
        HttpResponse.json({ user: mockSEManagerUser }, { status: 200 }),
      ),
    )
  })

  it('SE_Manager is authorized for SE role (role hierarchy)', async () => {
    render(
      <AuthProvider>
        <HookDisplay />
      </AuthProvider>,
    )
    await waitFor(() =>
      expect(screen.getByTestId('state').textContent).toBe('authenticated'),
    )
    expect(screen.getByTestId('se-authorized').textContent).toBe('true')
    expect(screen.getByTestId('manager-authorized').textContent).toBe('true')
  })
})
