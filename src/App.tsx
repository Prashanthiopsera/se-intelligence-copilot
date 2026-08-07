/**
 * App root — wraps the router with the AuthProvider so the entire
 * component tree has access to the authentication context.
 */

import { AuthProvider } from './auth/AuthProvider'
import { AppRouter } from './router'

export function App() {
  return (
    <AuthProvider>
      <AppRouter />
    </AuthProvider>
  )
}
