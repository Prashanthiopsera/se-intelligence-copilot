# Database Setup Guide

## Requirements

| Requirement | Minimum Version / Value |
|-------------|------------------------|
| PostgreSQL  | **16** (required for all features; earlier versions untested) |
| Extension   | `pgcrypto` (bundled with standard PostgreSQL distributions) |
| Application DB role | `INSERT` on `audit_log`, full CRUD on `users`/`teams`/`schema_migrations` |

## PostgreSQL Role Permissions

The application database role **must not** have `UPDATE` or `DELETE` privileges on
`audit_log` — the database-level trigger already blocks those operations for any role,
but removing the grants adds defence-in-depth (SOC 2 control).

```sql
-- Create the application role
CREATE ROLE se_copilot_app WITH LOGIN PASSWORD '<strong-password>';

-- Grant schema usage
GRANT USAGE ON SCHEMA public TO se_copilot_app;

-- audit_log: INSERT only (the trigger blocks UPDATE/DELETE for all roles)
GRANT INSERT, SELECT ON TABLE audit_log TO se_copilot_app;

-- Full CRUD on the other tables
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE users   TO se_copilot_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE teams   TO se_copilot_app;
GRANT SELECT, INSERT                 ON TABLE schema_migrations TO se_copilot_app;

-- Sequences (needed for SERIAL columns)
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO se_copilot_app;
```

A separate role with full DBA rights is used to run migrations in CI/CD:

```sql
CREATE ROLE se_copilot_migrator WITH LOGIN PASSWORD '<strong-password>';
GRANT ALL PRIVILEGES ON DATABASE se_copilot TO se_copilot_migrator;
```

## Required Extension

```sql
CREATE EXTENSION IF NOT EXISTS pgcrypto;
```

This is handled automatically by `migrations/001_create_audit_log.sql`.
The database user running migrations must have `SUPERUSER` or the `pg_extension` role.

## Environment Variables

| Variable       | Required | Description |
|----------------|----------|-------------|
| `DATABASE_URL` | Yes      | Full PostgreSQL connection string, e.g. `postgresql://user:pass@host:5432/dbname` |
| `NODE_ENV`     | No       | Set to `production` to require SSL with full certificate verification |
| `DATABASE_SSL` | No       | Set to `true` in non-production environments to enable SSL without strict cert verification |

### Example `.env` (development)

```
DATABASE_URL=postgresql://se_copilot_app:dev_password@localhost:5432/se_copilot_dev
NODE_ENV=development
```

### Example `.env` (production)

```
DATABASE_URL=postgresql://se_copilot_app:<secret>@db.internal:5432/se_copilot
NODE_ENV=production
```

SSL is automatically enforced in production mode (`rejectUnauthorized: true`).

## Running Migrations

```bash
# Apply all pending migrations
DATABASE_URL=postgresql://... npx ts-node src/db/migrate.ts

# Or via npm script
DATABASE_URL=postgresql://... npm run migrate
```

Migrations are **idempotent** — they can be re-run safely. Applied migrations are
tracked in the `schema_migrations` table and will not be executed a second time.

## Running Integration Tests

```bash
# All integration tests (serially against a single DB)
DATABASE_URL=postgresql://... npm run test:integration

# Or directly via Jest
DATABASE_URL=postgresql://... npx jest --testPathPattern='tests/db' --runInBand
```

> **Important:** Integration tests apply migrations (including seed data from
> `003_seed_test_data.sql`) to the target database. Use a dedicated test database —
> never point tests at a production or staging database.

## Data Classification

| Table       | Column        | Classification | Basis |
|-------------|---------------|----------------|-------|
| `audit_log` | `actor_email` | Confidential   | PII — authenticated actor email |
| `users`     | `email`       | Confidential   | PII — user email address |
| `audit_log` | (whole table) | Restricted     | SOC 2 audit record; ≥1 year retention required |
| `users`     | (whole table) | Confidential   | Account lifetime retention |
| `teams`     | (whole table) | Internal       | Account lifetime retention |

## Retention Policy

- `audit_log` rows **must be retained for a minimum of 1 year** per SOC 2 and GDPR
  audit logging requirements.
- Automated purge of rows older than the retention period is **out of scope** for this
  work order and will be implemented in a future work order.
- No `DELETE` or `UPDATE` operations should ever be issued against `audit_log` — any
  such attempt will raise a PostgreSQL exception via the `audit_log_immutability` trigger.

## Immutability Control

The `audit_log` table enforces append-only semantics at the **database level** via a
`BEFORE UPDATE OR DELETE` trigger (`audit_log_immutability`). This is a SOC 2 control
that cannot be bypassed at the application level.

Any attempt to `UPDATE` or `DELETE` an `audit_log` row — from any application, tool,
or role — will raise:

```
ERROR: audit_log is immutable — updates and deletes are prohibited
```

The only operations permitted on `audit_log` are:
- `INSERT` (append new records)
- `SELECT` (read records)
