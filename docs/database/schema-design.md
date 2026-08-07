# SE Intelligence Copilot — PostgreSQL 16 Core Schema Design

**Version:** 1.0.0  
**Status:** Draft — awaiting engineering lead and compliance/security review  
**Database Engine:** PostgreSQL 16 (cloud-agnostic standard SQL)  
**Extensions Required:** `pgcrypto`, `pg_stat_statements`, `btree_gin`

---

## Table of Contents

1. [Overview](#overview)
2. [Design Principles](#design-principles)
3. [Entity Definitions](#entity-definitions)
   - [users](#1-users)
   - [teams](#2-teams)
   - [prospects](#3-prospects)
   - [prospect_briefs](#4-prospect_briefs)
   - [engagements](#5-engagements)
   - [demo_scripts](#6-demo_scripts)
   - [knowledge_documents](#7-knowledge_documents)
   - [audit_log](#8-audit_log)
4. [Relationships Summary](#relationships-summary)
5. [RBAC Query Scoping Rules](#rbac-query-scoping-rules)
6. [Cryptographic Erasure Strategy](#cryptographic-erasure-strategy)
7. [Retention Policy Summary](#retention-policy-summary)
8. [pgcrypto Extension Usage](#pgcrypto-extension-usage)
9. [Row-Level Security Patterns](#row-level-security-patterns)
10. [Edge Cases and Design Decisions](#edge-cases-and-design-decisions)
11. [Synthetic Seed Data Specification](#synthetic-seed-data-specification)

---

## Overview

This document is the single source of truth for the SE Intelligence Copilot relational schema. It defines all eight core entities, their column definitions, data classification annotations, foreign key relationships, retention policies, and RBAC enforcement patterns. All downstream migration scripts (WO-010), ORM models, and service data-access patterns must conform to this design.

The schema enforces:
- **Compliance-by-design**: every PII column is tagged `Confidential` and earmarked for `pgcrypto` field-level encryption.
- **Deny-by-default RBAC**: team-scoped foreign keys on `engagements` support row-level security policies for each role.
- **Immutable audit trail**: `audit_log` is append-only with no `UPDATE`/`DELETE` grants.
- **GDPR cryptographic erasure**: per-subject encryption keys allow erasure without physical row deletion.

---

## Design Principles

| # | Principle | Rationale |
|---|-----------|-----------|
| 1 | **PII field-level encryption** | `pgcrypto` with per-subject keys encrypts all PII at the database layer, satisfying A04 Cryptographic Failures policy. |
| 2 | **UUID primary keys** | UUIDs (`gen_random_uuid()`) avoid enumeration attacks and support cross-service record references in the audit log after source-entity purge. |
| 3 | **Immutable audit_log** | `audit_log` has no `UPDATE`/`DELETE` at the DB layer (REVOKE grants); records survive prospect/user purges via soft foreign keys (`actor_id`, `resource_id` are stored as `uuid` text, not FK-constrained). |
| 4 | **JSONB for flexible structures** | `prospect_briefs.enrichment_data` and `demo_scripts.content` use JSONB with documented wrapper schemas to accommodate vendor-agnostic enrichment and evolving script sections without schema migrations. |
| 5 | **Snapshot team_id on engagements** | `engagements.team_id` is set at creation time and is immutable. If an SE changes teams, historical engagements retain the original team context. |
| 6 | **Soft foreign references in audit_log** | `audit_log.actor_id` and `audit_log.resource_id` are `UUID` columns but carry NO database-level FK constraint. This preserves audit trail integrity when source entities are purged (GDPR erasure). |

---

## Entity Definitions

### 1. `users`

Stores authenticated SE/Manager/Admin accounts federated through Google Workspace OIDC.

**Retention:** Account lifetime (purge on offboarding; PII columns wiped via cryptographic erasure).

```sql
CREATE TABLE users (
    id                  UUID        NOT NULL DEFAULT gen_random_uuid(),
    email_encrypted     BYTEA       NOT NULL,           -- pgcrypto encrypted; PII
    name_encrypted      BYTEA       NOT NULL,           -- pgcrypto encrypted; PII
    google_workspace_id VARCHAR(255) NOT NULL,          -- Opaque sub claim from Google OIDC
    role                VARCHAR(50)  NOT NULL           -- CHECK constraint below
                        CHECK (role IN ('SE','SE_Manager','Pre_Sales_Leader','Compliance_Officer','Admin')),
    team_id             UUID        NULL                -- FK → teams(id); NULL until team assignment
                        REFERENCES teams(id) ON DELETE SET NULL,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT users_pkey PRIMARY KEY (id),
    CONSTRAINT users_google_workspace_id_uniq UNIQUE (google_workspace_id)
);
```

| Column | Type | Nullable | Default | Data Classification | Encryption | Notes |
|--------|------|----------|---------|---------------------|------------|-------|
| `id` | UUID | NOT NULL | `gen_random_uuid()` | Internal | None | Primary key |
| `email_encrypted` | BYTEA | NOT NULL | — | **Confidential / PII** | pgcrypto per-subject key | Decrypted in application layer only |
| `name_encrypted` | BYTEA | NOT NULL | — | **Confidential / PII** | pgcrypto per-subject key | |
| `google_workspace_id` | VARCHAR(255) | NOT NULL | — | Internal | None | Unique; opaque OIDC `sub` claim; not PII per Google ToS |
| `role` | VARCHAR(50) | NOT NULL | — | Internal | None | Enum-constrained |
| `team_id` | UUID | NULL | NULL | Internal | None | FK to `teams`; nullable for unassigned users |
| `created_at` | TIMESTAMPTZ | NOT NULL | `now()` | Internal | None | |
| `updated_at` | TIMESTAMPTZ | NOT NULL | `now()` | Internal | None | Application must update on every write |

**Indexes:**
- `UNIQUE (google_workspace_id)` — fast OIDC login lookup
- `INDEX users_team_id_idx ON users(team_id)` — manager dashboard queries

---

### 2. `teams`

Organizational units owning a pool of SEs. Manager is always a `users` record with `role = 'SE_Manager'`.

**Retention:** Account/org lifetime.

```sql
CREATE TABLE teams (
    id              UUID        NOT NULL DEFAULT gen_random_uuid(),
    name            VARCHAR(255) NOT NULL,
    manager_user_id UUID        NULL
                    REFERENCES users(id) ON DELETE SET NULL,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT teams_pkey PRIMARY KEY (id),
    CONSTRAINT teams_name_uniq UNIQUE (name)
);
```

| Column | Type | Nullable | Default | Data Classification | Encryption | Notes |
|--------|------|----------|---------|---------------------|------------|-------|
| `id` | UUID | NOT NULL | `gen_random_uuid()` | Internal | None | Primary key |
| `name` | VARCHAR(255) | NOT NULL | — | Internal | None | Team display name; unique across org |
| `manager_user_id` | UUID | NULL | NULL | Internal | None | FK → `users`; SET NULL on manager departure |
| `created_at` | TIMESTAMPTZ | NOT NULL | `now()` | Internal | None | |

**Indexes:**
- `INDEX teams_manager_user_id_idx ON teams(manager_user_id)` — reverse-lookup manager's team

---

### 3. `prospects`

Stores enriched prospect records. All direct identifiers are encrypted. LinkedIn URL stored encrypted for deduplication; application-layer decryption required for comparison.

**Retention:** GDPR retention window; `retention_expires_at` is the purge deadline. Purge is blocked if an active engagement references this record (see edge cases).

```sql
CREATE TABLE prospects (
    id                      UUID        NOT NULL DEFAULT gen_random_uuid(),
    linkedin_url_encrypted  BYTEA       NOT NULL,     -- pgcrypto; PII; used for dedup via hash index
    linkedin_url_hash       BYTEA       NOT NULL,     -- pgcrypto HMAC-SHA256 of plaintext URL; dedup key
    name_encrypted          BYTEA       NOT NULL,     -- pgcrypto; PII
    email_encrypted         BYTEA       NULL,         -- pgcrypto; PII; optional
    company_encrypted       BYTEA       NOT NULL,     -- pgcrypto; PII
    created_at              TIMESTAMPTZ NOT NULL DEFAULT now(),
    retention_expires_at    TIMESTAMPTZ NOT NULL,     -- Set by application per GDPR window
    CONSTRAINT prospects_pkey PRIMARY KEY (id),
    CONSTRAINT prospects_linkedin_hash_uniq UNIQUE (linkedin_url_hash)
);
```

| Column | Type | Nullable | Default | Data Classification | Encryption | Notes |
|--------|------|----------|---------|---------------------|------------|-------|
| `id` | UUID | NOT NULL | `gen_random_uuid()` | Internal | None | Primary key |
| `linkedin_url_encrypted` | BYTEA | NOT NULL | — | **Confidential / PII** | pgcrypto per-subject key | Ciphertext; not directly queryable |
| `linkedin_url_hash` | BYTEA | NOT NULL | — | **Confidential** | HMAC-SHA256 (keyed hash) | Deterministic dedup key; no plaintext exposed |
| `name_encrypted` | BYTEA | NOT NULL | — | **Confidential / PII** | pgcrypto per-subject key | |
| `email_encrypted` | BYTEA | NULL | NULL | **Confidential / PII** | pgcrypto per-subject key | Optional; may not be available from all enrichment providers |
| `company_encrypted` | BYTEA | NOT NULL | — | **Confidential / PII** | pgcrypto per-subject key | Company name is considered PII in GDPR context |
| `created_at` | TIMESTAMPTZ | NOT NULL | `now()` | Internal | None | |
| `retention_expires_at` | TIMESTAMPTZ | NOT NULL | — | Internal | None | Application enforces purge job; blocking check for active engagement |

**Indexes:**
- `UNIQUE (linkedin_url_hash)` — deterministic dedup without decryption
- `INDEX prospects_retention_expires_at_idx ON prospects(retention_expires_at)` — purge scheduler queries

> **Deduplication Strategy:** Because `linkedin_url_encrypted` is random-IV encrypted (non-deterministic), a direct equality lookup is impossible. Instead, the application computes an HMAC-SHA256 of the plaintext LinkedIn URL using a stable per-environment key before write. `linkedin_url_hash` stores this keyed digest, enabling a fast `=` lookup for dedup without storing plaintext. The HMAC key is rotated via the Secrets Manager with a re-hash migration procedure.

> **Prospect URL Change Edge Case:** If a prospect's LinkedIn URL changes (profile URL migration), a new `prospects` row is created with the new hash. The application links both records via a `prospect_aliases` join table (future WO scope). The old row retains its `retention_expires_at` and purges independently.

---

### 4. `prospect_briefs`

Stores the assembled AI-generated brief for a prospect, including normalized enrichment data and confidence scoring. The `enrichment_data` JSONB column uses the normalized wrapper pattern to support any current or future enrichment provider.

**Retention:** Tied to parent prospect's `retention_expires_at`. Cascade-purge with prospect.

```sql
CREATE TABLE prospect_briefs (
    id                  UUID        NOT NULL DEFAULT gen_random_uuid(),
    prospect_id         UUID        NOT NULL
                        REFERENCES prospects(id) ON DELETE CASCADE,
    enrichment_data     JSONB       NOT NULL DEFAULT '{}',  -- See jsonb-schemas.md
    confidence_score    NUMERIC(4,3) NOT NULL               -- 0.000–1.000
                        CHECK (confidence_score >= 0 AND confidence_score <= 1),
    source_attribution  JSONB       NOT NULL DEFAULT '{}',  -- Per-field provider attribution map
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT prospect_briefs_pkey PRIMARY KEY (id)
);
```

| Column | Type | Nullable | Default | Data Classification | Encryption | Notes |
|--------|------|----------|---------|---------------------|------------|-------|
| `id` | UUID | NOT NULL | `gen_random_uuid()` | Internal | None | Primary key |
| `prospect_id` | UUID | NOT NULL | — | Internal | None | FK → `prospects(id)`; CASCADE delete |
| `enrichment_data` | JSONB | NOT NULL | `'{}'` | **Confidential** | None (parent row encrypted at application layer) | See [jsonb-schemas.md](jsonb-schemas.md) for structure |
| `confidence_score` | NUMERIC(4,3) | NOT NULL | — | Internal | None | Aggregated waterfall confidence 0.000–1.000 |
| `source_attribution` | JSONB | NOT NULL | `'{}'` | Internal | None | Map of field → provider name+URL |
| `created_at` | TIMESTAMPTZ | NOT NULL | `now()` | Internal | None | New row per re-enrichment; no UPDATE |

**Indexes:**
- `INDEX prospect_briefs_prospect_id_idx ON prospect_briefs(prospect_id)` — FK lookup
- `GIN INDEX prospect_briefs_enrichment_data_gin ON prospect_briefs USING gin(enrichment_data)` — JSONB query support

> **Note:** `enrichment_data` contains derived PII (name, company, title) within the JSONB structure. Application-layer RBAC must restrict reads; the column itself carries a `Confidential` classification.

---

### 5. `engagements`

Tracks the lifecycle of an SE's work on a prospect. `team_id` is a snapshot at creation time — immutable by design.

**Retention:** 2 years from `created_at`.

```sql
CREATE TABLE engagements (
    id          UUID        NOT NULL DEFAULT gen_random_uuid(),
    prospect_id UUID        NOT NULL
                REFERENCES prospects(id) ON DELETE RESTRICT,  -- Block prospect purge if active engagement
    user_id     UUID        NOT NULL
                REFERENCES users(id) ON DELETE RESTRICT,
    team_id     UUID        NOT NULL,                         -- Snapshot; no FK constraint to allow team deletion without cascade
    status      VARCHAR(50)  NOT NULL DEFAULT 'active'
                CHECK (status IN ('active','won','lost','stalled','archived')),
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT engagements_pkey PRIMARY KEY (id)
);
```

| Column | Type | Nullable | Default | Data Classification | Encryption | Notes |
|--------|------|----------|---------|---------------------|------------|-------|
| `id` | UUID | NOT NULL | `gen_random_uuid()` | Internal | None | Primary key |
| `prospect_id` | UUID | NOT NULL | — | Internal | None | FK → `prospects`; RESTRICT blocks prospect purge while engagement is active |
| `user_id` | UUID | NOT NULL | — | Internal | None | FK → `users`; the SE who owns this engagement |
| `team_id` | UUID | NOT NULL | — | Internal | None | Snapshotted at creation; no FK constraint (immutable historical record) |
| `status` | VARCHAR(50) | NOT NULL | `'active'` | Internal | None | Lifecycle enum |
| `created_at` | TIMESTAMPTZ | NOT NULL | `now()` | Internal | None | |
| `updated_at` | TIMESTAMPTZ | NOT NULL | `now()` | Internal | None | |

**Indexes:**
- `COMPOSITE INDEX engagements_team_created_idx ON engagements(team_id, created_at DESC)` — manager dashboard team-scoped queries
- `INDEX engagements_user_id_idx ON engagements(user_id)` — SE own-engagements queries
- `INDEX engagements_prospect_id_idx ON engagements(prospect_id)` — FK lookup
- `INDEX engagements_status_idx ON engagements(status) WHERE status = 'active'` — partial index for active-engagement purge-block check

> **Team Snapshot Decision:** `team_id` is stored without a FK constraint. This means if a team is dissolved, the engagement's `team_id` value becomes an orphaned UUID — preserved as a historical fact. Dashboard queries join `teams` LEFT OUTER to handle this gracefully.

---

### 6. `demo_scripts`

Stores versioned, structured demo scripts generated for an engagement. The `content` JSONB column follows the documented section-based schema.

**Retention:** Tied to parent engagement's 2-year retention. Cascade-purge with engagement if engagement purge is ever triggered; otherwise retained for engagement lifetime.

```sql
CREATE TABLE demo_scripts (
    id              UUID        NOT NULL DEFAULT gen_random_uuid(),
    engagement_id   UUID        NOT NULL
                    REFERENCES engagements(id) ON DELETE CASCADE,
    content         JSONB       NOT NULL DEFAULT '{}',   -- See jsonb-schemas.md
    version         INTEGER     NOT NULL DEFAULT 1
                    CHECK (version >= 1),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT demo_scripts_pkey PRIMARY KEY (id)
);
```

| Column | Type | Nullable | Default | Data Classification | Encryption | Notes |
|--------|------|----------|---------|---------------------|------------|-------|
| `id` | UUID | NOT NULL | `gen_random_uuid()` | Internal | None | Primary key |
| `engagement_id` | UUID | NOT NULL | — | Internal | None | FK → `engagements(id)`; CASCADE on engagement purge |
| `content` | JSONB | NOT NULL | `'{}'` | **Confidential** | None | Contains prospect-tailored content derived from PII; see [jsonb-schemas.md](jsonb-schemas.md) |
| `version` | INTEGER | NOT NULL | 1 | Internal | None | Incremented per regeneration; previous versions are retained (no UPDATE of content) |
| `created_at` | TIMESTAMPTZ | NOT NULL | `now()` | Internal | None | |
| `updated_at` | TIMESTAMPTZ | NOT NULL | `now()` | Internal | None | Updated when SE edits script sections |

**Indexes:**
- `INDEX demo_scripts_engagement_id_idx ON demo_scripts(engagement_id)` — FK lookup
- `GIN INDEX demo_scripts_content_gin ON demo_scripts USING gin(content)` — JSONB search support

---

### 7. `knowledge_documents`

Stores metadata for internal knowledge base documents (battle cards, product docs). The raw content lives in object storage; this table holds the searchable metadata and RBAC tags.

**Retention:** Content lifetime (managed by admin; no automatic expiry). Deprecated documents are soft-deleted via `classification = 'archived'` pattern or a separate `deprecated_at` column in future WO scope.

```sql
CREATE TABLE knowledge_documents (
    id                  UUID        NOT NULL DEFAULT gen_random_uuid(),
    title               VARCHAR(512) NOT NULL,
    source_type         VARCHAR(50)  NOT NULL
                        CHECK (source_type IN ('battle_card','product_doc','pricing_sheet','case_study','competitive_intel','other')),
    object_storage_key  VARCHAR(1024) NOT NULL,             -- Path in object storage (S3/GCS/Azure Blob)
    classification      VARCHAR(50)  NOT NULL DEFAULT 'Internal'
                        CHECK (classification IN ('Public','Internal','Confidential','Restricted')),
    rbac_tags           JSONB        NOT NULL DEFAULT '{}', -- Role/team visibility filter
    created_at          TIMESTAMPTZ  NOT NULL DEFAULT now(),
    CONSTRAINT knowledge_documents_pkey PRIMARY KEY (id),
    CONSTRAINT knowledge_documents_storage_key_uniq UNIQUE (object_storage_key)
);
```

| Column | Type | Nullable | Default | Data Classification | Encryption | Notes |
|--------|------|----------|---------|---------------------|------------|-------|
| `id` | UUID | NOT NULL | `gen_random_uuid()` | Internal | None | Primary key |
| `title` | VARCHAR(512) | NOT NULL | — | Internal | None | Human-readable document name |
| `source_type` | VARCHAR(50) | NOT NULL | — | Internal | None | Document category enum |
| `object_storage_key` | VARCHAR(1024) | NOT NULL | — | Internal | None | Unique storage path; application resolves to pre-signed URL |
| `classification` | VARCHAR(50) | NOT NULL | `'Internal'` | Internal | None | Table-level classification label |
| `rbac_tags` | JSONB | NOT NULL | `'{}'` | Internal | None | Qdrant-mirrored payload; format: `{"roles": ["SE"], "teams": ["all"]}` |
| `created_at` | TIMESTAMPTZ | NOT NULL | `now()` | Internal | None | |

**Indexes:**
- `INDEX knowledge_documents_source_type_idx ON knowledge_documents(source_type)` — admin list queries
- `INDEX knowledge_documents_classification_idx ON knowledge_documents(classification)` — compliance queries
- `GIN INDEX knowledge_documents_rbac_tags_gin ON knowledge_documents USING gin(rbac_tags)` — RBAC tag filtering

---

### 8. `audit_log`

Immutable append-only record of all access and mutation events. No FK constraints on `actor_id` or `resource_id` — these are soft references preserved after entity purge.

**Retention:** Minimum 1 year; 7 years for SOC 2 / regulated contexts. **No `DELETE` or `UPDATE` grants** on this table.

```sql
CREATE TABLE audit_log (
    id              BIGSERIAL    NOT NULL,               -- Sequential for efficient BRIN index
    event_id        UUID         NOT NULL DEFAULT gen_random_uuid(), -- Stable external reference
    actor_id        UUID         NULL,                   -- Soft reference to users(id); NULL for system events
    actor_role      VARCHAR(50)  NULL,                   -- Role at time of event (snapshot)
    resource_type   VARCHAR(100) NOT NULL,               -- e.g. 'prospect', 'engagement', 'demo_script'
    resource_id     UUID         NOT NULL,               -- Soft reference to resource primary key
    operation       VARCHAR(50)  NOT NULL
                    CHECK (operation IN ('create','read','update','delete','export','dsr_erase','login','logout','access_denied')),
    change_details  JSONB        NOT NULL DEFAULT '{}',  -- Before/after diff or operation context
    created_at      TIMESTAMPTZ  NOT NULL DEFAULT now(),
    CONSTRAINT audit_log_pkey PRIMARY KEY (id),
    CONSTRAINT audit_log_event_id_uniq UNIQUE (event_id)
);
```

| Column | Type | Nullable | Default | Data Classification | Encryption | Notes |
|--------|------|----------|---------|---------------------|------------|-------|
| `id` | BIGSERIAL | NOT NULL | auto-increment | **Restricted** | None | Sequential PK; efficient BRIN index |
| `event_id` | UUID | NOT NULL | `gen_random_uuid()` | **Restricted** | None | Stable external reference for dedup |
| `actor_id` | UUID | NULL | NULL | **Restricted** | None | Soft ref to `users.id`; NULL for system/scheduler events |
| `actor_role` | VARCHAR(50) | NULL | NULL | **Restricted** | None | Role snapshot at event time; preserved after user role change |
| `resource_type` | VARCHAR(100) | NOT NULL | — | **Restricted** | None | Entity type string |
| `resource_id` | UUID | NOT NULL | — | **Restricted** | None | Soft ref to entity PK; preserved after entity purge |
| `operation` | VARCHAR(50) | NOT NULL | — | **Restricted** | None | Operation type enum |
| `change_details` | JSONB | NOT NULL | `'{}'` | **Restricted** | None | Contextual diff/payload; must NOT store PII plaintext |
| `created_at` | TIMESTAMPTZ | NOT NULL | `now()` | **Restricted** | None | Append-only timestamp |

**Indexes:**
- `BRIN INDEX audit_log_created_at_brin ON audit_log USING brin(created_at)` — time-range compliance queries (BRIN efficient for append-only sequential data)
- `INDEX audit_log_actor_created_idx ON audit_log(actor_id, created_at DESC)` — per-actor audit trail queries
- `INDEX audit_log_resource_idx ON audit_log(resource_type, resource_id)` — resource history queries
- `INDEX audit_log_operation_idx ON audit_log(operation)` — compliance filter queries (e.g., all `dsr_erase` ops)

> **Access Grants:** `REVOKE UPDATE, DELETE ON audit_log FROM PUBLIC; REVOKE UPDATE, DELETE ON audit_log FROM application_role;` — only `INSERT` is granted to the application role. `SELECT` is granted to `compliance_role` only.

---

## Relationships Summary

| Parent Entity | Child Entity | Relationship | Cascade Rule |
|---------------|-------------|--------------|--------------|
| `teams` | `users` | 1:N | SET NULL on team delete |
| `users` | `teams` | N:1 (manager_user_id) | SET NULL on user delete |
| `prospects` | `prospect_briefs` | 1:N | CASCADE delete on prospect purge |
| `prospects` | `engagements` | 1:N | RESTRICT (block prospect purge if active engagement) |
| `users` | `engagements` | 1:N | RESTRICT (block user purge if active engagement) |
| `engagements` | `demo_scripts` | 1:N | CASCADE delete on engagement delete |

---

## RBAC Query Scoping Rules

All service-layer queries MUST apply the following scoping predicates before executing. Row-Level Security (RLS) policies at the PostgreSQL level mirror these rules as a defense-in-depth control.

### Role: `SE` (Solution Engineer)

```sql
-- SE sees only their own engagements
WHERE engagements.user_id = :current_user_id

-- SE reads prospects referenced by their own engagements only
WHERE prospects.id IN (
    SELECT prospect_id FROM engagements WHERE user_id = :current_user_id
)

-- SE reads briefs for their engagement's prospects only
WHERE prospect_briefs.prospect_id IN (
    SELECT prospect_id FROM engagements WHERE user_id = :current_user_id
)

-- SE reads demo_scripts for their own engagements only
WHERE demo_scripts.engagement_id IN (
    SELECT id FROM engagements WHERE user_id = :current_user_id
)
```

### Role: `SE_Manager`

```sql
-- SE_Manager sees all engagements for their team
WHERE engagements.team_id = (
    SELECT id FROM teams WHERE manager_user_id = :current_user_id
)

-- SE_Manager reads prospects referenced by their team's engagements
WHERE prospects.id IN (
    SELECT prospect_id FROM engagements
    WHERE team_id = (SELECT id FROM teams WHERE manager_user_id = :current_user_id)
)
```

### Role: `Pre_Sales_Leader`

```sql
-- Pre_Sales_Leader reads aggregate metrics across all engagements
-- No row-level filter on engagements for read; write operations are DENIED
-- Prospect PII is NOT exposed — only engagement status counts, win rates, team summaries

-- Example: aggregate-only query
SELECT team_id, status, COUNT(*) as cnt
FROM engagements
GROUP BY team_id, status
-- Note: prospect PII columns are SELECT-denied for this role at the PostgreSQL column level
```

### Role: `Compliance_Officer`

```sql
-- Compliance_Officer executes DSR operations (read PII for erasure, read audit_log)
-- Requires explicit DSR request record; all operations written to audit_log with operation='dsr_erase'

-- Access to audit_log (read-only, full access)
SELECT * FROM audit_log WHERE ...  -- no row-level restriction; full audit access

-- Access to prospects for GDPR erasure (must have DSR job ID)
UPDATE prospects SET
    email_encrypted = NULL,
    linkedin_url_encrypted = pgcrypto_null_ciphertext(),
    name_encrypted = pgcrypto_null_ciphertext(),
    company_encrypted = pgcrypto_null_ciphertext()
WHERE id = :prospect_id;
-- Note: cryptographic erasure via key deletion is the preferred mechanism (see below)
```

### Role: `Admin`

Full access for configuration management. Restricted from `audit_log` mutation (append-only enforced at DB grant level even for Admin). Admin operations on `users` and `teams` are audited.

---

## Cryptographic Erasure Strategy

### Approach: Per-Subject Encryption Keys

Each `prospects` record and each `users` record is encrypted using a **per-subject data encryption key (DEK)** managed by the application-layer key management service (backed by the Secrets Manager / cloud KMS).

```
Encryption Architecture:
  plaintext_pii  →  encrypt(plaintext, DEK_subject_id)  →  ciphertext stored in BYTEA column
  DEK_subject_id  →  encrypt(DEK, KEK_master)  →  encrypted DEK stored in key_store table (future WO)
```

**GDPR Erasure via Key Deletion:**

When a Data Subject Request (DSR) erasure is received:
1. The Compliance_Officer initiates erasure via the DSR API.
2. The DSR Service deletes `DEK_subject_id` from the key store — this cryptographically renders all ciphertext for that subject permanently unreadable.
3. The `audit_log` records the `dsr_erase` operation with the subject's UUID (not their decrypted PII).
4. Optionally, the application overwrites the BYTEA columns with null bytes for belt-and-suspenders compliance.
5. The `prospects` row itself is NOT physically deleted immediately (the engagement FK RESTRICT may block this). After all engagements conclude or are archived, the row is physically purged by the retention scheduler.

**Rationale for Per-Subject Keys (vs. Per-Record Keys):**
- A single prospect (subject) may have multiple `prospect_briefs` rows over time. Per-subject key erasure wipes all briefs in one operation.
- Key store size is bounded by the number of subjects (O(N users + N prospects)) not by the number of records.
- For `users`, per-subject key deletion on offboarding wipes `email_encrypted` and `name_encrypted` without needing a physical row delete — the row can remain as a shell for audit log resolution.

---

## Retention Policy Summary

| Entity | Retention Period | Deletion Mechanism | Notes |
|--------|-----------------|-------------------|-------|
| `users` | Account lifetime | Cryptographic erasure on offboarding; physical row retained as shell | `google_workspace_id` retained for audit resolution |
| `teams` | Account/org lifetime | Physical delete when team dissolved | FK SET NULL propagates to `users.team_id` |
| `prospects` | GDPR window; `retention_expires_at` column | Cryptographic erasure → physical purge (after engagement RESTRICT clears) | Purge job runs nightly |
| `prospect_briefs` | Tied to parent prospect | CASCADE delete on prospect purge | |
| `engagements` | 2 years from `created_at` | Physical purge; retention scheduler | RESTRICT blocks prospect purge while active |
| `demo_scripts` | Tied to parent engagement | CASCADE delete on engagement purge | |
| `knowledge_documents` | Content lifetime (admin-managed) | Physical delete by admin | No automatic expiry |
| `audit_log` | Minimum 1 year; 7 years for SOC 2 | **No delete**; append-only; archive to cold storage after 1 year | REVOKE DELETE at DB level |

---

## pgcrypto Extension Usage

```sql
-- Required extension
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- Encrypting a PII field (application layer generates per-subject key and calls pgcrypto):
-- The application passes the plaintext and the DEK to pgp_sym_encrypt
UPDATE prospects
SET name_encrypted = pgp_sym_encrypt(:plaintext_name, :subject_dek, 'cipher-algo=aes256')
WHERE id = :prospect_id;

-- Decrypting (requires DEK from key store):
SELECT pgp_sym_decrypt(name_encrypted, :subject_dek) AS name
FROM prospects
WHERE id = :prospect_id;
```

> The application service is responsible for key retrieval from the KMS. The database never stores plaintext or DEKs directly — only encrypted BYTEA values.

---

## Row-Level Security Patterns

RLS policies are created as a defense-in-depth layer. The application-layer RBAC is the primary enforcement point; RLS provides a backstop ensuring misconfigured service queries cannot leak cross-team data.

```sql
-- Enable RLS on engagements
ALTER TABLE engagements ENABLE ROW LEVEL SECURITY;

-- Policy for SE role (application sets current_setting before query)
CREATE POLICY se_own_engagements ON engagements
    FOR SELECT
    USING (user_id = current_setting('app.current_user_id')::UUID);

-- Policy for SE_Manager role
CREATE POLICY se_manager_team_engagements ON engagements
    FOR SELECT
    USING (
        team_id = (
            SELECT id FROM teams
            WHERE manager_user_id = current_setting('app.current_user_id')::UUID
        )
    );

-- Bypass RLS for compliance_role (DSR operations)
ALTER TABLE engagements FORCE ROW LEVEL SECURITY;
GRANT BYPASSRLS TO compliance_role;
```

---

## Edge Cases and Design Decisions

| Edge Case | Design Decision |
|-----------|----------------|
| Prospect with multiple LinkedIn URLs | `linkedin_url_hash` unique constraint prevents duplicate rows per URL. URL changes create a new `prospects` row. Future `prospect_aliases` table links them. |
| SE changes teams | `engagements.team_id` is a snapshot immutable at creation. Historical engagements remain attributed to the original team. The new team's manager does NOT see pre-transfer engagements. |
| Audit log for deleted entities | `actor_id` and `resource_id` in `audit_log` have no FK constraint. Purging a `prospects` row does not cascade to `audit_log`. The audit record retains the UUID for regulatory lookup. |
| JSONB enrichment from unknown vendors | `enrichment_data` uses a normalized wrapper (`provider`, `raw_data`, `normalized`). Unknown vendors populate `raw_data` without requiring schema migration. |
| Engagement blocks prospect GDPR purge | Application checks for active engagements before executing cryptographic erasure. DSR workflow prompts Compliance_Officer to archive blocking engagements first, then proceeds with erasure. |
| Concurrent re-enrichment | Multiple `prospect_briefs` rows per prospect are permitted (no unique constraint on `prospect_id`). The latest `created_at` record is the canonical brief. Application uses `ORDER BY created_at DESC LIMIT 1`. |

---

## Synthetic Seed Data Specification

The following anonymized, synthetic data is intended for development/staging environment seeding (WO-010 migration seed scripts). **No real PII is present.**

### `teams` seed

```json
[
  {"id": "11111111-0000-0000-0000-000000000001", "name": "West Coast Enterprise", "created_at": "2025-01-01T00:00:00Z"},
  {"id": "11111111-0000-0000-0000-000000000002", "name": "East Coast Mid-Market", "created_at": "2025-01-01T00:00:00Z"}
]
```

### `users` seed (plaintext shown; migration script encrypts before insert)

```json
[
  {
    "id": "22222222-0000-0000-0000-000000000001",
    "email_plaintext": "alice.se@example-corp.dev",
    "name_plaintext": "Alice SE",
    "google_workspace_id": "google-sub-alice-001",
    "role": "SE",
    "team_id": "11111111-0000-0000-0000-000000000001"
  },
  {
    "id": "22222222-0000-0000-0000-000000000002",
    "email_plaintext": "bob.manager@example-corp.dev",
    "name_plaintext": "Bob Manager",
    "google_workspace_id": "google-sub-bob-002",
    "role": "SE_Manager",
    "team_id": "11111111-0000-0000-0000-000000000001"
  },
  {
    "id": "22222222-0000-0000-0000-000000000003",
    "email_plaintext": "carol.leader@example-corp.dev",
    "name_plaintext": "Carol Leader",
    "google_workspace_id": "google-sub-carol-003",
    "role": "Pre_Sales_Leader",
    "team_id": null
  },
  {
    "id": "22222222-0000-0000-0000-000000000004",
    "email_plaintext": "dave.compliance@example-corp.dev",
    "name_plaintext": "Dave Compliance",
    "google_workspace_id": "google-sub-dave-004",
    "role": "Compliance_Officer",
    "team_id": null
  }
]
```

### `prospects` seed (plaintext shown; migration script encrypts + hashes)

```json
[
  {
    "id": "33333333-0000-0000-0000-000000000001",
    "linkedin_url_plaintext": "https://www.linkedin.com/in/synthetic-prospect-alpha",
    "name_plaintext": "Synthetic Alpha",
    "email_plaintext": "synthetic.alpha@fictitious-company.dev",
    "company_plaintext": "Fictitious Corp A",
    "retention_expires_at": "2027-01-01T00:00:00Z"
  },
  {
    "id": "33333333-0000-0000-0000-000000000002",
    "linkedin_url_plaintext": "https://www.linkedin.com/in/synthetic-prospect-beta",
    "name_plaintext": "Synthetic Beta",
    "email_plaintext": null,
    "company_plaintext": "Fictitious Corp B",
    "retention_expires_at": "2027-06-01T00:00:00Z"
  }
]
```

### `engagements` seed

```json
[
  {
    "id": "44444444-0000-0000-0000-000000000001",
    "prospect_id": "33333333-0000-0000-0000-000000000001",
    "user_id": "22222222-0000-0000-0000-000000000001",
    "team_id": "11111111-0000-0000-0000-000000000001",
    "status": "active"
  }
]
```

### `knowledge_documents` seed

```json
[
  {
    "id": "55555555-0000-0000-0000-000000000001",
    "title": "Product Overview Battle Card v2",
    "source_type": "battle_card",
    "object_storage_key": "knowledge/battle-cards/product-overview-v2.pdf",
    "classification": "Internal",
    "rbac_tags": {"roles": ["SE", "SE_Manager", "Pre_Sales_Leader"], "teams": ["all"]}
  },
  {
    "id": "55555555-0000-0000-0000-000000000002",
    "title": "Competitive Intel — Vendor X",
    "source_type": "competitive_intel",
    "object_storage_key": "knowledge/competitive/vendor-x-intel.pdf",
    "classification": "Confidential",
    "rbac_tags": {"roles": ["SE", "SE_Manager"], "teams": ["all"]}
  }
]
```

### Sample `prospect_briefs.enrichment_data` payload

See [jsonb-schemas.md](jsonb-schemas.md) for full schema and sample payloads.

### Sample `demo_scripts.content` payload

See [jsonb-schemas.md](jsonb-schemas.md) for full schema and sample payloads.
