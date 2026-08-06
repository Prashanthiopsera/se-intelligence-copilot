import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import { TokenService } from './auth/token.service';
import { SessionService } from './auth/session.service';
import { registerSessionMiddleware } from './auth/session.middleware';
import { registerAuthRoutes } from './auth/auth.routes';

/**
 * Builds and configures the Fastify application.
 * Returns the instance so tests can inject it without binding to a port.
 */
export async function buildApp(): Promise<ReturnType<typeof Fastify>> {
  const app = Fastify({
    logger: process.env.NODE_ENV !== 'test',
    trustProxy: true,
  });

  // ── Plugins ────────────────────────────────────────────────────────────────
  await app.register(cookie, {
    secret: process.env.COOKIE_SECRET ?? 'default-cookie-secret-at-least-32',
    parseOptions: {},
  });

  // ── Services (DI-friendly singletons) ─────────────────────────────────────
  const tokenService = new TokenService();
  const sessionService = new SessionService(tokenService);

  // ── Global middleware ──────────────────────────────────────────────────────
  // Session middleware runs before RBAC (WO-004).  Auth endpoints are bypassed
  // via PUBLIC_PATHS in session.middleware.ts.
  registerSessionMiddleware(app, tokenService, sessionService);

  // ── Routes ────────────────────────────────────────────────────────────────
  await registerAuthRoutes(app, sessionService);

  // Health probe (always public)
  app.get('/health', async () => ({ status: 'ok' }));

  return app;
}

// ── Entry point ──────────────────────────────────────────────────────────────
if (require.main === module) {
  const port = parseInt(process.env.PORT ?? '3000', 10);
  const host = process.env.HOST ?? '0.0.0.0';

  buildApp()
    .then(async (app) => {
      await app.listen({ port, host });
      console.log(`BFF listening on ${host}:${port}`);
    })
    .catch((err) => {
      console.error('Failed to start BFF:', err);
      process.exit(1);
    });
}
