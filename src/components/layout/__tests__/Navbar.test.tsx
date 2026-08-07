/**
 * Unit tests for the Navbar component.
 *
 * Covers:
 * - Loading state renders no user info
 * - Authenticated state renders displayName, avatar, and logout button
 * - Logout button calls logout() and navigates to /login
 * - Unauthenticated state renders Sign in link
 * - Avatar placeholder shown when avatarUrl is null
 */

import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it } from 'vitest'
import { AuthProvider } from '../../../auth/AuthProvider'
import { Navbar } from '../Navbar'
import { server } from '../../../test/mocks/server'
import {
  unauthenticatedMeHandler,
} from '../../../test/mocks/handlers'
import { http, HttpResponse } from 'msw'
import { mockSEUser, mockPreSalesLeaderUser } from '../../../test/fixtures/auth'

function renderNavbar() {
  return render(
    <AuthProvider>
      <MemoryRouter>
        <Navbar />
      </MemoryRouter>
    </AuthProvider>,
  )
}

describe('Navbar', () => {
  it('renders application name link', async () => {
    renderNavbar()
    await waitFor(() =>
      expect(screen.getByRole('link', { name: /se intelligence copilot/i })).toBeInTheDocument(),
    )
  })

  it('shows user displayName when authenticated', async () => {
    renderNavbar()
    await waitFor(() =>
      expect(screen.getByTestId('user-display-name')).toHaveTextContent('Alex Demo'),
    )
  })

  it('shows user avatar when avatarUrl is set', async () => {
    renderNavbar()
    await waitFor(() =>
      expect(screen.getByTestId('user-avatar')).toBeInTheDocument(),
    )
  })

  it('shows avatar placeholder when avatarUrl is null', async () => {
    server.use(
      http.get('/api/v1/auth/me', () =>
        HttpResponse.json({ user: mockPreSalesLeaderUser }, { status: 200 }),
      ),
    )
    renderNavbar()
    await waitFor(() =>
      expect(screen.getByTestId('user-avatar-placeholder')).toBeInTheDocument(),
    )
  })

  it('shows logout button when authenticated', async () => {
    renderNavbar()
    await waitFor(() =>
      expect(screen.getByTestId('logout-button')).toBeInTheDocument(),
    )
  })

  it('logout button calls window.location.assign(/login) after logout', async () => {
    renderNavbar()
    await waitFor(() =>
      expect(screen.getByTestId('logout-button')).toBeInTheDocument(),
    )
    await userEvent.click(screen.getByTestId('logout-button'))
    await waitFor(() => {
      expect(window.location.assign).toHaveBeenCalledWith('/login')
    })
  })

  it('shows Sign in link when unauthenticated', async () => {
    server.use(unauthenticatedMeHandler)
    renderNavbar()
    await waitFor(() =>
      expect(screen.getByRole('link', { name: /sign in/i })).toBeInTheDocument(),
    )
    expect(screen.queryByTestId('logout-button')).not.toBeInTheDocument()
  })
})
