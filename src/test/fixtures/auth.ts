/**
 * Mock user objects for authentication tests.
 *
 * These fixtures represent realistic but non-PII user data for:
 *   - SE role (standard solution engineer)
 *   - SE_Manager role (team manager)
 *   - Unauthenticated state (null user)
 *
 * Acceptance criterion: tokens must NOT appear in localStorage or
 * sessionStorage after authentication — these fixtures represent the
 * hydrated user object only, not any underlying token.
 */

import type { User } from '../../types/auth'
import { UserRole } from '../../types/auth'

export const mockSEUser: User = {
  id: 'user-001',
  email: 'alex.demo@workspace.example.com',
  displayName: 'Alex Demo',
  role: UserRole.SE,
  avatarUrl: 'https://lh3.googleusercontent.com/a/example-se-avatar',
}

export const mockSEManagerUser: User = {
  id: 'user-002',
  email: 'morgan.lead@workspace.example.com',
  displayName: 'Morgan Lead',
  role: UserRole.SE_Manager,
  avatarUrl: 'https://lh3.googleusercontent.com/a/example-manager-avatar',
}

export const mockPreSalesLeaderUser: User = {
  id: 'user-003',
  email: 'jordan.vp@workspace.example.com',
  displayName: 'Jordan VP',
  role: UserRole.Pre_Sales_Leader,
  avatarUrl: null,
}

/** Represents the unauthenticated state — user is null */
export const unauthenticatedState = {
  user: null,
  authState: 'unauthenticated' as const,
}

export const authenticatedSEState = {
  user: mockSEUser,
  authState: 'authenticated' as const,
}

export const authenticatedManagerState = {
  user: mockSEManagerUser,
  authState: 'authenticated' as const,
}
