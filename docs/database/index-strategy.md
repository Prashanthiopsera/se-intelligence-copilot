# SE Intelligence Copilot — Index Strategy

**Version:** 1.0.0  
**Status:** Draft  
**Database Engine:** PostgreSQL 16

---

## Overview

This document defines all database indexes, the query patterns they serve, and the rationale for each index type choice. Indexes must be created by WO-010 migration scripts in the order listed within each table section.

Index selection follows these principles:
- **B-tree** for equality, range, and sort operations on scalar columns.
- **BRIN** (Block Range INdex) for append-only, naturally-ordered timestamp columns where BRIN's small footprint provides adequate precision.
- **GIN** (Generalized Inverted Index) for JSONB containment queries and full-text search.
- **Partial indexes** to narrow index size to high-selectivity predicates (e.g., active-only rows).
- **Composite indexes** ordered by cardinality and query predicate specificity (high-cardinality equality column first, then range/sort column).

---

## `users` Table Indexes

### `users_google_workspace_id_uniq`

```sql
CREATE UNIQUE INDEX users_google_workspace_id_uniq
    ON users(google_workspace_id);
```

| Attribute | Value |
|---|---|
| Type | B-tree (Unique) |
| Columns | `google_workspace_id` |
| Query Pattern | OIDC token validation: `SELECT * FROM users WHERE google_workspace_id = $1` |
| Rationale | Login hotpath; must be O(log N). Unique constraint enforces single-identity-per-Google-account. |
| Estimated Selectivity | Very high (one row per Google account) |

### `users_team_id_idx`

```sql
CREATE INDEX users_team_id_idx
    ON users(team_id);
```

| Attribute | Value |
|---|---|
| Type | B-tree |
| Columns | `team_id` |
| Query Pattern | Manager dashboard: "list all SEs on my team": `SELECT * FROM users WHERE team_id = $1` |
| Rationale | FK lookup; no covering index needed — rows per team is small. |
| Estimated Selectivity | Medium (10–100 users per team) |

### `users_role_idx`

```sql
CREATE INDEX users_role_idx
    ON users(role);
```

| Attribute | Value |
|---|---|
| Type | B-tree |
| Columns | `role` |
| Query Pattern | Admin user management: `SELECT * FROM users WHERE role = $1` |
| Rationale | Low cardinality (5 role values) but access patterns justify a dedicated index for admin tooling. A partial index per role can replace this if most queries target a single role. |

---

## `teams` Table Indexes

### `teams_name_uniq`

```sql
CREATE UNIQUE INDEX teams_name_uniq
    ON teams(name);
```

| Attribute | Value |
|---|---|
| Type | B-tree (Unique) |
| Columns | `name` |
| Query Pattern | Admin lookup by team name; uniqueness enforcement |
| Rationale | Team names are user-visible identifiers; uniqueness required. |

### `teams_manager_user_id_idx`

```sql
CREATE INDEX teams_manager_user_id_idx
    ON teams(manager_user_id);
```

| Attribute | Value |
|---|---|
| Type | B-tree |
| Columns | `manager_user_id` |
| Query Pattern | "Find the team managed by user X": `SELECT * FROM teams WHERE manager_user_id = $1` |
| Rationale | Used by RBAC scoping at login to determine manager's team; called on every SE_Manager request. |

---

## `prospects` Table Indexes

### `prospects_linkedin_hash_uniq`

```sql
CREATE UNIQUE INDEX prospects_linkedin_hash_uniq
    ON prospects(linkedin_url_hash);
```

| Attribute | Value |
|---|---|
| Type | B-tree (Unique) |
| Columns | `linkedin_url_hash` |
| Query Pattern | Deduplication check before enrichment: `SELECT id FROM prospects WHERE linkedin_url_hash = $1` |
| Rationale | Because `linkedin_url_encrypted` uses random-IV encryption, direct equality lookup on ciphertext is impossible. An HMAC-SHA256 keyed digest stored in `linkedin_url_hash` enables O(log N) dedup without exposing plaintext. The unique constraint also prevents duplicate enrichment jobs. |
| Acceptance Criterion | Satisfies AC-5 requirement for `index on prospects(linkedin_url)` (implemented via hash for encrypted fields) |

### `prospects_retention_expires_at_idx`

```sql
CREATE INDEX prospects_retention_expires_at_idx
    ON prospects(retention_expires_at);
```

| Attribute | Value |
|---|---|
| Type | B-tree |
| Columns | `retention_expires_at` |
| Query Pattern | Nightly GDPR purge scheduler: `SELECT id FROM prospects WHERE retention_expires_at <= now()` |
| Rationale | Range query on timestamp; B-tree supports `<= now()` efficiently. |

---

## `prospect_briefs` Table Indexes

### `prospect_briefs_prospect_id_idx`

```sql
CREATE INDEX prospect_briefs_prospect_id_idx
    ON prospect_briefs(prospect_id);
```

| Attribute | Value |
|---|---|
| Type | B-tree |
| Columns | `prospect_id` |
| Query Pattern | "Fetch latest brief for prospect": `SELECT * FROM prospect_briefs WHERE prospect_id = $1 ORDER BY created_at DESC LIMIT 1` |
| Rationale | FK lookup; RESTRICT/CASCADE enforcement uses this index. |

### `prospect_briefs_prospect_created_idx`

```sql
CREATE INDEX prospect_briefs_prospect_created_idx
    ON prospect_briefs(prospect_id, created_at DESC);
```

| Attribute | Value |
|---|---|
| Type | B-tree (Composite) |
| Columns | `prospect_id`, `created_at DESC` |
| Query Pattern | Latest-brief query sorted by time; covers the FK lookup and sort in a single index scan |
| Rationale | Avoids a separate sort step on `created_at` when fetching the most recent brief per prospect. The `prospect_briefs_prospect_id_idx` and this index overlap; in production, keep the composite and drop the single-column FK index if confirmed via `EXPLAIN ANALYZE`. |

### `prospect_briefs_enrichment_data_gin`

```sql
CREATE INDEX prospect_briefs_enrichment_data_gin
    ON prospect_briefs USING gin(enrichment_data);
```

| Attribute | Value |
|---|---|
| Type | GIN |
| Columns | `enrichment_data` (JSONB) |
| Query Pattern | Analytics/admin queries: `SELECT * FROM prospect_briefs WHERE enrichment_data @> '{"normalized": {"industry": "Healthcare"}}'` |
| Rationale | GIN supports JSONB containment (`@>`), key existence (`?`, `?|`, `?&`) operators. B-tree cannot index JSONB; GIN is the correct type. |
| Acceptance Criterion | Satisfies AC-5 requirement for `GIN index on prospect_briefs.enrichment_data` |

---

## `engagements` Table Indexes

### `engagements_team_created_idx` ⭐ Critical

```sql
CREATE INDEX engagements_team_created_idx
    ON engagements(team_id, created_at DESC);
```

| Attribute | Value |
|---|---|
| Type | B-tree (Composite) |
| Columns | `team_id`, `created_at DESC` |
| Query Pattern | Manager dashboard — team-scoped engagement list: `SELECT * FROM engagements WHERE team_id = $1 ORDER BY created_at DESC LIMIT 50` |
| Rationale | This is the highest-traffic query on the platform — every SE_Manager page load executes it. The composite index covers both the equality filter on `team_id` and the sort on `created_at`, eliminating a heap sort. Index order: `team_id` first (equality; high selectivity per team), `created_at DESC` second (sort direction). |
| Acceptance Criterion | Satisfies AC-5 requirement for `composite index on engagements(team_id, created_at)` |

### `engagements_user_id_idx`

```sql
CREATE INDEX engagements_user_id_idx
    ON engagements(user_id);
```

| Attribute | Value |
|---|---|
| Type | B-tree |
| Columns | `user_id` |
| Query Pattern | SE "my engagements" view: `SELECT * FROM engagements WHERE user_id = $1 ORDER BY created_at DESC` |
| Rationale | FK lookup; SE's own-engagements query. RLS policy enforcement also uses this index. |

### `engagements_prospect_id_idx`

```sql
CREATE INDEX engagements_prospect_id_idx
    ON engagements(prospect_id);
```

| Attribute | Value |
|---|---|
| Type | B-tree |
| Columns | `prospect_id` |
| Query Pattern | Prospect purge-block check: `SELECT 1 FROM engagements WHERE prospect_id = $1 AND status = 'active' LIMIT 1` |
| Rationale | FK lookup for RESTRICT enforcement; also used to find all engagements for a prospect. Combined with `status` partial index below for purge-block check. |

### `engagements_active_prospect_idx` (Partial)

```sql
CREATE INDEX engagements_active_prospect_idx
    ON engagements(prospect_id)
    WHERE status = 'active';
```

| Attribute | Value |
|---|---|
| Type | B-tree (Partial) |
| Columns | `prospect_id` |
| WHERE clause | `status = 'active'` |
| Query Pattern | GDPR purge pre-check: `SELECT 1 FROM engagements WHERE prospect_id = $1 AND status = 'active' LIMIT 1` |
| Rationale | Partial index on active-only rows dramatically reduces index size (most engagements will transition to non-active states over time). Faster than a full `prospect_id + status` composite for this specific purge-block query. |

### `engagements_status_idx`

```sql
CREATE INDEX engagements_status_idx
    ON engagements(status);
```

| Attribute | Value |
|---|---|
| Type | B-tree |
| Columns | `status` |
| Query Pattern | Analytics: count engagements by status; Pre_Sales_Leader aggregate dashboard |
| Rationale | Low cardinality (5 values) but supports aggregate queries. Consider replacing with per-status partial indexes if specific status queries dominate. |

---

## `demo_scripts` Table Indexes

### `demo_scripts_engagement_id_idx`

```sql
CREATE INDEX demo_scripts_engagement_id_idx
    ON demo_scripts(engagement_id);
```

| Attribute | Value |
|---|---|
| Type | B-tree |
| Columns | `engagement_id` |
| Query Pattern | "Fetch all script versions for an engagement": `SELECT * FROM demo_scripts WHERE engagement_id = $1 ORDER BY version DESC` |
| Rationale | FK lookup; CASCADE delete enforcement. |

### `demo_scripts_content_gin`

```sql
CREATE INDEX demo_scripts_content_gin
    ON demo_scripts USING gin(content);
```

| Attribute | Value |
|---|---|
| Type | GIN |
| Columns | `content` (JSONB) |
| Query Pattern | Admin/compliance search: `SELECT * FROM demo_scripts WHERE content @> '{"metadata": {"persona_type": "CISO"}}'` |
| Rationale | GIN for JSONB containment queries. |

---

## `knowledge_documents` Table Indexes

### `knowledge_documents_storage_key_uniq`

```sql
CREATE UNIQUE INDEX knowledge_documents_storage_key_uniq
    ON knowledge_documents(object_storage_key);
```

| Attribute | Value |
|---|---|
| Type | B-tree (Unique) |
| Columns | `object_storage_key` |
| Query Pattern | Dedup check on document ingestion |
| Rationale | Prevents duplicate object storage keys; ensures one metadata record per stored document. |

### `knowledge_documents_source_type_idx`

```sql
CREATE INDEX knowledge_documents_source_type_idx
    ON knowledge_documents(source_type);
```

| Attribute | Value |
|---|---|
| Type | B-tree |
| Columns | `source_type` |
| Query Pattern | Admin list by type: `SELECT * FROM knowledge_documents WHERE source_type = $1` |

### `knowledge_documents_classification_idx`

```sql
CREATE INDEX knowledge_documents_classification_idx
    ON knowledge_documents(classification);
```

| Attribute | Value |
|---|---|
| Type | B-tree |
| Columns | `classification` |
| Query Pattern | Compliance queries: "list all Confidential documents" |

### `knowledge_documents_rbac_tags_gin`

```sql
CREATE INDEX knowledge_documents_rbac_tags_gin
    ON knowledge_documents USING gin(rbac_tags);
```

| Attribute | Value |
|---|---|
| Type | GIN |
| Columns | `rbac_tags` (JSONB) |
| Query Pattern | RBAC filtering: `SELECT * FROM knowledge_documents WHERE rbac_tags @> '{"roles": ["SE"]}'` |
| Rationale | GIN for JSONB containment; enables server-side RBAC tag filtering without full table scans. |

---

## `audit_log` Table Indexes

### `audit_log_created_at_brin` ⭐ Critical

```sql
CREATE INDEX audit_log_created_at_brin
    ON audit_log USING brin(created_at);
```

| Attribute | Value |
|---|---|
| Type | BRIN |
| Columns | `created_at` |
| Query Pattern | Compliance time-range queries: `SELECT * FROM audit_log WHERE created_at BETWEEN $1 AND $2` |
| Rationale | `audit_log` is strictly append-only with `created_at` set to `now()` — values are naturally correlated with physical row order. BRIN is highly efficient (minimal storage overhead) and performs well for range queries on append-only sequential data. B-tree would be wasteful for a table that only grows. |
| Acceptance Criterion | Satisfies AC-5 requirement for `BRIN index on audit_log(created_at)` |

### `audit_log_actor_created_idx` ⭐ Critical

```sql
CREATE INDEX audit_log_actor_created_idx
    ON audit_log(actor_id, created_at DESC);
```

| Attribute | Value |
|---|---|
| Type | B-tree (Composite) |
| Columns | `actor_id`, `created_at DESC` |
| Query Pattern | Per-actor audit trail: `SELECT * FROM audit_log WHERE actor_id = $1 ORDER BY created_at DESC LIMIT 100` |
| Rationale | Compliance and DSR audit trail lookup for a specific user. Composite covers equality on `actor_id` and sort on `created_at`. |
| Acceptance Criterion | Satisfies AC-5 requirement for `index on audit_log(created_at, actor_id)` |

### `audit_log_resource_idx`

```sql
CREATE INDEX audit_log_resource_idx
    ON audit_log(resource_type, resource_id);
```

| Attribute | Value |
|---|---|
| Type | B-tree (Composite) |
| Columns | `resource_type`, `resource_id` |
| Query Pattern | "Audit history for this prospect/engagement": `SELECT * FROM audit_log WHERE resource_type = 'prospect' AND resource_id = $1 ORDER BY created_at DESC` |
| Rationale | Resource-scoped audit trail; used by Compliance_Officer during DSR investigations. |

### `audit_log_operation_idx`

```sql
CREATE INDEX audit_log_operation_idx
    ON audit_log(operation);
```

| Attribute | Value |
|---|---|
| Type | B-tree |
| Columns | `operation` |
| Query Pattern | Compliance filter: `SELECT * FROM audit_log WHERE operation = 'dsr_erase'` |
| Rationale | Low cardinality (9 operation values) but supports targeted compliance reporting. |

### `audit_log_event_id_uniq`

```sql
CREATE UNIQUE INDEX audit_log_event_id_uniq
    ON audit_log(event_id);
```

| Attribute | Value |
|---|---|
| Type | B-tree (Unique) |
| Columns | `event_id` |
| Query Pattern | Idempotency dedup: `INSERT INTO audit_log ... ON CONFLICT (event_id) DO NOTHING` |
| Rationale | Prevents duplicate audit entries if the application retries after a transient failure. |

---

## Index Summary Table

| Table | Index Name | Type | Columns | Purpose |
|---|---|---|---|---|
| `users` | `users_google_workspace_id_uniq` | B-tree Unique | `google_workspace_id` | OIDC login lookup |
| `users` | `users_team_id_idx` | B-tree | `team_id` | Team membership queries |
| `users` | `users_role_idx` | B-tree | `role` | Admin user management |
| `teams` | `teams_name_uniq` | B-tree Unique | `name` | Uniqueness; admin lookup |
| `teams` | `teams_manager_user_id_idx` | B-tree | `manager_user_id` | RBAC team resolution |
| `prospects` | `prospects_linkedin_hash_uniq` | B-tree Unique | `linkedin_url_hash` | Deduplication |
| `prospects` | `prospects_retention_expires_at_idx` | B-tree | `retention_expires_at` | GDPR purge scheduler |
| `prospect_briefs` | `prospect_briefs_prospect_id_idx` | B-tree | `prospect_id` | FK lookup |
| `prospect_briefs` | `prospect_briefs_prospect_created_idx` | B-tree Composite | `prospect_id`, `created_at DESC` | Latest brief fetch |
| `prospect_briefs` | `prospect_briefs_enrichment_data_gin` | GIN | `enrichment_data` | JSONB containment queries |
| `engagements` | `engagements_team_created_idx` ⭐ | B-tree Composite | `team_id`, `created_at DESC` | Manager dashboard (hotpath) |
| `engagements` | `engagements_user_id_idx` | B-tree | `user_id` | SE own-engagements view |
| `engagements` | `engagements_prospect_id_idx` | B-tree | `prospect_id` | FK / purge-block check |
| `engagements` | `engagements_active_prospect_idx` | B-tree Partial | `prospect_id WHERE status='active'` | GDPR purge-block efficiency |
| `engagements` | `engagements_status_idx` | B-tree | `status` | Analytics aggregates |
| `demo_scripts` | `demo_scripts_engagement_id_idx` | B-tree | `engagement_id` | FK lookup |
| `demo_scripts` | `demo_scripts_content_gin` | GIN | `content` | JSONB queries |
| `knowledge_documents` | `knowledge_documents_storage_key_uniq` | B-tree Unique | `object_storage_key` | Ingestion dedup |
| `knowledge_documents` | `knowledge_documents_source_type_idx` | B-tree | `source_type` | Admin filtering |
| `knowledge_documents` | `knowledge_documents_classification_idx` | B-tree | `classification` | Compliance queries |
| `knowledge_documents` | `knowledge_documents_rbac_tags_gin` | GIN | `rbac_tags` | RBAC tag filtering |
| `audit_log` | `audit_log_created_at_brin` ⭐ | BRIN | `created_at` | Time-range compliance queries |
| `audit_log` | `audit_log_actor_created_idx` ⭐ | B-tree Composite | `actor_id`, `created_at DESC` | Per-actor audit trail |
| `audit_log` | `audit_log_resource_idx` | B-tree Composite | `resource_type`, `resource_id` | Resource audit history |
| `audit_log` | `audit_log_operation_idx` | B-tree | `operation` | Compliance operation filter |
| `audit_log` | `audit_log_event_id_uniq` | B-tree Unique | `event_id` | Idempotency dedup |

---

## Index Maintenance Notes

- **`CONCURRENTLY`**: All production index creation must use `CREATE INDEX CONCURRENTLY` to avoid table locks. This is documented in the WO-010 migration scripts.
- **GIN index bloat**: GIN indexes grow as JSONB payloads evolve. Schedule `REINDEX CONCURRENTLY` quarterly or when bloat exceeds 20% (monitored via `pg_stat_user_indexes`).
- **BRIN precision**: `audit_log_created_at_brin` uses the default `pages_per_range = 128`. If time-range query performance degrades as the table grows past 100M rows, reduce `pages_per_range` to 32 via `ALTER INDEX ... SET (pages_per_range = 32)`.
- **Partial index pruning**: `engagements_active_prospect_idx` covers `status = 'active'` only. As the platform matures, add `engagements_closed_prospect_idx` for `status IN ('won','lost')` if DSR historical queries become common.
- **`pg_stat_statements`**: Enable `pg_stat_statements` extension (listed in required extensions) to monitor slow queries and validate that index hot paths are being used. Run `EXPLAIN (ANALYZE, BUFFERS)` on all queries above after initial data load.
