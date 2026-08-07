/**
 * Integration test: database migrations
 *
 * Verifies that running all migrations against a clean PostgreSQL instance
 * creates the expected tables, indexes, trigger, and tracking table.
 *
 * Prerequisites:
 *   - DATABASE_URL environment variable pointing to a test PostgreSQL 16 instance.
 *   - The target database must be empty (or have no conflicting objects).
 *
 * Run:
 *   DATABASE_URL=postgresql://... npx jest tests/db/migrations.integration.test.ts
 */

import { Pool } from 'pg';
import { runMigrations } from '../../src/db/migrate';

describe('Database Migrations (integration)', () => {
  let pool: Pool;

  beforeAll(async () => {
    if (!process.env['DATABASE_URL']) {
      throw new Error('DATABASE_URL must be set to run integration tests');
    }
    pool = new Pool({ connectionString: process.env['DATABASE_URL'] });
    // Apply all migrations (idempotent — safe to run on a partially-migrated DB)
    await runMigrations(pool);
  }, 60_000);

  afterAll(async () => {
    await pool.end();
  });

  // ── Table existence ──────────────────────────────────────────────────────────

  it('creates the audit_log table', async () => {
    const result = await pool.query<{ table_name: string }>(`
      SELECT table_name
      FROM   information_schema.tables
      WHERE  table_schema = 'public'
        AND  table_name   = 'audit_log'
    `);
    expect(result.rows).toHaveLength(1);
  });

  it('creates the users table', async () => {
    const result = await pool.query<{ table_name: string }>(`
      SELECT table_name
      FROM   information_schema.tables
      WHERE  table_schema = 'public'
        AND  table_name   = 'users'
    `);
    expect(result.rows).toHaveLength(1);
  });

  it('creates the teams table', async () => {
    const result = await pool.query<{ table_name: string }>(`
      SELECT table_name
      FROM   information_schema.tables
      WHERE  table_schema = 'public'
        AND  table_name   = 'teams'
    `);
    expect(result.rows).toHaveLength(1);
  });

  it('creates the schema_migrations tracking table', async () => {
    const result = await pool.query<{ table_name: string }>(`
      SELECT table_name
      FROM   information_schema.tables
      WHERE  table_schema = 'public'
        AND  table_name   = 'schema_migrations'
    `);
    expect(result.rows).toHaveLength(1);
  });

  // ── audit_log column schema ──────────────────────────────────────────────────

  it('audit_log has all required columns with correct types', async () => {
    const result = await pool.query<{ column_name: string; data_type: string; is_nullable: string }>(`
      SELECT column_name, data_type, is_nullable
      FROM   information_schema.columns
      WHERE  table_schema = 'public'
        AND  table_name   = 'audit_log'
      ORDER BY ordinal_position
    `);

    const cols = result.rows.reduce<Record<string, { data_type: string; is_nullable: string }>>(
      (acc, r) => ({ ...acc, [r.column_name]: { data_type: r.data_type, is_nullable: r.is_nullable } }),
      {},
    );

    expect(cols['id']).toBeDefined();
    expect(cols['id']?.data_type).toBe('uuid');

    expect(cols['actor_id']).toBeDefined();
    expect(cols['actor_id']?.data_type).toBe('uuid');
    expect(cols['actor_id']?.is_nullable).toBe('YES'); // nullable for system events

    expect(cols['actor_email']).toBeDefined();
    expect(cols['actor_email']?.data_type).toBe('text');

    expect(cols['action']).toBeDefined();
    expect(cols['action']?.data_type).toBe('text');
    expect(cols['action']?.is_nullable).toBe('NO');

    expect(cols['resource_type']).toBeDefined();
    expect(cols['resource_type']?.data_type).toBe('text');
    expect(cols['resource_type']?.is_nullable).toBe('NO');

    expect(cols['resource_id']).toBeDefined();
    expect(cols['change_details']).toBeDefined();
    expect(cols['change_details']?.data_type).toBe('jsonb');

    expect(cols['ip_address']).toBeDefined();
    expect(cols['ip_address']?.data_type).toBe('inet');

    expect(cols['user_agent']).toBeDefined();

    expect(cols['timestamp']).toBeDefined();
    expect(cols['timestamp']?.data_type).toBe('timestamp with time zone');
    expect(cols['timestamp']?.is_nullable).toBe('NO');

    expect(cols['metadata']).toBeDefined();
    expect(cols['metadata']?.data_type).toBe('jsonb');
  });

  // ── users column schema ──────────────────────────────────────────────────────

  it('users table has all required columns', async () => {
    const result = await pool.query<{ column_name: string; data_type: string }>(`
      SELECT column_name, data_type
      FROM   information_schema.columns
      WHERE  table_schema = 'public'
        AND  table_name   = 'users'
    `);
    const colNames = result.rows.map((r) => r.column_name);

    expect(colNames).toContain('id');
    expect(colNames).toContain('google_sub');
    expect(colNames).toContain('email');
    expect(colNames).toContain('display_name');
    expect(colNames).toContain('roles');
    expect(colNames).toContain('team_id');
    expect(colNames).toContain('is_active');
    expect(colNames).toContain('created_at');
    expect(colNames).toContain('updated_at');
  });

  // ── teams column schema ──────────────────────────────────────────────────────

  it('teams table has all required columns', async () => {
    const result = await pool.query<{ column_name: string }>(`
      SELECT column_name
      FROM   information_schema.columns
      WHERE  table_schema = 'public'
        AND  table_name   = 'teams'
    `);
    const colNames = result.rows.map((r) => r.column_name);

    expect(colNames).toContain('id');
    expect(colNames).toContain('name');
    expect(colNames).toContain('manager_user_id');
    expect(colNames).toContain('created_at');
    expect(colNames).toContain('updated_at');
  });

  // ── Indexes on audit_log ────────────────────────────────────────────────────

  it('creates all required indexes on audit_log', async () => {
    const result = await pool.query<{ indexname: string }>(`
      SELECT indexname
      FROM   pg_indexes
      WHERE  tablename = 'audit_log'
    `);
    const names = result.rows.map((r) => r.indexname);

    expect(names).toContain('idx_audit_log_timestamp');
    expect(names).toContain('idx_audit_log_actor_id_timestamp');
    expect(names).toContain('idx_audit_log_resource');
    expect(names).toContain('idx_audit_log_action');
  });

  // ── Indexes on users ────────────────────────────────────────────────────────

  it('creates all required indexes on users', async () => {
    const result = await pool.query<{ indexname: string }>(`
      SELECT indexname
      FROM   pg_indexes
      WHERE  tablename = 'users'
    `);
    const names = result.rows.map((r) => r.indexname);

    expect(names).toContain('idx_users_google_sub');
    expect(names).toContain('idx_users_team_id');
    expect(names).toContain('idx_users_email');
  });

  // ── Immutability trigger ────────────────────────────────────────────────────

  it('creates the audit_log_immutability trigger on audit_log', async () => {
    const result = await pool.query<{ tgname: string }>(`
      SELECT t.tgname
      FROM   pg_trigger t
      JOIN   pg_class   c ON c.oid = t.tgrelid
      WHERE  c.relname  = 'audit_log'
        AND  t.tgname   = 'audit_log_immutability'
        AND  NOT t.tgisinternal
    `);
    expect(result.rows).toHaveLength(1);
  });

  // ── Idempotency ─────────────────────────────────────────────────────────────

  it('migrations are idempotent — running again does not throw', async () => {
    await expect(runMigrations(pool)).resolves.not.toThrow();
  });

  // ── schema_migrations records ───────────────────────────────────────────────

  it('records each migration in schema_migrations', async () => {
    const result = await pool.query<{ name: string }>(`
      SELECT name FROM schema_migrations ORDER BY applied_at ASC
    `);
    const names = result.rows.map((r) => r.name);
    expect(names).toContain('001_create_audit_log.sql');
    expect(names).toContain('002_create_users_teams.sql');
    expect(names).toContain('003_seed_test_data.sql');
  });
});
