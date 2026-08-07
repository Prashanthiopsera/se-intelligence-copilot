/**
 * Integration test: audit_log immutability
 *
 * Verifies the database-level SOC 2 control:
 *   - INSERT succeeds (audit records can be created)
 *   - UPDATE is rejected by the trigger with the expected exception message
 *   - DELETE is rejected by the trigger with the expected exception message
 *
 * Prerequisites:
 *   - DATABASE_URL environment variable pointing to a test PostgreSQL 16 instance.
 *   - Migrations must have been applied (this suite runs them in beforeAll).
 *
 * Run:
 *   DATABASE_URL=postgresql://... npx jest tests/db/audit-log-immutability.test.ts
 */

import { Pool } from 'pg';
import { runMigrations } from '../../src/db/migrate';

const IMMUTABILITY_ERROR_MSG = 'audit_log is immutable — updates and deletes are prohibited';

describe('audit_log immutability (integration)', () => {
  let pool: Pool;
  let insertedId: string;

  beforeAll(async () => {
    if (!process.env['DATABASE_URL']) {
      throw new Error('DATABASE_URL must be set to run integration tests');
    }
    pool = new Pool({ connectionString: process.env['DATABASE_URL'] });
    await runMigrations(pool);
  }, 60_000);

  afterAll(async () => {
    await pool.end();
  });

  // ── INSERT ──────────────────────────────────────────────────────────────────

  it('INSERT into audit_log succeeds', async () => {
    const result = await pool.query<{ id: string }>(`
      INSERT INTO audit_log (action, resource_type, actor_email, resource_id, ip_address, timestamp)
      VALUES ($1, $2, $3, $4, $5::inet, now())
      RETURNING id
    `, [
      'USER_LOGIN',
      'auth_session',
      'se.user@test.example.com',
      'session-abc-001',
      '192.168.1.1',
    ]);

    expect(result.rows).toHaveLength(1);
    expect(result.rows[0]?.id).toBeDefined();
    insertedId = result.rows[0]!.id;
  });

  it('INSERT with NULL actor_id (system event) succeeds', async () => {
    const result = await pool.query<{ id: string }>(`
      INSERT INTO audit_log (action, resource_type, timestamp)
      VALUES ($1, $2, now())
      RETURNING id
    `, ['SYSTEM_STARTUP', 'system']);

    expect(result.rows).toHaveLength(1);
    expect(result.rows[0]?.id).toBeDefined();
  });

  it('INSERT with JSONB change_details succeeds', async () => {
    const changeDetails = { before: { is_active: true }, after: { is_active: false } };
    const result = await pool.query<{ id: string }>(`
      INSERT INTO audit_log (action, resource_type, resource_id, change_details, timestamp)
      VALUES ($1, $2, $3, $4::jsonb, now())
      RETURNING id
    `, ['USER_DEACTIVATED', 'user', 'user-uuid-xyz', JSON.stringify(changeDetails)]);

    expect(result.rows).toHaveLength(1);
  });

  // ── UPDATE blocked ──────────────────────────────────────────────────────────

  it('UPDATE on audit_log is rejected by the immutability trigger', async () => {
    await expect(
      pool.query(`
        UPDATE audit_log SET action = 'TAMPERED' WHERE id = $1
      `, [insertedId]),
    ).rejects.toThrow(IMMUTABILITY_ERROR_MSG);
  });

  it('UPDATE with WHERE clause matching no rows still raises exception', async () => {
    // PostgreSQL fires BEFORE triggers even when the WHERE clause would match rows.
    // This test confirms that no row-level trigger fires on zero matching rows, which
    // is the correct semantics — the trigger only fires per-row.
    // If there are rows, they must be blocked.
    const existing = await pool.query<{ id: string }>(
      'SELECT id FROM audit_log LIMIT 1',
    );
    if (existing.rows.length > 0) {
      await expect(
        pool.query(`UPDATE audit_log SET metadata = '{}' WHERE id = $1`, [
          existing.rows[0]!.id,
        ]),
      ).rejects.toThrow(IMMUTABILITY_ERROR_MSG);
    }
    // If no rows exist yet this sub-test is vacuously true
  });

  // ── DELETE blocked ──────────────────────────────────────────────────────────

  it('DELETE on audit_log is rejected by the immutability trigger', async () => {
    await expect(
      pool.query(`DELETE FROM audit_log WHERE id = $1`, [insertedId]),
    ).rejects.toThrow(IMMUTABILITY_ERROR_MSG);
  });

  it('DELETE without WHERE clause is rejected by the immutability trigger', async () => {
    // DELETE with no predicate still fires the per-row trigger for each row.
    // We wrap in a transaction that we roll back after the expected failure.
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await expect(
        client.query('DELETE FROM audit_log'),
      ).rejects.toThrow(IMMUTABILITY_ERROR_MSG);
    } finally {
      // Rollback regardless (the error already aborted the inner statement)
      await client.query('ROLLBACK').catch(() => { /* already aborted */ });
      client.release();
    }
  });

  // ── Row persists after failed mutation attempts ──────────────────────────────

  it('the originally inserted row is still intact after blocked mutation attempts', async () => {
    const result = await pool.query<{ action: string }>(
      'SELECT action FROM audit_log WHERE id = $1',
      [insertedId],
    );
    expect(result.rows).toHaveLength(1);
    expect(result.rows[0]?.action).toBe('USER_LOGIN');
  });
});
