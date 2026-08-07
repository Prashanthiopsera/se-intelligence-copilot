/**
 * Database connection pool module.
 *
 * Configuration is driven entirely by environment variables:
 *   DATABASE_URL  — required. PostgreSQL connection string.
 *   NODE_ENV      — when "production", SSL is required with certificate verification.
 *   DATABASE_SSL  — set to "true" in non-production environments to enable SSL
 *                   without strict certificate verification (e.g. self-signed certs).
 *
 * The module exports a singleton Pool. Call closePool() in graceful-shutdown handlers.
 */

import { Pool, PoolConfig } from 'pg';

/** Read and validate the DATABASE_URL environment variable. */
function getDatabaseUrl(): string {
  const url = process.env['DATABASE_URL'];
  if (!url) {
    throw new Error(
      'DATABASE_URL environment variable is required but not set. ' +
        'Example: postgresql://user:password@host:5432/dbname',
    );
  }
  return url;
}

/** Build the pg PoolConfig from environment variables. */
function buildPoolConfig(): PoolConfig {
  const config: PoolConfig = {
    connectionString: getDatabaseUrl(),
    // Conservative defaults; tune per deployment
    max: 10,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 5_000,
  };

  if (process.env['NODE_ENV'] === 'production') {
    // Production: enforce SSL and reject self-signed / untrusted certificates.
    config.ssl = { rejectUnauthorized: true };
  } else if (process.env['DATABASE_SSL'] === 'true') {
    // Non-production with SSL enabled (e.g. cloud dev / staging with self-signed certs).
    config.ssl = { rejectUnauthorized: false };
  }

  return config;
}

let _pool: Pool | null = null;

/**
 * Returns the singleton connection pool, creating it on first call.
 * Throws if DATABASE_URL is not set.
 */
export function getPool(): Pool {
  if (!_pool) {
    _pool = new Pool(buildPoolConfig());

    _pool.on('error', (err) => {
      // Surface unexpected idle-client errors so they are not swallowed.
      console.error('[db] Unexpected pool client error:', err);
    });
  }
  return _pool;
}

/**
 * Gracefully closes the connection pool and resets the singleton.
 * Call this in process shutdown / test teardown handlers.
 */
export async function closePool(): Promise<void> {
  if (_pool) {
    await _pool.end();
    _pool = null;
  }
}

export default getPool;
