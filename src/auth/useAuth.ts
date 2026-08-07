/**
 * useAuth — convenience hook for consuming the AuthContext.
 *
 * Throws a descriptive error if called outside an AuthProvider to give
 * developers an actionable message during development.
 */

import { useContext } from 'react'
import { AuthContext } from './AuthProvider'
import type { AuthContextValue } from '../types/auth'

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext)
  if (!context) {
    throw new Error(
      'useAuth must be used within an AuthProvider. ' +
        'Ensure the component tree has an <AuthProvider> ancestor.',
    )
  }
  return context
}
