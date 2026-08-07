# SE Intelligence Copilot — Data Classification Matrix

**Version:** 1.0.0  
**Status:** Draft — pending compliance/security review  
**Framework:** Aligned with GDPR Article 4 (Personal Data), CCPA, SOC 2 Type II  
**Classification Tiers:** Public | Internal | Confidential | Restricted

---

## Classification Tier Definitions

| Tier | Description | Examples |
|---|---|---|
| **Public** | No harm if disclosed externally | Marketing materials, public product docs |
| **Internal** | Intended for internal use; no PII; low sensitivity | Timestamps, status fields, UUIDs, system metadata |
| **Confidential** | Contains PII or derived PII; must be encrypted at rest; RBAC-controlled | Names, emails, LinkedIn URLs, enrichment data, demo scripts |
| **Restricted** | Highest sensitivity; audit and compliance records; access to designated roles only | `audit_log` table; encryption keys (external KMS) |

---

## Column-Level Classification Matrix

### `users` — Retention: Account Lifetime

| Column | Type | Data Classification | PII | Encryption Required | Retention | Notes |
|--------|------|---------------------|-----|---------------------|-----------|-------|
| `id` | UUID | Internal | No | No | Account lifetime | Non-guessable; not PII |
| `email_encrypted` | BYTEA | **Confidential / PII** | Yes | pgcrypto (per-subject DEK) | Cryptographic erasure on offboarding | GDPR Art. 4(1); CCPA Cat. B |
| `name_encrypted` | BYTEA | **Confidential / PII** | Yes | pgcrypto (per-subject DEK) | Cryptographic erasure on offboarding | GDPR Art. 4(1) |
| `google_workspace_id` | VARCHAR | Internal | No | No | Account lifetime | Opaque identifier per Google ToS; not treated as PII |
| `role` | VARCHAR | Internal | No | No | Account lifetime | Operational metadata |
| `team_id` | UUID | Internal | No | No | Account lifetime | FK reference |
| `created_at` | TIMESTAMPTZ | Internal | No | No | Account lifetime | |
| `updated_at` | TIMESTAMPTZ | Internal | No | No | Account lifetime | |

**Table Classification:** Confidential (due to PII columns)  
**Erasure Mechanism:** Delete per-subject DEK from KMS → ciphertext permanently unreadable. Physical row retained as audit shell; `google_workspace_id` retained for audit_log resolution.

---

### `teams` — Retention: Account/Org Lifetime

| Column | Type | Data Classification | PII | Encryption Required | Retention | Notes |
|--------|------|---------------------|-----|---------------------|-----------|-------|
| `id` | UUID | Internal | No | No | Org lifetime | |
| `name` | VARCHAR | Internal | No | No | Org lifetime | Team names are not PII |
| `manager_user_id` | UUID | Internal | No | No | Org lifetime | FK; SET NULL on user delete |
| `created_at` | TIMESTAMPTZ | Internal | No | No | Org lifetime | |

**Table Classification:** Internal  
**Erasure Mechanism:** Physical DELETE when team is dissolved (FK SET NULL propagates to users).

---

### `prospects` — Retention: GDPR Window (per `retention_expires_at`)

| Column | Type | Data Classification | PII | Encryption Required | Retention | Notes |
|--------|------|---------------------|-----|---------------------|-----------|-------|
| `id` | UUID | Internal | No | No | Per `retention_expires_at` | |
| `linkedin_url_encrypted` | BYTEA | **Confidential / PII** | Yes | pgcrypto (per-subject DEK) | Cryptographic erasure at `retention_expires_at` | LinkedIn URL is PII under GDPR; CCPA Cat. F |
| `linkedin_url_hash` | BYTEA | **Confidential** | Indirect | HMAC-SHA256 (keyed) | Overwritten with null bytes at erasure | Keyed hash; non-reversible without HMAC key |
| `name_encrypted` | BYTEA | **Confidential / PII** | Yes | pgcrypto (per-subject DEK) | Cryptographic erasure | GDPR Art. 4(1) |
| `email_encrypted` | BYTEA | **Confidential / PII** | Yes | pgcrypto (per-subject DEK) | Cryptographic erasure | GDPR Art. 4(1); nullable |
| `company_encrypted` | BYTEA | **Confidential / PII** | Yes | pgcrypto (per-subject DEK) | Cryptographic erasure | Company name is PII in GDPR context when linked to an individual |
| `created_at` | TIMESTAMPTZ | Internal | No | No | Per `retention_expires_at` | |
| `retention_expires_at` | TIMESTAMPTZ | Internal | No | No | Retained until erasure completes | Set by application per GDPR window (typically 24 months from last engagement) |

**Table Classification:** Confidential  
**GDPR Lawful Basis:** Legitimate interest (sales outreach with compliant enrichment)  
**Erasure Mechanism:** 
1. Delete per-subject DEK from KMS.
2. Overwrite `linkedin_url_hash` with null bytes (belt-and-suspenders).
3. Physical row purge after all engagement FK RESTRICTs clear.  
**CCPA Categories:** B (identifiers), F (internet or electronic network activity via LinkedIn URL)

---

### `prospect_briefs` — Retention: Tied to parent prospect

| Column | Type | Data Classification | PII | Encryption Required | Retention | Notes |
|--------|------|---------------------|-----|---------------------|-----------|-------|
| `id` | UUID | Internal | No | No | Parent prospect lifetime | |
| `prospect_id` | UUID | Internal | No | No | Parent prospect lifetime | FK |
| `enrichment_data` | JSONB | **Confidential** | Derived PII | Application-layer RBAC (no column encryption) | CASCADE purge with prospect | Contains normalized name, title, company, industry — derived PII |
| `confidence_score` | NUMERIC | Internal | No | No | Parent prospect lifetime | |
| `source_attribution` | JSONB | Internal | No | No | Parent prospect lifetime | Provider names/URLs; no PII |
| `created_at` | TIMESTAMPTZ | Internal | No | No | Parent prospect lifetime | |

**Table Classification:** Confidential  
**Erasure Mechanism:** CASCADE DELETE when parent `prospects` row is physically purged. Prior to physical purge, enrichment_data JSONB may contain derived PII — cryptographic erasure of parent's DEK renders the parent record unreadable but `enrichment_data` itself is not directly encrypted. Compliance teams should CASCADE-delete `prospect_briefs` rows as part of the DSR erasure workflow.

---

### `engagements` — Retention: 2 Years from `created_at`

| Column | Type | Data Classification | PII | Encryption Required | Retention | Notes |
|--------|------|---------------------|-----|---------------------|-----------|-------|
| `id` | UUID | Internal | No | No | 2 years | |
| `prospect_id` | UUID | Internal | No | No | 2 years | FK soft-ref (prospect may be purged first; cascade handled by retention scheduler order) |
| `user_id` | UUID | Internal | No | No | 2 years | FK |
| `team_id` | UUID | Internal | No | No | 2 years | Snapshot value; no FK |
| `status` | VARCHAR | Internal | No | No | 2 years | |
| `created_at` | TIMESTAMPTZ | Internal | No | No | 2 years | |
| `updated_at` | TIMESTAMPTZ | Internal | No | No | 2 years | |

**Table Classification:** Internal  
**Erasure Mechanism:** Physical DELETE by retention scheduler after 2 years. Before deletion, update status to `archived` to release RESTRICT lock on prospect.  
**Note on prospect GDPR conflict:** If a prospect's `retention_expires_at` arrives before the 2-year engagement retention period, the DSR workflow must archive the engagement first, then proceed with prospect erasure.

---

### `demo_scripts` — Retention: Tied to parent engagement (2 years)

| Column | Type | Data Classification | PII | Encryption Required | Retention | Notes |
|--------|------|---------------------|-----|---------------------|-----------|-------|
| `id` | UUID | Internal | No | No | Parent engagement lifetime | |
| `engagement_id` | UUID | Internal | No | No | Parent engagement lifetime | FK |
| `content` | JSONB | **Confidential** | Derived PII | Application-layer RBAC (no column encryption) | CASCADE purge with engagement | Script content is tailored to prospect; contains derived PII in prose |
| `version` | INTEGER | Internal | No | No | Parent engagement lifetime | |
| `created_at` | TIMESTAMPTZ | Internal | No | No | Parent engagement lifetime | |
| `updated_at` | TIMESTAMPTZ | Internal | No | No | Parent engagement lifetime | |

**Table Classification:** Confidential  
**Erasure Mechanism:** CASCADE DELETE when parent `engagements` row is purged.

---

### `knowledge_documents` — Retention: Content Lifetime (Admin-managed)

| Column | Type | Data Classification | PII | Encryption Required | Retention | Notes |
|--------|------|---------------------|-----|---------------------|-----------|-------|
| `id` | UUID | Internal | No | No | Content lifetime | |
| `title` | VARCHAR | Internal | No | No | Content lifetime | Document name; no PII |
| `source_type` | VARCHAR | Internal | No | No | Content lifetime | |
| `object_storage_key` | VARCHAR | Internal | No | No | Content lifetime | Storage path; no PII |
| `classification` | VARCHAR | Internal | No | No | Content lifetime | |
| `rbac_tags` | JSONB | Internal | No | No | Content lifetime | Role/team filter metadata |
| `created_at` | TIMESTAMPTZ | Internal | No | No | Content lifetime | |

**Table Classification:** Internal (metadata); actual document content in object storage may be Confidential depending on document classification field.  
**Erasure Mechanism:** Physical DELETE by admin. Object storage key must be deleted from object storage separately.

---

### `audit_log` — Retention: Minimum 1 Year (No Delete)

| Column | Type | Data Classification | PII | Encryption Required | Retention | Notes |
|--------|------|---------------------|-----|---------------------|-----------|-------|
| `id` | BIGSERIAL | **Restricted** | No | No | ≥ 1 year (no delete) | Sequential PK |
| `event_id` | UUID | **Restricted** | No | No | ≥ 1 year (no delete) | External dedup reference |
| `actor_id` | UUID | **Restricted** | Indirect | No | ≥ 1 year (no delete) | Soft ref to `users.id`; UUID itself is not PII but resolves to a person |
| `actor_role` | VARCHAR | **Restricted** | No | No | ≥ 1 year (no delete) | Role snapshot |
| `resource_type` | VARCHAR | **Restricted** | No | No | ≥ 1 year (no delete) | |
| `resource_id` | UUID | **Restricted** | Indirect | No | ≥ 1 year (no delete) | Soft ref; UUID not PII |
| `operation` | VARCHAR | **Restricted** | No | No | ≥ 1 year (no delete) | |
| `change_details` | JSONB | **Restricted** | No | No | ≥ 1 year (no delete) | MUST NOT contain plaintext PII; contains field names and UUIDs only |
| `created_at` | TIMESTAMPTZ | **Restricted** | No | No | ≥ 1 year (no delete) | |

**Table Classification:** Restricted  
**Erasure Mechanism:** None. Audit log is immutable by design. After DSR erasure of a prospect/user, audit records retain the UUID reference (which becomes unresolvable) — this is compliant with GDPR Recital 65 (retention for legal obligation).  
**Grant Policy:** REVOKE UPDATE, DELETE ON audit_log FROM PUBLIC, application_role; INSERT granted to application_role only; SELECT granted to compliance_role.  
**Archival:** Records older than 1 year are archived to cold storage (object storage / data warehouse) via the audit archival job. Hot table retains last 1 year for fast compliance queries.

---

## PII Inventory Summary (GDPR Art. 30 Record of Processing)

| PII Field | Location | Category | Legal Basis | Retention | Encryption |
|---|---|---|---|---|---|
| Email address | `users.email_encrypted` | GDPR Art. 4(1) — Basic Identity | Legitimate interest (employment) | Account lifetime → cryptographic erasure | pgcrypto per-subject DEK |
| Full name | `users.name_encrypted` | GDPR Art. 4(1) — Basic Identity | Legitimate interest (employment) | Account lifetime → cryptographic erasure | pgcrypto per-subject DEK |
| LinkedIn URL | `prospects.linkedin_url_encrypted` | GDPR Art. 4(1) — Online Identifier; CCPA Cat. F | Legitimate interest (B2B sales outreach) | GDPR retention window → cryptographic erasure | pgcrypto per-subject DEK |
| Prospect name | `prospects.name_encrypted` | GDPR Art. 4(1) — Basic Identity | Legitimate interest | GDPR retention window → cryptographic erasure | pgcrypto per-subject DEK |
| Prospect email | `prospects.email_encrypted` | GDPR Art. 4(1) — Basic Identity | Legitimate interest | GDPR retention window → cryptographic erasure | pgcrypto per-subject DEK |
| Company name | `prospects.company_encrypted` | GDPR Art. 4(1) — PII when linked to individual | Legitimate interest | GDPR retention window → cryptographic erasure | pgcrypto per-subject DEK |
| Derived enrichment profile | `prospect_briefs.enrichment_data` | Derived PII (GDPR Recital 26) | Legitimate interest | CASCADE delete with prospect | RBAC access control (no column encryption) |
| Demo script prose | `demo_scripts.content` | Derived PII (prospect-tailored content) | Legitimate interest | 2-year engagement retention | RBAC access control (no column encryption) |
| Actor UUID | `audit_log.actor_id` | Indirect identifier | Legal obligation (SOC 2, GDPR Art. 30) | ≥ 1 year (no delete) | None (UUID is pseudonymous) |

---

## Encryption Key Management Summary

| Key Type | Scope | Storage | Rotation | GDPR Erasure |
|---|---|---|---|---|
| Per-subject DEK (users) | One key per `users.id` | KMS / Secrets Manager | Annual or on offboarding | Delete key → all PII BYTEA columns permanently unreadable |
| Per-subject DEK (prospects) | One key per `prospects.id` | KMS / Secrets Manager | Annual or at `retention_expires_at` | Delete key → all PII BYTEA columns permanently unreadable |
| HMAC key (linkedin_url_hash) | One key per environment | KMS / Secrets Manager | Annual (requires re-hash migration) | Rotate + re-hash does not constitute erasure; key deletion + null-byte overwrite required |
| Key Encryption Key (KEK) | Master key wrapping all DEKs | Hardware KMS (AWS KMS / Azure Key Vault / GCP KMS) | Annual | KEK rotation re-wraps all DEKs; does not constitute erasure |

---

## Compliance Checklist

| Requirement | Status | Evidence |
|---|---|---|
| GDPR Art. 4 — PII identified and documented | ✅ | This document; all PII columns tagged |
| GDPR Art. 17 — Right to Erasure | ✅ | Cryptographic erasure via per-subject DEK deletion documented |
| GDPR Art. 30 — Record of Processing | ✅ | PII Inventory Summary table above |
| CCPA — PII categories documented | ✅ | CCPA categories noted per field |
| SOC 2 — Audit log immutability | ✅ | `audit_log` REVOKE DELETE; append-only by grant |
| SOC 2 — Encryption at rest | ✅ | pgcrypto field-level encryption; AES-256 at storage layer |
| SOC 2 — Access control | ✅ | RBAC roles defined; RLS policies documented; deny-by-default |
| PCI DSS | N/A | No payment card data in scope |
