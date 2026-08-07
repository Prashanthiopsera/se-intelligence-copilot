/**
 * Lightweight SQL migration runner.
 *
 * Reads *.sql files from the migrations/ directory (sorted lexicographically),
 * tracks applied migrations in a schema_migrations table, and applies pending
 * migrations in a single transaction per file.
 *
 * Usage:
 *   import { runMigrations } from './src/db/migrate';
 *   await runMigrations();               // uses default pool from connection.ts
 *   await runMigrations(customPool);     // inject a pool (useful in tests)
 *
 * CLI:
 *   npx ts-node src/db/migrate.ts
 */

import * as fs from 'fs';
import * as path from 'path';
import { Pool, PoolClient } from 'pg';
import { getPool } from './connection';

// Migrations directory is two levels up from src/db/ (or dist/db/ when compiled)
const MIGRATIONS_DIR = path.join(__dirname, '..', '..', 'migrations');

interface MigrationFile {
  name: string;
  sql: string;
}

/** Ensure the schema_migrations tracking table exists. */
async function ensureMigrationsTable(client: PoolClient): Promise<void> {
  await client.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      id         SERIAL       PRIMARY KEY,
      name       VARCHAR(255) NOT NULL UNIQUE,
      applied_at TIMESTAMPTZ  NOT NULL DEFAULT now()
    )
  `);
}

/** Return migration names that have already been applied (in application order). */
async function getAppliedMigrations(client: PoolClient): Promise<Set<string>> {
  const result = await client.query<{ name: string }>(
    'SELECT name FROM schema_migrations ORDER BY applied_at ASC',
  );
  return new Set(result.rows.map((r) => r.name));
}

/** Read and sort all *.sql files in the migrations directory. */
function loadMigrationFiles(): MigrationFile[] {
  if (!fs.existsSync(MIGRATIONS_DIR)) {
    throw new Error(`Migrations directory not found: ${MIGRATIONS_DIR}`);
  }

  const filenames = fs
    .readdirSync(MIGRATIONS_DIR)
    .filter((f) => f.endsWith('.sql'))
    .sort(); // lexicographic sort preserves numeric prefix order (001, 002, …)

  return filenames.map((filename) => ({
    name: filename,
    sql: fs.readFileSync(path.join(MIGRATIONS_DIR, filename), 'utf-8'),
  }));
}

/**
 * Apply all pending migrations in order.
 *
 * Each migration runs in its own transaction so that a failure leaves the
 * database in the state after the last successful migration.
 *
 * @param pool - Optional pg Pool to use. Defaults to the singleton from connection.ts.
 */
export async function runMigrations(pool?: Pool): Promise<void> {
  const db = pool ?? getPool();
  const allMigrations = loadMigrationFiles();

  // Determine which migrations have already been applied
  const setupClient = await db.connect();
  let applied: Set<string>;
  try {
    await ensureMigrationsTable(setupClient);
    applied = await getAppliedMigrations(setupClient);
  } finally {
    setupClient.release();
  }

  const pending = allMigrations.filter((m) => !applied.has(m.name));

  if (pending.length === 0) {
    console.log('[migrate] No pending migrations — database is up to date.');
    return;
  }

  for (const migration of pending) {
    console.log(`[migrate] Applying: ${migration.name}`);
    const client = await db.connect();
    try {
      await client.query('BEGIN');
      // Execute the migration SQL
      await client.query(migration.sql);
      // Record the migration as applied
      await client.query(
        'INSERT INTO schema_migrations (name) VALUES ($1) ON CONFLICT (name) DO NOTHING',
        [migration.name],
      );
      await client.query('COMMIT');
      console.log(`[migrate] Applied:  ${migration.name}`);
    } catch (err) {
      await client.query('ROLLBACK');
      const message = err instanceof Error ? err.message : String(err);
      throw new Error(`Migration failed: ${migration.name} — ${message}`);
    } finally {
      client.release();
    }
  }

  console.log(`[migrate] Done — applied ${pending.length} migration(s).`);
}

// Allow running directly: npx ts-node src/db/migrate.ts
if (require.main === module) {
  runMigrations()
    .then(() => process.exit(0))
    .catch((err) => {
      console.error('[migrate] Fatal error:', err);
      process.exit(1);
    });
}

export default runMigrations;
