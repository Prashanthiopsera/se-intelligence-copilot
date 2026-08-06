import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { TokenService, isExpiredError, isMalformedError } from './token.service';
import { SessionService } from './session.service';
import { HttpErrors } from '../errors/http-errors';
import { COOKIE_NAMES, SessionPayload } from '../types/auth.types';

// ─── Fastify type augmentation ────────────────────────────────────────────────
declare module 'fastify' {
  interface FastifyRequest {
    /** Parsed and verified JWT payload; populated by the session middleware */
    user?: SessionPayload;
  }
}

/**
 * URL paths that should bypass session validation.
 * These are the authentication endpoints that bootstrap or tear down sessions,
 * plus any public health/readiness probes.
 */
const PUBLIC_PATHS = new Set([
  '/auth/login',
  '/auth/callback',
  '/auth/logout',
  '/auth/refresh',
  '/health',
  '/ready',
]);

/**
 * Returns true if the request path should skip JWT validation.
 * Uses request.url.split('?')[0] because in Fastify's onRequest hook the
 * high-level route params are not yet available.
 */
function isPublicPath(url: string): boolean {
  const path = url.split('?')[0];
  return PUBLIC_PATHS.has(path);
}

/**
 * Handles sending structured error responses, following the error shape
 * defined in src/errors/http-errors.ts.
 */
function sendAuthError(
  reply: FastifyReply,
  error: ReturnType<typeof HttpErrors.sessionRequired>
): void {
  reply.code(error.status).send(error.toResponse());
}

/**
 * Registers the session validation middleware as a global onRequest hook.
 *
 * Behaviour per request:
 *  1. Public paths are bypassed immediately.
 *  2. Missing access_token cookie → 401 SESSION_REQUIRED.
 *  3. Valid JWT → req.user populated; request proceeds.
 *  4. Expired JWT + valid refresh token → transparent rotation, new cookies set,
 *     req.user populated from the new access JWT.
 *  5. Expired JWT + no refresh token → 401 SESSION_EXPIRED.
 *  6. Malformed JWT → 401 INVALID_TOKEN.
 *  7. Refresh fails → appropriate 401 returned.
 *
 * @param app           Fastify instance to attach the hook to.
 * @param tokenService  TokenService instance (injectable for tests).
 * @param sessionService SessionService instance (injectable for tests).
 */
export function registerSessionMiddleware(
  app: FastifyInstance,
  tokenService: TokenService,
  sessionService: SessionService
): void {
  app.addHook('onRequest', async (request: FastifyRequest, reply: FastifyReply) => {
    if (isPublicPath(request.url)) {
      return;
    }

    const cookies = (request as FastifyRequest & { cookies: Record<string, string> }).cookies;
    const accessToken = cookies?.[COOKIE_NAMES.ACCESS_TOKEN];

    if (!accessToken) {
      return sendAuthError(reply, HttpErrors.sessionRequired());
    }

    try {
      const payload = await tokenService.verifyAccessToken(accessToken);
      request.user = payload;
      return;
    } catch (err) {
      if (isExpiredError(err)) {
        // Attempt transparent refresh
        const refreshToken = cookies?.[COOKIE_NAMES.REFRESH_TOKEN];
        if (!refreshToken) {
          return sendAuthError(reply, HttpErrors.sessionExpired());
        }

        try {
          await sessionService.refreshSession(request, reply);

          // Re-read the newly-set access token cookie from the reply to
          // populate req.user so downstream handlers have the identity.
          const newAccessToken = extractAccessTokenFromReply(reply);
          if (newAccessToken) {
            request.user = await tokenService.verifyAccessToken(newAccessToken);
          }
          return;
        } catch (refreshErr: unknown) {
          const httpErr = isHttpError(refreshErr)
            ? refreshErr
            : HttpErrors.sessionRefreshUnavailable();
          return sendAuthError(reply, httpErr);
        }
      }

      if (isMalformedError(err)) {
        return sendAuthError(reply, HttpErrors.invalidToken());
      }

      // All other jose errors (signature mismatch, etc.) → INVALID_TOKEN
      return sendAuthError(reply, HttpErrors.invalidToken());
    }
  });
}

// ─── Internal helpers ─────────────────────────────────────────────────────────

/**
 * After a transparent refresh the new access_token value is embedded in the
 * Set-Cookie headers of the reply.  This helper extracts it so we can
 * immediately verify it and populate req.user without an extra round-trip.
 */
function extractAccessTokenFromReply(reply: FastifyReply): string | null {
  try {
    const raw = reply.getHeader('set-cookie');
    if (!raw) return null;

    const headers = Array.isArray(raw) ? raw : [String(raw)];
    for (const header of headers) {
      const match = header.match(/^access_token=([^;]+)/);
      if (match) {
        return decodeURIComponent(match[1]);
      }
    }
    return null;
  } catch {
    return null;
  }
}

function isHttpError(err: unknown): err is ReturnType<typeof HttpErrors.sessionRequired> {
  return (
    typeof err === 'object' &&
    err !== null &&
    'status' in err &&
    'error_code' in err &&
    'toResponse' in err
  );
}
