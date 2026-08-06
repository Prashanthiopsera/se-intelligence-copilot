import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { getOidcClient, getOidcConfig, generatePkce } from './oidc.config';
import { handleOAuthCallback } from './oauth-callback.handler';
import { SessionService } from './session.service';
import { HttpErrors } from '../errors/http-errors';

/**
 * Registers all authentication-related routes on the Fastify instance:
 *
 *   GET  /auth/login     — Redirects the browser to the Google OIDC authorization endpoint
 *   GET  /auth/callback  — Receives the authorization code; exchanges for tokens; sets cookies
 *   POST /auth/logout    — Revokes the refresh token in Redis; clears cookies
 *   POST /auth/refresh   — Explicitly rotates refresh token and issues a new access JWT
 *
 * The session middleware is intentionally NOT applied to these four routes
 * (they are in the PUBLIC_PATHS bypass list in session.middleware.ts).
 */
export async function registerAuthRoutes(
  app: FastifyInstance,
  sessionService: SessionService
): Promise<void> {

  // ── GET /auth/login ────────────────────────────────────────────────────────
  app.get('/auth/login', async (_req: FastifyRequest, reply: FastifyReply) => {
    const client = await getOidcClient();
    const config = getOidcConfig();
    const { codeVerifier: _codeVerifier, codeChallenge } = generatePkce();

    // In production, persist codeVerifier in a short-lived server-side session
    // (e.g., a signed state cookie) and validate it in /auth/callback.
    const authUrl = client.authorizationUrl({
      scope: config.scopes.join(' '),
      code_challenge: codeChallenge,
      code_challenge_method: 'S256',
    });

    return reply.redirect(302, authUrl);
  });

  // ── GET /auth/callback ─────────────────────────────────────────────────────
  app.get(
    '/auth/callback',
    async (
      req: FastifyRequest<{ Querystring: { code?: string; state?: string; error?: string } }>,
      reply: FastifyReply
    ) => {
      return handleOAuthCallback(req, reply, sessionService);
    }
  );

  // ── POST /auth/logout ──────────────────────────────────────────────────────
  // API contract: clears session cookies; returns { status: 200, message: "Session terminated" }
  // on success, { status: 401, error_code: "NO_ACTIVE_SESSION", message: "..." } if not logged in.
  app.post('/auth/logout', async (req: FastifyRequest, reply: FastifyReply) => {
    try {
      await sessionService.destroySession(req, reply);
      return reply.code(200).send({ status: 200, message: 'Session terminated' });
    } catch (err: unknown) {
      if (isHttpError(err)) {
        return reply.code(err.status).send(err.toResponse());
      }
      req.log.error({ err }, 'Logout failed unexpectedly');
      const e = HttpErrors.internalServerError();
      return reply.code(e.status).send(e.toResponse());
    }
  });

  // ── POST /auth/refresh ─────────────────────────────────────────────────────
  // API contract: rotates refresh token, sets new cookies, returns { status: 200, message: "Session refreshed" }
  // on success, { status: 401, error_code: "REFRESH_FAILED", message: "<reason>" } on failure.
  app.post('/auth/refresh', async (req: FastifyRequest, reply: FastifyReply) => {
    try {
      await sessionService.refreshSession(req, reply);
      return reply.code(200).send({ status: 200, message: 'Session refreshed' });
    } catch (err: unknown) {
      if (isHttpError(err)) {
        return reply.code(err.status).send(err.toResponse());
      }
      req.log.error({ err }, 'Token refresh failed unexpectedly');
      const e = HttpErrors.refreshFailed('Unexpected error during refresh');
      return reply.code(e.status).send(e.toResponse());
    }
  });
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function isHttpError(err: unknown): err is import('../errors/http-errors').HttpError {
  return (
    typeof err === 'object' &&
    err !== null &&
    'status' in err &&
    'error_code' in err &&
    'toResponse' in err &&
    typeof (err as Record<string, unknown>)['toResponse'] === 'function'
  );
}
