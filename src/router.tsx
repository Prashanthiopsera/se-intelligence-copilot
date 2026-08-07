/**
 * SPA Router
 *
 * Public routes (no auth required):
 *   /login           — Google OIDC sign-in page
 *   /auth/callback   — OIDC redirect handler
 *   /access-denied   — 403 page (accessible post-redirect from interceptor)
 *   /session-expired — session timeout page
 *
 * Protected routes (require authentication):
 *   /                — home dashboard (SE and above)
 *   /dashboard       — SE home (SE role minimum)
 *   /manager         — SE Manager dashboard (SE_Manager role minimum)
 *   /analytics       — Pre-Sales analytics (Pre_Sales_Leader role minimum)
 *
 * All feature routes are wrapped with <ProtectedRoute> specifying the
 * minimum required role.  Server-side RBAC in the BFF is authoritative
 * (policy A01); these guards are UX convenience only.
 */

import { createBrowserRouter, RouterProvider, Outlet } from 'react-router-dom'
import { Navbar } from './components/layout/Navbar'
import { ProtectedRoute } from './auth/ProtectedRoute'
import { LoginPage } from './pages/Login'
import { AuthCallbackPage } from './pages/AuthCallback'
import { AccessDeniedPage } from './pages/AccessDenied'
import { SessionExpiredPage } from './pages/SessionExpired'
import { UserRole } from './types/auth'

/** Shared layout that renders Navbar above the outlet */
function AppLayout() {
  return (
    <>
      <Navbar />
      <Outlet />
    </>
  )
}

/** Placeholder home/dashboard page — will be replaced by feature WOs */
function HomePage() {
  return (
    <main style={{ padding: '2rem', fontFamily: 'system-ui, sans-serif' }}>
      <h1>SE Intelligence Copilot</h1>
      <p>Welcome! Select a feature from the navigation.</p>
    </main>
  )
}

/** Placeholder manager page */
function ManagerPage() {
  return (
    <main style={{ padding: '2rem', fontFamily: 'system-ui, sans-serif' }}>
      <h1>Manager Dashboard</h1>
    </main>
  )
}

/** Placeholder analytics page */
function AnalyticsPage() {
  return (
    <main style={{ padding: '2rem', fontFamily: 'system-ui, sans-serif' }}>
      <h1>Analytics</h1>
    </main>
  )
}

const router = createBrowserRouter([
  {
    element: <AppLayout />,
    children: [
      // ── Public routes ──────────────────────────────────────────────────────
      { path: '/login', element: <LoginPage /> },
      { path: '/auth/callback', element: <AuthCallbackPage /> },
      { path: '/access-denied', element: <AccessDeniedPage /> },
      { path: '/session-expired', element: <SessionExpiredPage /> },

      // ── Protected routes ───────────────────────────────────────────────────
      {
        path: '/',
        element: (
          <ProtectedRoute requiredRole={UserRole.SE}>
            <HomePage />
          </ProtectedRoute>
        ),
      },
      {
        path: '/dashboard',
        element: (
          <ProtectedRoute requiredRole={UserRole.SE}>
            <HomePage />
          </ProtectedRoute>
        ),
      },
      {
        path: '/manager',
        element: (
          <ProtectedRoute requiredRole={UserRole.SE_Manager}>
            <ManagerPage />
          </ProtectedRoute>
        ),
      },
      {
        path: '/analytics',
        element: (
          <ProtectedRoute requiredRole={UserRole.Pre_Sales_Leader}>
            <AnalyticsPage />
          </ProtectedRoute>
        ),
      },
    ],
  },
])

export function AppRouter() {
  return <RouterProvider router={router} />
}
