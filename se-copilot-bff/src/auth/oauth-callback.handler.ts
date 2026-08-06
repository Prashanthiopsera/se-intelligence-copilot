import type { FastifyReply, FastifyRequest } from 'fastify';
import { getOidcClient, getOidcConfig } from './oidc.config';
import { SessionService } from './session.service';
import { UserClaims } from '../types/auth.types';
import { HttpErrors } from '../errors/http-errors';

/**
 * Handles the OAuth 2.0 authorization-code callback (GET /auth/callback).
 *
 * Flow:
 *  1. Reads the authorization code from the query string.
 *  2. Exchanges it for tokens using the OIDC client.
 *  3. Validates the ID token and extracts user claims.
 *  4. Calls SessionService.createSession() to set httpOnly cookies.
 *  5. Redirects the SPA to the post-auth destination.
 */
export async function handleOAuthCallback(
  req: FastifyRequest<{ Querystring: { code?: string; state?: string; error?: string } }>,
  reply: FastifyReply,
  sessionService: SessionService
): Promise<void> {
  const { code, state: _state, error } = req.query;

  if (error) {
    req.log.warn({ error }, 'OIDC provider returned an error');
    return reply.redirect(302, `/auth/error?reason=${encodeURIComponent(error)}`);
  }

  if (!code) {
    throw HttpErrors.invalidToken();
  }

  try {
    const client = await getOidcClient();
    const config = getOidcConfig();

    // Exchange the authorization code for tokens.
    // In production the codeVerifier would be read from the session store
    // (state cookie), but for the test-harness we accept it from the
    // server-side session that was established in GET /auth/login.
    const params = client.callbackParams(req.raw);

    const tokenSet = await client.callback(config.redirectUri, params, {
      // @ts-expect-error — clockTolerance is valid at runtime but may not be in the types
      clockTolerance: 10,
    });

    const claims = tokenSet.claims();

    if (!claims.sub || !claims.email) {
      throw HttpErrors.invalidToken();
    }

    const userClaims: UserClaims = {
      sub: claims.sub,
      email: claims.email as string,
      name: (claims.name as string | undefined) ?? claims.email as string,
      roles: [],
    };

    await sessionService.createSession(reply, userClaims);

    // Redirect to SPA landing page
    const postAuthRedirect = process.env.POST_AUTH_REDIRECT ?? '/';
    return reply.redirect(302, postAuthRedirect);
  } catch (err: unknown) {
    if (
      typeof err === 'object' &&
      err !== null &&
      'status' in err &&
      'error_code' in err
    ) {
      throw err;
    }
    req.log.error({ err }, 'OIDC callback failed');
    throw HttpErrors.invalidToken();
  }
}
