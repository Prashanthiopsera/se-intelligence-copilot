/**
 * Navbar — top navigation bar for the SE Intelligence Copilot SPA.
 *
 * When authenticated, displays:
 *   - Application name / home link
 *   - Authenticated user's displayName and avatar (from OIDC claims)
 *   - Functional logout button that calls BFF POST /api/v1/auth/logout
 *
 * When unauthenticated, renders a minimal header with a sign-in link.
 */

import { useCallback, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../../auth/useAuth'

export function Navbar() {
  const { user, authState, logout } = useAuth()
  const [isLoggingOut, setIsLoggingOut] = useState(false)

  const handleLogout = useCallback(async () => {
    setIsLoggingOut(true)
    try {
      await logout()
    } finally {
      setIsLoggingOut(false)
    }
  }, [logout])

  return (
    <nav
      aria-label="Main navigation"
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        padding: '0.75rem 1.5rem',
        background: '#1a1a2e',
        color: '#fff',
        boxShadow: '0 1px 4px rgba(0,0,0,0.2)',
      }}
    >
      <Link
        to="/"
        style={{ color: '#fff', textDecoration: 'none', fontWeight: 600, fontSize: '1rem' }}
      >
        SE Intelligence Copilot
      </Link>

      <div style={{ display: 'flex', alignItems: 'center', gap: '1rem' }}>
        {authState === 'authenticated' && user ? (
          <>
            {/* User avatar */}
            {user.avatarUrl ? (
              <img
                src={user.avatarUrl}
                alt={`${user.displayName} avatar`}
                data-testid="user-avatar"
                style={{
                  width: '32px',
                  height: '32px',
                  borderRadius: '50%',
                  objectFit: 'cover',
                }}
              />
            ) : (
              <div
                data-testid="user-avatar-placeholder"
                aria-hidden="true"
                style={{
                  width: '32px',
                  height: '32px',
                  borderRadius: '50%',
                  background: '#4285F4',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontSize: '0.875rem',
                  fontWeight: 600,
                  color: '#fff',
                }}
              >
                {user.displayName.charAt(0).toUpperCase()}
              </div>
            )}

            {/* Display name */}
            <span
              data-testid="user-display-name"
              style={{ fontSize: '0.875rem', color: '#e0e0e0' }}
            >
              {user.displayName}
            </span>

            {/* Logout */}
            <button
              type="button"
              onClick={handleLogout}
              disabled={isLoggingOut}
              data-testid="logout-button"
              aria-busy={isLoggingOut}
              style={{
                padding: '0.4rem 0.9rem',
                background: 'transparent',
                border: '1px solid #e0e0e0',
                borderRadius: '4px',
                color: '#e0e0e0',
                cursor: isLoggingOut ? 'not-allowed' : 'pointer',
                fontSize: '0.875rem',
                opacity: isLoggingOut ? 0.6 : 1,
              }}
            >
              {isLoggingOut ? 'Signing out…' : 'Sign out'}
            </button>
          </>
        ) : authState === 'unauthenticated' ? (
          <Link
            to="/login"
            style={{
              padding: '0.4rem 0.9rem',
              background: '#4285F4',
              color: '#fff',
              textDecoration: 'none',
              borderRadius: '4px',
              fontSize: '0.875rem',
            }}
          >
            Sign in
          </Link>
        ) : null /* loading state — render nothing */}
      </div>
    </nav>
  )
}
