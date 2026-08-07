/**
 * ProtectedRoute — wraps feature routes to enforce authentication and optional
 * role-based access control.
 *
 * Behaviour:
 *  - loading:          renders null (spinner could be added here) while session check completes
 *  - unauthenticated:  redirects to /login, preserving the intended path for post-login redirect
 *  - authenticated + insufficient role: renders <AccessDenied />
 *  - authenticated + authorized:        renders children
 *
 * Per policy A01, this is a UX convenience guard only.  The BFF enforces
 * authorization authoritatively on every API request.
 */

import { Navigate, useLocation } from 'react-router-dom'
import type { ReactNode } from 'react'
import { useAuth } from './useAuth'
import type { UserRole } from '../types/auth'
import { storePostLoginRedirect } from './pkce'

interface ProtectedRouteProps {
  children: ReactNode
  /** When specified, the user's role must be >= requiredRole in the hierarchy. */
  requiredRole?: UserRole
}

export function ProtectedRoute({ children, requiredRole }: ProtectedRouteProps) {
  const { authState, isAuthorized } = useAuth()
  const location = useLocation()

  if (authState === 'loading') {
    // Don't redirect yet — session check is still in flight
    return null
  }

  if (authState === 'unauthenticated') {
    // Store the intended route so we can redirect back after login
    storePostLoginRedirect(location.pathname + location.search)
    return <Navigate to="/login" replace state={{ from: location }} />
  }

  // Authenticated but lacks the required role
  if (requiredRole && !isAuthorized(requiredRole)) {
    return <Navigate to="/access-denied" replace />
  }

  return <>{children}</>
}
