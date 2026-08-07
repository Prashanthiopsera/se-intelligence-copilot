/**
 * AuthCallback — handles the OIDC redirect back from Google.
 *
 * This page is mounted at /auth/callback.  It:
 * 1. Extracts the authorization code and optional state from URL search params.
 * 2. Retrieves the code_verifier stored in sessionStorage by initiateLogin().
 * 3. Calls the BFF to exchange the code for a session cookie.
 * 4. Updates AuthContext and navigates to the originally requested route.
 *
 * Edge case: if the URL contains an error param, or the code_verifier is missing
 * (e.g. user navigated here directly), show a clear error rather than crashing.
 */

import { useEffect, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { handleCallback } from '../api/auth-client'
import { consumeCodeVerifier, consumePostLoginRedirect } from '../auth/pkce'
import { useAuth } from '../auth/useAuth'

type CallbackStatus = 'processing' | 'error'

export function AuthCallbackPage() {
  const [searchParams] = useSearchParams()
  const navigate = useNavigate()
  const { authState } = useAuth()
  const [status, setStatus] = useState<CallbackStatus>('processing')
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const processed = useRef(false)

  useEffect(() => {
    // Prevent double-execution in React StrictMode
    if (processed.current) return
    processed.current = true

    const code = searchParams.get('code')
    const error = searchParams.get('error')
    const errorDescription = searchParams.get('error_description')

    // Google returned an OAuth error
    if (error) {
      setErrorMessage(
        errorDescription
          ? `Authentication error: ${errorDescription}`
          : 'Authentication was cancelled or failed. Please try again.',
      )
      setStatus('error')
      return
    }

    if (!code) {
      setErrorMessage(
        'No authorization code found. Please start the login process again.',
      )
      setStatus('error')
      return
    }

    const codeVerifier = consumeCodeVerifier()
    if (!codeVerifier) {
      setErrorMessage(
        'Login session data was lost. Please start the login process again.',
      )
      setStatus('error')
      return
    }

    handleCallback(code, codeVerifier)
      .then(() => {
        // AuthProvider will detect the new session cookie on next getCurrentUser() call.
        // Navigate to the stored post-login redirect destination.
        const redirect = consumePostLoginRedirect()
        navigate(redirect, { replace: true })
      })
      .catch(() => {
        setErrorMessage(
          'Failed to complete authentication. Please try again.',
        )
        setStatus('error')
      })
  }, [searchParams, navigate])

  if (status === 'error') {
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
        <h1 style={{ color: '#dc2626', marginBottom: '1rem' }}>Authentication Failed</h1>
        <p style={{ color: '#666', marginBottom: '2rem', maxWidth: '400px' }}>
          {errorMessage}
        </p>
        <a
          href="/login"
          style={{
            padding: '0.75rem 1.5rem',
            background: '#4285F4',
            color: '#fff',
            textDecoration: 'none',
            borderRadius: '4px',
          }}
        >
          Try Again
        </a>
      </main>
    )
  }

  return (
    <main
      style={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        minHeight: '100vh',
        fontFamily: 'system-ui, sans-serif',
      }}
    >
      <p aria-live="polite" style={{ color: '#666' }}>
        Completing sign-in…
      </p>
    </main>
  )
}
