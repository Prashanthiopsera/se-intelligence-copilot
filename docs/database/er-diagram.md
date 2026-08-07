# SE Intelligence Copilot — Entity Relationship Diagram

**Version:** 1.0.0  
**Format:** Mermaid `erDiagram`  
**Database Engine:** PostgreSQL 16

---

## Full ER Diagram

```mermaid
erDiagram
    teams {
        UUID id PK "Primary key"
        VARCHAR(255) name "Unique team name"
        UUID manager_user_id FK "→ users(id); SET NULL on delete"
        TIMESTAMPTZ created_at "Creation timestamp"
    }

    users {
        UUID id PK "Primary key"
        BYTEA email_encrypted "PII — pgcrypto encrypted"
        BYTEA name_encrypted "PII — pgcrypto encrypted"
        VARCHAR(255) google_workspace_id "Unique OIDC sub claim"
        VARCHAR(50) role "SE | SE_Manager | Pre_Sales_Leader | Compliance_Officer | Admin"
        UUID team_id FK "→ teams(id); SET NULL on delete"
        TIMESTAMPTZ created_at
        TIMESTAMPTZ updated_at
    }

    prospects {
        UUID id PK "Primary key"
        BYTEA linkedin_url_encrypted "PII — pgcrypto encrypted"
        BYTEA linkedin_url_hash "HMAC-SHA256 for dedup — unique"
        BYTEA name_encrypted "PII — pgcrypto encrypted"
        BYTEA email_encrypted "PII — pgcrypto encrypted; nullable"
        BYTEA company_encrypted "PII — pgcrypto encrypted"
        TIMESTAMPTZ created_at
        TIMESTAMPTZ retention_expires_at "GDPR purge deadline"
    }

    prospect_briefs {
        UUID id PK "Primary key"
        UUID prospect_id FK "→ prospects(id); CASCADE on delete"
        JSONB enrichment_data "Normalized enrichment wrapper"
        NUMERIC(4_3) confidence_score "0.000–1.000 waterfall confidence"
        JSONB source_attribution "Field-level provider attribution"
        TIMESTAMPTZ created_at
    }

    engagements {
        UUID id PK "Primary key"
        UUID prospect_id FK "→ prospects(id); RESTRICT on delete"
        UUID user_id FK "→ users(id); RESTRICT on delete"
        UUID team_id "Snapshot — no FK constraint"
        VARCHAR(50) status "active | won | lost | stalled | archived"
        TIMESTAMPTZ created_at
        TIMESTAMPTZ updated_at
    }

    demo_scripts {
        UUID id PK "Primary key"
        UUID engagement_id FK "→ engagements(id); CASCADE on delete"
        JSONB content "Structured script sections"
        INTEGER version "Incremented per regeneration"
        TIMESTAMPTZ created_at
        TIMESTAMPTZ updated_at
    }

    knowledge_documents {
        UUID id PK "Primary key"
        VARCHAR(512) title "Document display name"
        VARCHAR(50) source_type "battle_card | product_doc | ..."
        VARCHAR(1024) object_storage_key "Unique storage path; unique"
        VARCHAR(50) classification "Public | Internal | Confidential | Restricted"
        JSONB rbac_tags "Role and team visibility filter"
        TIMESTAMPTZ created_at
    }

    audit_log {
        BIGSERIAL id PK "Sequential primary key"
        UUID event_id "Stable external reference; unique"
        UUID actor_id "Soft ref to users(id) — no FK"
        VARCHAR(50) actor_role "Role snapshot at event time"
        VARCHAR(100) resource_type "Entity type string"
        UUID resource_id "Soft ref to entity PK — no FK"
        VARCHAR(50) operation "create | read | update | delete | ..."
        JSONB change_details "Diff or operation context"
        TIMESTAMPTZ created_at "Append-only"
    }

    %% Relationships
    teams ||--o{ users : "has members (team_id)"
    users ||--o| teams : "manages (manager_user_id)"
    prospects ||--o{ prospect_briefs : "has briefs"
    prospects ||--o{ engagements : "referenced by"
    users ||--o{ engagements : "owns"
    engagements ||--o{ demo_scripts : "has scripts"
```

---

## Relationship Cardinalities

| Relationship | Cardinality | Description |
|---|---|---|
| `teams` → `users` | 1 : 0..N | A team has zero or more member users |
| `users` → `teams` (manager) | 0..1 : 1 | A team has zero or one manager; a user manages zero or one team |
| `prospects` → `prospect_briefs` | 1 : 0..N | A prospect has zero or more briefs (one per enrichment run) |
| `prospects` → `engagements` | 1 : 0..N | A prospect can be engaged multiple times (by different SEs/teams) |
| `users` → `engagements` | 1 : 0..N | A user (SE) owns zero or more engagements |
| `engagements` → `demo_scripts` | 1 : 0..N | An engagement has zero or more versioned scripts |
| `audit_log` | append-only | Records reference all other entities via soft UUID references |

---

## Cascade and Integrity Rules

| Action | Affected Table | Rule |
|--------|---------------|------|
| DELETE `teams` | `users.team_id` | SET NULL — user record survives; team_id becomes NULL |
| DELETE `users` (manager) | `teams.manager_user_id` | SET NULL — team survives without a manager |
| DELETE `prospects` | `prospect_briefs` | CASCADE — all briefs for the prospect are deleted |
| DELETE `prospects` | `engagements` | RESTRICT — blocked if any engagement references this prospect |
| DELETE `users` | `engagements` | RESTRICT — blocked if any engagement references this user |
| DELETE `engagements` | `demo_scripts` | CASCADE — all scripts for the engagement are deleted |
| DELETE any entity | `audit_log` | No cascade — audit records are preserved via soft UUID references |

---

## Classification Legend

| Classification | Meaning |
|---|---|
| **Restricted** | Highest sensitivity; `audit_log` table; access limited to `Compliance_Officer` and system |
| **Confidential / PII** | Encrypted PII fields; requires pgcrypto per-subject key; access decrypted only in application layer |
| **Confidential** | Derived sensitive data (e.g. `enrichment_data`, `demo_scripts.content`); no encryption at column level but RBAC-protected |
| **Internal** | Non-PII operational data; accessible within the platform per RBAC role |
| **Public** | (Reserved for `knowledge_documents` with `classification = 'Public'`; not applicable to any core entity column) |
