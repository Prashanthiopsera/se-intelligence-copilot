/**
 * MSW server instance for Node.js (Vitest) test environment.
 */

import { setupServer } from 'msw/node'
import { handlers } from './handlers'

export const server = setupServer(...handlers)
