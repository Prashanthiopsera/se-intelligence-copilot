/**
 * AccessDenied page — shown when the BFF returns 403 or the user's role
 * does not meet the required role for a route.
 *
 * Displays the user's current role and a generic required role message
 * without exposing internal error details (policy A01).
 */

import { useNavigate } from 'react-router-dom'
import { useAuth } from '../auth/useAuth'

export function AccessDeniedPage() {
  const { user } = useAuth()
  const navigate = useNavigate()

  return (
    <main
      style={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        minHeight: '100vh',
        fontFamily: 'system-ui, sans-serif',
        textAlign: 'center',
        padding: '2rem',
      }}
    >
      <div
        style={{
          maxWidth: '480px',
          width: '100%',
          padding: '2rem',
          border: '1px solid #fca5a5',
          borderRadius: '8px',
          background: '#fef2f2',
        }}
      >
        <h1
          style={{ fontSize: '1.5rem', color: '#dc2626', marginBottom: '0.5rem' }}
          aria-label="Access Denied"
        >
          403 — Access Denied
        </h1>
        <p style={{ color: '#4b5563', marginBottom: '1rem' }}>
          You do not have permission to view this page.
        </p>

        {user && (
          <p
            style={{ color: '#6b7280', fontSize: '0.875rem', marginBottom: '1.5rem' }}
            data-testid="current-role"
          >
            Your current role: <strong>{user.role}</strong>
          </p>
        )}

        <p style={{ color: '#6b7280', fontSize: '0.875rem', marginBottom: '1.5rem' }}>
          If you believe this is a mistake, contact your SE Manager or system
          administrator.
        </p>

        <button
          type="button"
          onClick={() => navigate(-1)}
          style={{
            padding: '0.75rem 1.5rem',
            background: '#6b7280',
            color: '#fff',
            border: 'none',
            borderRadius: '4px',
            cursor: 'pointer',
            marginRight: '0.75rem',
          }}
        >
          Go Back
        </button>

        <a
          href="/"
          style={{
            display: 'inline-block',
            padding: '0.75rem 1.5rem',
            background: '#4285F4',
            color: '#fff',
            textDecoration: 'none',
            borderRadius: '4px',
          }}
        >
          Go to Home
        </a>
      </div>
    </main>
  )
}
