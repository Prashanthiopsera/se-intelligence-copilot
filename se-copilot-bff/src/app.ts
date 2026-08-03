/**
 * SE Intelligence Copilot BFF — application factory and entry point.
 *
 * Wires up all authentication dependencies (OIDC provider, Redis PKCE store,
 * callback handler) and registers the /auth/* routes.
 *
 * The buildApp() function is exported for integration testing with Fastify's
 * inject() — callers can pass mock dependencies to override real infrastructure.
 */

import Fastify, { FastifyInstance } from 'fastify';
import Redis from 'ioredis';
import { OidcConfig } from './types/auth.types';
import { OidcProvider } from './auth/oidc-provider';
import { RedisPkceStateStore, PkceStateStore } from './auth/pkce-state.store';
import { OAuthCallbackHandler } from './auth/oauth-callback.handler';
import { registerAuthRoutes } from './auth/auth.routes';

// ── Config loading ─────────────────────────────────────────────────────────

/**
 * Loads OIDC configuration from environment variables.
 * Throws if required variables are absent — fail fast at startup.
 */
export function loadOidcConfigFromEnv(): OidcConfig {
  const clientId = process.env['GOOGLE_OIDC_CLIENT_ID'];
  const clientSecret = process.env['GOOGLE_OIDC_CLIENT_SECRET'];
  const redirectUri = process.env['GOOGLE_OIDC_REDIRECT_URI'];

  if (!clientId || !clientSecret || !redirectUri) {
    throw new Error(
      'Missing required environment variables: ' +
        'GOOGLE_OIDC_CLIENT_ID, GOOGLE_OIDC_CLIENT_SECRET, GOOGLE_OIDC_REDIRECT_URI',
    );
  }

  const clockTolerance = parseInt(process.env['OIDC_CLOCK_TOLERANCE'] ?? '30', 10);
  if (isNaN(clockTolerance) || clockTolerance < 0 || clockTolerance > 30) {
    throw new Error('OIDC_CLOCK_TOLERANCE must be a number between 0 and 30 (seconds)');
  }

  return {
    clientId,
    clientSecret,
    redirectUri,
    discoveryUrl: process.env['GOOGLE_OIDC_DISCOVERY_URL'] ?? 'https://accounts.google.com',
    scopes: ['openid', 'email', 'profile'],
    clockTolerance,
  };
}

// ── App factory ───────────────────────────────────────────────────────────

export interface AppDependencies {
  oidcProvider: OidcProvider;
  pkceStateStore: PkceStateStore;
  callbackHandler: OAuthCallbackHandler;
}

interface BuildAppOptions {
  /** Disable logging in tests by setting to false. */
  logger?: boolean | object;
  /** Override dependencies (useful for integration tests). */
  deps?: AppDependencies;
}

/**
 * Creates and configures a Fastify application instance.
 * Does NOT start listening — call fastify.listen() separately.
 *
 * @param opts  Build options (logging, dependency overrides).
 * @returns     Configured Fastify instance ready to listen or inject.
 */
export async function buildApp(opts: BuildAppOptions = {}): Promise<FastifyInstance> {
  const fastify = Fastify({
    logger: opts.logger ?? true,
  });

  let deps: AppDependencies;

  if (opts.deps) {
    deps = opts.deps;
  } else {
    const oidcConfig = loadOidcConfigFromEnv();
    const redisUrl = process.env['REDIS_URL'] ?? 'redis://localhost:6379';
    const redis = new Redis(redisUrl);
    const oidcProvider = new OidcProvider(oidcConfig);
    const pkceStateStore = new RedisPkceStateStore(redis);
    const callbackHandler = new OAuthCallbackHandler(oidcProvider, pkceStateStore);
    deps = { oidcProvider, pkceStateStore, callbackHandler };
  }

  await registerAuthRoutes(
    fastify,
    deps.oidcProvider,
    deps.pkceStateStore,
    deps.callbackHandler,
  );

  return fastify;
}

// ── Entry point ───────────────────────────────────────────────────────────

/* istanbul ignore next */
if (require.main === module) {
  (async () => {
    const app = await buildApp();
    const port = parseInt(process.env['PORT'] ?? '3000', 10);
    const host = process.env['HOST'] ?? '0.0.0.0';

    try {
      await app.listen({ port, host });
    } catch (err) {
      app.log.error(err);
      process.exit(1);
    }
  })();
}
