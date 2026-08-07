import { NextFunction, Request, Response } from 'express';
import { ApiError } from '../utils/errors';
import { AuthenticatedUser } from '../types/express';

/**
 * Session authentication middleware.
 *
 * The full Google Workspace OIDC exchange and JWT verification lives in
 * the foundation auth service (WO-017). This middleware is the BFF-side
 * enforcement point: it verifies the short-lived session JWT carried in
 * the httpOnly session cookie (or `Authorization: Bearer` header for
 * service-to-service/test contexts) and attaches the authenticated
 * principal to the request. Any request without a valid session is
 * rejected with 401 before it reaches a controller (policy A07).
 */
export function requireAuth(
  verify: (token: string) => AuthenticatedUser | null = defaultVerify,
) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const token = extractToken(req);
    if (!token) {
      next(ApiError.unauthenticated());
      return;
    }

    const user = verify(token);
    if (!user) {
      next(ApiError.unauthenticated());
      return;
    }

    req.user = user;
    next();
  };
}

function extractToken(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    return authHeader.slice('Bearer '.length).trim();
  }

  const cookieHeader = req.headers.cookie;
  if (cookieHeader) {
    const match = cookieHeader
      .split(';')
      .map((part) => part.trim())
      .find((part) => part.startsWith('session='));
    if (match) {
      return match.slice('session='.length);
    }
  }

  return null;
}

/**
 * Default token verifier. This is a placeholder for the JWT verification
 * that WO-017's auth service performs (signature + expiry + Google
 * Workspace group-to-role mapping). It is injectable so tests and other
 * services can supply a real verifier without modifying this middleware.
 */
function defaultVerify(token: string): AuthenticatedUser | null {
  if (!token) return null;
  try {
    const decoded = JSON.parse(Buffer.from(token, 'base64').toString('utf8'));
    if (!decoded || typeof decoded.userId !== 'string') return null;
    return {
      userId: decoded.userId,
      email: decoded.email ?? '',
      roles: Array.isArray(decoded.roles) ? decoded.roles : [],
    };
  } catch {
    return null;
  }
}
