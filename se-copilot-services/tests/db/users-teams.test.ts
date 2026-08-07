/**
 * Integration test: users and teams CRUD
 *
 * Verifies that the users and teams tables support full CRUD operations and
 * that constraints (FK, UNIQUE, NOT NULL) are enforced correctly.
 *
 * Prerequisites:
 *   - DATABASE_URL environment variable pointing to a test PostgreSQL 16 instance.
 *   - Migrations must have been applied (this suite runs them in beforeAll).
 *
 * Run:
 *   DATABASE_URL=postgresql://... npx jest tests/db/users-teams.test.ts
 */

import { Pool } from 'pg';
import { runMigrations } from '../../src/db/migrate';
import { TEST_TEAMS, TEST_USERS } from '../fixtures/seed-data';

// Unique suffix so this test suite's rows don't collide with other test runs
const SUFFIX = `crud_${Date.now()}`;

describe('users and teams CRUD (integration)', () => {
  let pool: Pool;
  let createdTeamId: string;
  let createdUserId: string;

  beforeAll(async () => {
    if (!process.env['DATABASE_URL']) {
      throw new Error('DATABASE_URL must be set to run integration tests');
    }
    pool = new Pool({ connectionString: process.env['DATABASE_URL'] });
    await runMigrations(pool);
  }, 60_000);

  afterAll(async () => {
    // Clean up rows created by this test suite (not seed data)
    if (pool) {
      await pool.query('DELETE FROM users WHERE google_sub LIKE $1', [`test_crud_%${SUFFIX}`]);
      await pool.query('DELETE FROM teams WHERE name LIKE $1', [`Test CRUD Team %${SUFFIX}`]);
      await pool.end();
    }
  });

  // ── Seed data verification ──────────────────────────────────────────────────

  it('seed teams are present after migration 003', async () => {
    const result = await pool.query<{ id: string; name: string }>(
      'SELECT id, name FROM teams WHERE id = ANY($1)',
      [TEST_TEAMS.map((t) => t.id)],
    );
    const names = result.rows.map((r) => r.name);
    expect(names).toContain('Engineering SE Team');
    expect(names).toContain('West Region SE Team');
  });

  it('seed users are present after migration 003', async () => {
    const result = await pool.query<{ google_sub: string }>(
      'SELECT google_sub FROM users WHERE id = ANY($1)',
      [TEST_USERS.map((u) => u.id)],
    );
    const subs = result.rows.map((r) => r.google_sub);
    TEST_USERS.forEach((u) => expect(subs).toContain(u.google_sub));
  });

  it('seed teams have manager_user_id set correctly', async () => {
    for (const team of TEST_TEAMS) {
      const result = await pool.query<{ manager_user_id: string | null }>(
        'SELECT manager_user_id FROM teams WHERE id = $1',
        [team.id],
      );
      expect(result.rows[0]?.manager_user_id).toBe(team.manager_user_id);
    }
  });

  // ── CREATE team ─────────────────────────────────────────────────────────────

  it('creates a new team', async () => {
    const result = await pool.query<{ id: string; name: string }>(`
      INSERT INTO teams (name)
      VALUES ($1)
      RETURNING id, name
    `, [`Test CRUD Team ${SUFFIX}`]);

    expect(result.rows).toHaveLength(1);
    expect(result.rows[0]?.id).toBeDefined();
    createdTeamId = result.rows[0]!.id;
  });

  // ── CREATE user ─────────────────────────────────────────────────────────────

  it('creates a new user with team assignment', async () => {
    const result = await pool.query<{ id: string; email: string; is_active: boolean }>(`
      INSERT INTO users (google_sub, email, display_name, roles, team_id)
      VALUES ($1, $2, $3, $4, $5)
      RETURNING id, email, is_active
    `, [
      `test_crud_${SUFFIX}`,
      `crud.test.${SUFFIX}@example.com`,
      'CRUD Test User',
      ['SE'],
      createdTeamId,
    ]);

    expect(result.rows).toHaveLength(1);
    expect(result.rows[0]?.email).toBe(`crud.test.${SUFFIX}@example.com`);
    expect(result.rows[0]?.is_active).toBe(true); // default value
    createdUserId = result.rows[0]!.id;
  });

  // ── READ ────────────────────────────────────────────────────────────────────

  it('reads the created user by ID', async () => {
    const result = await pool.query<{ id: string; display_name: string; roles: string[] }>(
      'SELECT id, display_name, roles FROM users WHERE id = $1',
      [createdUserId],
    );
    expect(result.rows).toHaveLength(1);
    expect(result.rows[0]?.display_name).toBe('CRUD Test User');
    expect(result.rows[0]?.roles).toEqual(['SE']);
  });

  it('reads the created team by ID', async () => {
    const result = await pool.query<{ id: string; name: string }>(
      'SELECT id, name FROM teams WHERE id = $1',
      [createdTeamId],
    );
    expect(result.rows).toHaveLength(1);
    expect(result.rows[0]?.name).toBe(`Test CRUD Team ${SUFFIX}`);
  });

  // ── UPDATE ──────────────────────────────────────────────────────────────────

  it('updates user display_name', async () => {
    const result = await pool.query<{ display_name: string }>(
      'UPDATE users SET display_name = $1, updated_at = now() WHERE id = $2 RETURNING display_name',
      ['CRUD Test User — Updated', createdUserId],
    );
    expect(result.rows[0]?.display_name).toBe('CRUD Test User — Updated');
  });

  it('updates user roles array', async () => {
    const result = await pool.query<{ roles: string[] }>(
      "UPDATE users SET roles = $1 WHERE id = $2 RETURNING roles",
      [['SE', 'SE_Manager'], createdUserId],
    );
    expect(result.rows[0]?.roles).toEqual(['SE', 'SE_Manager']);
  });

  it('updates user is_active to false (soft delete)', async () => {
    const result = await pool.query<{ is_active: boolean }>(
      'UPDATE users SET is_active = false WHERE id = $1 RETURNING is_active',
      [createdUserId],
    );
    expect(result.rows[0]?.is_active).toBe(false);
  });

  it('updates team name', async () => {
    const result = await pool.query<{ name: string }>(
      'UPDATE teams SET name = $1, updated_at = now() WHERE id = $2 RETURNING name',
      [`Test CRUD Team Updated ${SUFFIX}`, createdTeamId],
    );
    expect(result.rows[0]?.name).toBe(`Test CRUD Team Updated ${SUFFIX}`);
  });

  it('sets team manager_user_id to the created user', async () => {
    const result = await pool.query<{ manager_user_id: string }>(
      'UPDATE teams SET manager_user_id = $1 WHERE id = $2 RETURNING manager_user_id',
      [createdUserId, createdTeamId],
    );
    expect(result.rows[0]?.manager_user_id).toBe(createdUserId);
  });

  // ── CONSTRAINTS ─────────────────────────────────────────────────────────────

  it('rejects duplicate google_sub (UNIQUE constraint)', async () => {
    await expect(
      pool.query(`
        INSERT INTO users (google_sub, email)
        VALUES ($1, 'duplicate@example.com')
      `, [`test_crud_${SUFFIX}`]),
    ).rejects.toThrow(/unique/i);
  });

  it('rejects NULL action column in users (google_sub NOT NULL constraint)', async () => {
    await expect(
      pool.query(`INSERT INTO users (google_sub, email) VALUES (NULL, 'notnull@example.com')`),
    ).rejects.toThrow(/not.null|violates not-null/i);
  });

  it('rejects invalid team FK in users', async () => {
    await expect(
      pool.query(`
        INSERT INTO users (google_sub, email, team_id)
        VALUES ($1, $2, $3)
      `, [
        `test_crud_invalid_fk_${SUFFIX}`,
        `fktest.${SUFFIX}@example.com`,
        '00000000-dead-beef-0000-000000000000',
      ]),
    ).rejects.toThrow(/foreign key/i);
  });

  // ── DELETE ──────────────────────────────────────────────────────────────────

  it('deletes the created user', async () => {
    const result = await pool.query(
      'DELETE FROM users WHERE id = $1',
      [createdUserId],
    );
    expect(result.rowCount).toBe(1);
  });

  it('confirms the deleted user no longer exists', async () => {
    const result = await pool.query(
      'SELECT id FROM users WHERE id = $1',
      [createdUserId],
    );
    expect(result.rows).toHaveLength(0);
  });

  it('deletes the created team', async () => {
    const result = await pool.query(
      'DELETE FROM teams WHERE id = $1',
      [createdTeamId],
    );
    expect(result.rowCount).toBe(1);
  });
});
