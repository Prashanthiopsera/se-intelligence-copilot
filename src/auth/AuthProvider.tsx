/**
 * AuthProvider — React context that drives the SPA authentication state machine.
 *
 * State transitions:
 *   loading → authenticated   (getCurrentUser() succeeds on mount)
 *   loading → unauthenticated (getCurrentUser() returns null on mount)
 *   authenticated → unauthenticated (logout() completes)
 *   unauthenticated → authenticated (handleCallback() completes in AuthCallback page)
 *
 * The provider owns no token state — session management is delegated entirely to
 * the BFF via httpOnly Secure SameSite cookies.  Tokens never appear in the SPA.
 */

import {
  createContext,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { getCurrentUser, initiateLogin, logoutUser } from '../api/auth-client'
import type { AuthContextValue, AuthState, User } from '../types/auth'
import { UserRole } from '../types/auth'
import { consumePostLoginRedirect } from './pkce'

export const AuthContext = createContext<AuthContextValue | null>(null)

// Role hierarchy for authorization checks — higher roles include lower ones.
const ROLE_HIERARCHY: Record<UserRole, number> = {
  [UserRole.SE]: 1,
  [UserRole.SE_Manager]: 2,
  [UserRole.Pre_Sales_Leader]: 3,
  [UserRole.Compliance_Officer]: 3,
  [UserRole.Admin]: 4,
}

interface AuthProviderProps {
  children: ReactNode
}

export function AuthProvider({ children }: AuthProviderProps) {
  const [user, setUser] = useState<User | null>(null)
  const [authState, setAuthState] = useState<AuthState>('loading')
  // Track whether the initial session check has been attempted to avoid double-fetching.
  const sessionChecked = useRef(false)

  // On mount, attempt to hydrate from an existing session cookie.
  useEffect(() => {
    if (sessionChecked.current) return
    sessionChecked.current = true

    let cancelled = false

    getCurrentUser()
      .then((currentUser) => {
        if (cancelled) return
        if (currentUser) {
          setUser(currentUser)
          setAuthState('authenticated')
        } else {
          setAuthState('unauthenticated')
        }
      })
      .catch(() => {
        if (!cancelled) setAuthState('unauthenticated')
      })

    return () => {
      cancelled = true
    }
  }, [])

  const login = useCallback(async () => {
    await initiateLogin()
  }, [])

  const logout = useCallback(async () => {
    try {
      await logoutUser()
    } finally {
      setUser(null)
      setAuthState('unauthenticated')
      window.location.assign('/login')
    }
  }, [])

  const isAuthorized = useCallback(
    (requiredRole: UserRole): boolean => {
      if (!user) return false
      // Client-side check is UX convenience only (policy A01 — server enforces).
      return ROLE_HIERARCHY[user.role] >= ROLE_HIERARCHY[requiredRole]
    },
    [user],
  )

  /**
   * Called by AuthCallback page after successful code exchange.
   * Updates context state and navigates to the originally requested route.
   */
  const completeLogin = useCallback((authenticatedUser: User) => {
    setUser(authenticatedUser)
    setAuthState('authenticated')
    const redirect = consumePostLoginRedirect()
    window.location.assign(redirect)
  }, [])

  const value = useMemo<AuthContextValue>(
    () => ({ user, authState, login, logout, isAuthorized }),
    [user, authState, login, logout, isAuthorized],
  )

  return (
    <AuthContext.Provider value={value}>
      {children}
    </AuthContext.Provider>
  )
}

// Export completeLogin separately so AuthCallback can import it without
// pulling in the entire provider (avoids circular deps in tests).
export { type AuthContextValue }
