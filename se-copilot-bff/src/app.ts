/**
 * Application entry point for the SE Copilot BFF.
 *
 * Wires together the OIDC auth chain:
 *   Google OIDC → SessionService → RoleMappingService → GoogleDirectoryClient → Redis
 *
 * Environment variables read at startup:
 *   GOOGLE_SERVICE_ACCOUNT_CREDENTIALS  JSON blob from secrets manager
 *   GOOGLE_DELEGATED_ADMIN_EMAIL        Admin email for domain-wide delegation
 *   REDIS_URL                           Redis connection string (default: redis://localhost:6379)
 *   ROLE_MAPPING                        JSON role-mapping config string
 *   ROLE_MAPPING_CONFIG_FILE            Alternative path to role-mapping JSON file
 *   ROLE_CACHE_TTL_SECONDS              Override default 300s cache TTL
 *   JWT_SECRET                          Secret for signing session JWTs
 *   JWT_TTL_SECONDS                     Override default 900s JWT TTL
 */

import { loadRoleMappingConfig } from './config/role-mapping.config';
import { GoogleDirectoryClient } from './auth/google-directory.client';
import { RoleMappingService } from './auth/role-mapping.service';
import { SessionService } from './auth/session.service';
import { GoogleServiceAccountCredentials } from './types/roles.types';
import { RedisClientInterface } from './auth/redis-client.interface';
import { logger } from './logger';

/**
 * Parsed and validated application configuration.
 * Split into its own function so it can be called once at startup and
 * the result shared with all service constructors.
 */
export function loadAppConfig(): {
  googleCredentials: GoogleServiceAccountCredentials;
  redisUrl: string;
  jwtSecret: string;
  jwtTtlSeconds: number;
  cacheTtlSeconds: number;
} {
  // -- Google service account credentials (from secrets manager) --
  const googleCredsRaw = process.env.GOOGLE_SERVICE_ACCOUNT_CREDENTIALS;
  if (!googleCredsRaw) {
    throw new Error('GOOGLE_SERVICE_ACCOUNT_CREDENTIALS environment variable is required');
  }

  let googleCredsJson: Record<string, string>;
  try {
    googleCredsJson = JSON.parse(googleCredsRaw) as Record<string, string>;
  } catch (err) {
    throw new Error(
      `Failed to parse GOOGLE_SERVICE_ACCOUNT_CREDENTIALS as JSON: ${String(err)}`,
    );
  }

  const clientEmail = googleCredsJson['client_email'];
  const privateKey = googleCredsJson['private_key'];
  const delegatedAdminEmail =
    googleCredsJson['delegated_admin_email'] ??
    process.env.GOOGLE_DELEGATED_ADMIN_EMAIL ??
    '';

  if (!clientEmail || !privateKey || !delegatedAdminEmail) {
    throw new Error(
      'GOOGLE_SERVICE_ACCOUNT_CREDENTIALS must contain client_email, private_key, ' +
        'and delegated_admin_email (or set GOOGLE_DELEGATED_ADMIN_EMAIL env var)',
    );
  }

  // -- JWT config --
  const jwtSecret = process.env.JWT_SECRET;
  if (!jwtSecret) {
    throw new Error('JWT_SECRET environment variable is required');
  }

  const jwtTtlSeconds = parseInt(process.env.JWT_TTL_SECONDS ?? '900', 10);
  const cacheTtlSeconds = parseInt(process.env.ROLE_CACHE_TTL_SECONDS ?? '300', 10);

  return {
    googleCredentials: { clientEmail, privateKey, delegatedAdminEmail },
    redisUrl: process.env.REDIS_URL ?? 'redis://localhost:6379',
    jwtSecret,
    jwtTtlSeconds,
    cacheTtlSeconds,
  };
}

/**
 * Constructs the service dependency graph.
 * Accepts an optional `redisClient` override so the application can be
 * wired with a real ioredis client in production or a mock in tests.
 */
export function createServices(
  config: ReturnType<typeof loadAppConfig>,
  redisClient: RedisClientInterface,
): {
  sessionService: SessionService;
  roleMappingService: RoleMappingService;
  directoryClient: GoogleDirectoryClient;
} {
  const roleMappingConfig = loadRoleMappingConfig();

  const directoryClient = new GoogleDirectoryClient(config.googleCredentials);

  const roleMappingService = new RoleMappingService(
    roleMappingConfig,
    directoryClient,
    redisClient,
    config.cacheTtlSeconds,
  );

  const sessionService = new SessionService(
    config.jwtSecret,
    config.jwtTtlSeconds,
    roleMappingService,
  );

  logger.info('Services initialised', {
    mapped_groups: Object.keys(roleMappingConfig).length,
    cache_ttl_seconds: config.cacheTtlSeconds,
    jwt_ttl_seconds: config.jwtTtlSeconds,
  });

  return { sessionService, roleMappingService, directoryClient };
}
