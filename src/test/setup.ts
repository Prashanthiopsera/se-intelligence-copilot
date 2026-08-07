/**
 * Vitest global test setup.
 *
 * - Starts/resets/stops the MSW server around each test.
 * - Imports jest-dom matchers for extended assertions.
 * - Mocks window.location methods to prevent JSDOM navigation errors.
 */

import '@testing-library/jest-dom'
import { afterAll, afterEach, beforeAll, beforeEach, vi } from 'vitest'
import { server } from './mocks/server'

// ── MSW lifecycle ─────────────────────────────────────────────────────────────
beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
afterEach(() => server.resetHandlers())
afterAll(() => server.close())

// ── Storage cleanup ───────────────────────────────────────────────────────────
// Ensure no token or PKCE state leaks between tests.
beforeEach(() => {
  sessionStorage.clear()
  localStorage.clear()
})

// ── Navigation mock ───────────────────────────────────────────────────────────
// JSDOM does not implement navigation; mock these to capture calls in tests.
Object.defineProperty(window, 'location', {
  value: {
    ...window.location,
    assign: vi.fn(),
    replace: vi.fn(),
    href: 'http://localhost:3000/',
  },
  writable: true,
})
