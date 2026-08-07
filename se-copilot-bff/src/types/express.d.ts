import 'express';

/**
 * Authenticated principal attached to the request by the auth
 * middleware after JWT/OIDC session validation. Minimal shape needed by
 * this service; the full session/claims model lives in the foundation
 * auth service (WO-017).
 */
export interface AuthenticatedUser {
  userId: string;
  email: string;
  roles: string[];
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: AuthenticatedUser;
    }
  }
}
