/**
 * User roles as defined by Google Workspace group membership.
 * Server-side enforcement is authoritative (policy A01) — these are
 * used by the SPA for UX convenience only.
 */
export enum UserRole {
  SE = 'SE',
  SE_Manager = 'SE_Manager',
  Pre_Sales_Leader = 'Pre_Sales_Leader',
  Compliance_Officer = 'Compliance_Officer',
  Admin = 'Admin',
}

/**
 * Authenticated user object returned by the BFF from OIDC token claims.
 */
export interface User {
  id: string
  email: string
  displayName: string
  role: UserRole
  avatarUrl: string | null
}

/**
 * Authentication state machine states.
 * - loading: initial mount, checking existing session via GET /api/v1/auth/me
 * - authenticated: valid session cookie present, user object populated
 * - unauthenticated: no valid session, user must log in
 */
export type AuthState = 'loading' | 'authenticated' | 'unauthenticated'

/**
 * Shape of the AuthContext exposed to the component tree.
 */
export interface AuthContextValue {
  user: User | null
  authState: AuthState
  login: () => Promise<void>
  logout: () => Promise<void>
  isAuthorized: (requiredRole: UserRole) => boolean
}
