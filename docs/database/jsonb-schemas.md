# SE Intelligence Copilot — JSONB Schema Documentation

**Version:** 1.0.0  
**Status:** Draft  
**Applies to:** `prospect_briefs.enrichment_data`, `prospect_briefs.source_attribution`, `demo_scripts.content`, `knowledge_documents.rbac_tags`, `audit_log.change_details`

---

## Table of Contents

1. [Design Principles for JSONB Fields](#design-principles-for-jsonb-fields)
2. [prospect_briefs.enrichment_data](#prospect_briefsenrichment_data)
3. [prospect_briefs.source_attribution](#prospect_briefssource_attribution)
4. [demo_scripts.content](#demo_scriptscontent)
5. [knowledge_documents.rbac_tags](#knowledge_documentsrbac_tags)
6. [audit_log.change_details](#audit_logchange_details)
7. [Versioning Approach](#versioning-approach)
8. [Validation Rules](#validation-rules)

---

## Design Principles for JSONB Fields

1. **Normalized Wrapper Pattern**: All JSONB columns use an outer schema wrapper with a `schema_version` field. This enables forward-compatible schema evolution without database migrations.
2. **Vendor-Agnostic Enrichment**: `enrichment_data` separates raw vendor payloads (`raw_data`) from normalized application-layer fields (`normalized`). Unknown future vendors populate `raw_data` without changes to the normalized structure.
3. **No Plaintext PII in JSONB**: Application code must NOT store plaintext PII in JSONB columns. Any person-identifiable fields within JSONB (e.g., names, emails derived from enrichment) must be treated as Confidential and access must be RBAC-controlled. Application-layer decryption is NOT applied to JSONB columns; instead, the row-level access grant determines access.
4. **Required Fields Explicit**: Each schema definition below marks fields as REQUIRED or OPTIONAL. Application code must validate JSONB on write against these specifications.
5. **Extensibility via `extensions` Map**: Each schema reserves an `extensions` object for future vendor-specific or feature-specific fields that do not fit the normalized structure.

---

## `prospect_briefs.enrichment_data`

### Purpose

Stores the assembled enrichment result for a prospect from the multi-provider waterfall pipeline. The `normalized` sub-object provides a consistent application-facing schema regardless of which enrichment provider(s) contributed data.

### JSON Schema (v1)

```json
{
  "$schema": "https://json-schema.org/draft/2020-12",
  "$id": "enrichment_data_v1",
  "type": "object",
  "required": ["schema_version", "provider_results", "normalized", "fetched_at"],
  "properties": {
    "schema_version": {
      "type": "string",
      "const": "1.0",
      "description": "Schema version for forward-compatibility"
    },
    "provider_results": {
      "type": "array",
      "description": "Ordered list of enrichment provider responses (waterfall order)",
      "items": {
        "type": "object",
        "required": ["provider", "raw_data", "fetched_at", "match_confidence"],
        "properties": {
          "provider": {
            "type": "string",
            "description": "Enrichment provider identifier (e.g., 'apollo', 'clearbit', 'pdl')"
          },
          "raw_data": {
            "type": "object",
            "description": "Unmodified provider response payload"
          },
          "fetched_at": {
            "type": "string",
            "format": "date-time",
            "description": "ISO 8601 timestamp of provider fetch"
          },
          "match_confidence": {
            "type": "number",
            "minimum": 0,
            "maximum": 1,
            "description": "Provider-reported or computed match confidence (0.0–1.0)"
          },
          "error": {
            "type": ["string", "null"],
            "description": "Error message if provider call failed; null on success"
          }
        }
      }
    },
    "normalized": {
      "type": "object",
      "description": "Application-normalized prospect profile, provider-agnostic",
      "required": ["name", "company"],
      "properties": {
        "name": {
          "type": ["string", "null"],
          "description": "Full name of prospect (derived PII)"
        },
        "title": {
          "type": ["string", "null"],
          "description": "Current job title"
        },
        "company": {
          "type": ["string", "null"],
          "description": "Current employer / company name (derived PII)"
        },
        "company_domain": {
          "type": ["string", "null"],
          "description": "Company web domain (e.g., 'acme.com')"
        },
        "industry": {
          "type": ["string", "null"],
          "description": "Industry vertical (e.g., 'Financial Services', 'Healthcare')"
        },
        "company_size": {
          "type": ["string", "null"],
          "description": "Employee count range (e.g., '500-1000', '1000+')"
        },
        "location": {
          "type": ["string", "null"],
          "description": "City, State / Country"
        },
        "seniority_level": {
          "type": ["string", "null"],
          "enum": ["C-Level", "VP", "Director", "Manager", "Individual Contributor", "Unknown", null],
          "description": "Inferred seniority tier"
        },
        "linkedin_url": {
          "type": ["string", "null"],
          "format": "uri",
          "description": "LinkedIn profile URL (PII — DO NOT store plaintext here; reference only)"
        },
        "skills": {
          "type": "array",
          "items": {"type": "string"},
          "description": "List of inferred or self-reported skills"
        },
        "technologies": {
          "type": "array",
          "items": {"type": "string"},
          "description": "Technologies/tools associated with the company or prospect"
        },
        "funding_stage": {
          "type": ["string", "null"],
          "description": "Company funding stage (e.g., 'Series B', 'Public')"
        },
        "annual_revenue_range": {
          "type": ["string", "null"],
          "description": "Company annual revenue estimate (e.g., '$10M-$50M')"
        },
        "extensions": {
          "type": "object",
          "description": "Reserved for future normalized fields without schema versioning"
        }
      }
    },
    "fetched_at": {
      "type": "string",
      "format": "date-time",
      "description": "ISO 8601 timestamp when the waterfall completed"
    },
    "waterfall_stopped_at_provider": {
      "type": ["string", "null"],
      "description": "Provider name where the waterfall stopped (≥80% confidence reached); null if all providers were tried"
    },
    "overall_confidence": {
      "type": "number",
      "minimum": 0,
      "maximum": 1,
      "description": "Aggregated confidence across all providers (mirrors prospect_briefs.confidence_score)"
    },
    "low_confidence_flag": {
      "type": "boolean",
      "description": "True when confidence < 0.5 — UI should surface a warning to the SE"
    }
  }
}
```

### Sample Payload

```json
{
  "schema_version": "1.0",
  "provider_results": [
    {
      "provider": "apollo",
      "raw_data": {
        "person": {
          "id": "apollo-synthetic-001",
          "first_name": "Synthetic",
          "last_name": "Alpha",
          "title": "VP of Engineering",
          "organization": {"name": "Fictitious Corp A", "website_url": "https://fictitious-corp-a.dev"},
          "city": "San Francisco",
          "state": "CA",
          "country": "US"
        }
      },
      "fetched_at": "2025-06-15T10:30:00Z",
      "match_confidence": 0.92,
      "error": null
    },
    {
      "provider": "clearbit",
      "raw_data": null,
      "fetched_at": "2025-06-15T10:30:05Z",
      "match_confidence": 0.0,
      "error": "404 Person not found"
    }
  ],
  "normalized": {
    "name": "Synthetic Alpha",
    "title": "VP of Engineering",
    "company": "Fictitious Corp A",
    "company_domain": "fictitious-corp-a.dev",
    "industry": "Software / SaaS",
    "company_size": "200-500",
    "location": "San Francisco, CA, US",
    "seniority_level": "VP",
    "linkedin_url": null,
    "skills": ["Cloud Architecture", "Python", "Team Leadership"],
    "technologies": ["AWS", "Kubernetes", "PostgreSQL"],
    "funding_stage": "Series C",
    "annual_revenue_range": "$50M-$100M",
    "extensions": {}
  },
  "fetched_at": "2025-06-15T10:30:06Z",
  "waterfall_stopped_at_provider": "apollo",
  "overall_confidence": 0.92,
  "low_confidence_flag": false
}
```

---

## `prospect_briefs.source_attribution`

### Purpose

Maps each normalized field name to the enrichment provider that supplied that value. Enables the UI to surface "Source: Apollo" citations next to prospect data.

### JSON Schema (v1)

```json
{
  "$schema": "https://json-schema.org/draft/2020-12",
  "$id": "source_attribution_v1",
  "type": "object",
  "description": "Map of normalized field name → attribution object",
  "additionalProperties": {
    "type": "object",
    "required": ["provider"],
    "properties": {
      "provider": {
        "type": "string",
        "description": "Enrichment provider identifier"
      },
      "provider_url": {
        "type": ["string", "null"],
        "format": "uri",
        "description": "Provider's public profile URL for the field (if available)"
      },
      "fetched_at": {
        "type": "string",
        "format": "date-time"
      }
    }
  }
}
```

### Sample Payload

```json
{
  "name": {"provider": "apollo", "provider_url": null, "fetched_at": "2025-06-15T10:30:00Z"},
  "title": {"provider": "apollo", "provider_url": null, "fetched_at": "2025-06-15T10:30:00Z"},
  "company": {"provider": "apollo", "provider_url": null, "fetched_at": "2025-06-15T10:30:00Z"},
  "industry": {"provider": "apollo", "provider_url": null, "fetched_at": "2025-06-15T10:30:00Z"},
  "technologies": {"provider": "builtwith", "provider_url": "https://builtwith.com/fictitious-corp-a.dev", "fetched_at": "2025-06-15T10:31:00Z"}
}
```

---

## `demo_scripts.content`

### Purpose

Stores the structured, SE-editable demo script generated by the AI Script Agent. Sections map to presentation stages (e.g., discovery, demo, close). Metadata captures persona and industry targeting.

### JSON Schema (v1)

```json
{
  "$schema": "https://json-schema.org/draft/2020-12",
  "$id": "demo_script_content_v1",
  "type": "object",
  "required": ["schema_version", "sections", "metadata"],
  "properties": {
    "schema_version": {
      "type": "string",
      "const": "1.0"
    },
    "sections": {
      "type": "array",
      "minItems": 1,
      "description": "Ordered list of script sections",
      "items": {
        "type": "object",
        "required": ["section_id", "title", "body"],
        "properties": {
          "section_id": {
            "type": "string",
            "description": "Stable identifier for this section (e.g., 'discovery', 'pain_points', 'demo_flow', 'close')"
          },
          "title": {
            "type": "string",
            "description": "Display title for this section"
          },
          "body": {
            "type": "string",
            "description": "Main narrative / talking points for the section (Markdown supported)"
          },
          "discovery_questions": {
            "type": "array",
            "items": {
              "type": "object",
              "required": ["question"],
              "properties": {
                "question": {"type": "string"},
                "rationale": {"type": "string", "description": "Why this question is relevant for this persona"},
                "follow_up": {"type": ["string", "null"]}
              }
            },
            "description": "Tailored discovery questions for this section"
          },
          "competitive_context": {
            "type": "array",
            "items": {
              "type": "object",
              "required": ["competitor", "differentiator"],
              "properties": {
                "competitor": {"type": "string"},
                "differentiator": {"type": "string"},
                "source_document_id": {
                  "type": ["string", "null"],
                  "description": "UUID of knowledge_documents record; enables cited sourcing"
                }
              }
            },
            "description": "Competitive positioning notes injected from RAG knowledge base"
          },
          "rag_citations": {
            "type": "array",
            "items": {
              "type": "object",
              "required": ["document_id", "document_title", "excerpt"],
              "properties": {
                "document_id": {"type": "string", "description": "UUID of knowledge_documents record"},
                "document_title": {"type": "string"},
                "excerpt": {"type": "string", "description": "Relevant passage cited from the document"}
              }
            },
            "description": "RAG knowledge base citations supporting this section's content"
          },
          "se_notes": {
            "type": "string",
            "description": "SE-editable free-text notes; persisted on update"
          }
        }
      }
    },
    "metadata": {
      "type": "object",
      "required": ["persona_type", "industry"],
      "properties": {
        "persona_type": {
          "type": "string",
          "description": "Inferred buyer persona (e.g., 'VP Engineering', 'CISO', 'CFO')"
        },
        "industry": {
          "type": "string",
          "description": "Prospect's industry vertical"
        },
        "tone": {
          "type": "string",
          "enum": ["technical", "business", "executive"],
          "description": "Script tone calibration"
        },
        "generated_by_model": {
          "type": "string",
          "description": "LLM model identifier used to generate this version"
        },
        "generation_duration_ms": {
          "type": ["integer", "null"],
          "description": "Time taken to generate this script version"
        },
        "critic_validation_passed": {
          "type": "boolean",
          "description": "Whether the critic agent approved this content as grounded"
        },
        "extensions": {
          "type": "object",
          "description": "Reserved for future metadata fields"
        }
      }
    }
  }
}
```

### Sample Payload

```json
{
  "schema_version": "1.0",
  "sections": [
    {
      "section_id": "discovery",
      "title": "Discovery — Understanding Their World",
      "body": "Open with empathy toward their VP Engineering challenges. Acknowledge the pressure to ship velocity while managing infrastructure cost. Reference their Series C funding as a context for scaling investments.",
      "discovery_questions": [
        {
          "question": "What does your current release cadence look like, and where are the biggest bottlenecks?",
          "rationale": "VP Engineering persona is typically bottlenecked on CI/CD and deployment reliability",
          "follow_up": "How are you currently measuring developer productivity?"
        },
        {
          "question": "As you scale post-Series C, how are you thinking about infrastructure spend as a percentage of revenue?",
          "rationale": "Series C companies face cost discipline pressure; ties our value prop to their current state",
          "follow_up": null
        }
      ],
      "competitive_context": [
        {
          "competitor": "Vendor X",
          "differentiator": "Our platform includes native GitOps with zero-config rollbacks, which Vendor X requires third-party tooling for.",
          "source_document_id": "55555555-0000-0000-0000-000000000002"
        }
      ],
      "rag_citations": [
        {
          "document_id": "55555555-0000-0000-0000-000000000001",
          "document_title": "Product Overview Battle Card v2",
          "excerpt": "Our platform reduces average deployment time by 65% compared to manual pipelines, with zero-downtime blue/green deployments built in."
        }
      ],
      "se_notes": ""
    },
    {
      "section_id": "demo_flow",
      "title": "Live Demo — Deployment Pipeline",
      "body": "Walk through the GitOps-triggered deployment flow. Highlight the rollback capability. Show the cost analytics dashboard — frame it against their Series C OpEx scrutiny.",
      "discovery_questions": [],
      "competitive_context": [],
      "rag_citations": [],
      "se_notes": "Remember to show the Kubernetes cost breakdown view for this persona."
    },
    {
      "section_id": "close",
      "title": "Next Steps and Close",
      "body": "Propose a 2-week POC focused on one production pipeline. Offer to connect their platform team directly with our solutions engineering.",
      "discovery_questions": [],
      "competitive_context": [],
      "rag_citations": [],
      "se_notes": ""
    }
  ],
  "metadata": {
    "persona_type": "VP Engineering",
    "industry": "Software / SaaS",
    "tone": "technical",
    "generated_by_model": "claude-opus-5",
    "generation_duration_ms": 8420,
    "critic_validation_passed": true,
    "extensions": {}
  }
}
```

---

## `knowledge_documents.rbac_tags`

### Purpose

Controls which roles and teams can access this document. Mirrored as payload metadata in Qdrant for vector-search RBAC filtering.

### JSON Schema (v1)

```json
{
  "$schema": "https://json-schema.org/draft/2020-12",
  "$id": "rbac_tags_v1",
  "type": "object",
  "required": ["roles"],
  "properties": {
    "roles": {
      "type": "array",
      "items": {
        "type": "string",
        "enum": ["SE", "SE_Manager", "Pre_Sales_Leader", "Compliance_Officer", "Admin"]
      },
      "description": "List of roles that may access this document. Empty array = no access."
    },
    "teams": {
      "type": "array",
      "items": {"type": "string"},
      "description": "Team IDs (UUIDs) or 'all' for unrestricted team access."
    }
  }
}
```

### Sample Payloads

```json
{"roles": ["SE", "SE_Manager", "Pre_Sales_Leader"], "teams": ["all"]}

{"roles": ["SE_Manager", "Pre_Sales_Leader", "Admin"], "teams": ["all"]}

{"roles": ["Compliance_Officer", "Admin"], "teams": ["all"]}
```

---

## `audit_log.change_details`

### Purpose

Stores contextual information about the audited operation. Structure varies by `operation` type. **Must NOT contain plaintext PII** — use UUID references and field names only.

### JSON Schema (v1)

```json
{
  "$schema": "https://json-schema.org/draft/2020-12",
  "$id": "change_details_v1",
  "type": "object",
  "properties": {
    "schema_version": {"type": "string", "const": "1.0"},
    "changed_fields": {
      "type": "array",
      "items": {"type": "string"},
      "description": "List of field names that changed (no values — values may be PII)"
    },
    "dsr_request_id": {
      "type": ["string", "null"],
      "description": "DSR job UUID for dsr_erase operations"
    },
    "ip_address": {
      "type": ["string", "null"],
      "description": "Client IP hash (not plaintext IP); omit if not available"
    },
    "user_agent_hash": {
      "type": ["string", "null"],
      "description": "Hashed user agent string"
    },
    "reason": {
      "type": ["string", "null"],
      "description": "Human-readable reason for admin operations"
    },
    "extensions": {
      "type": "object"
    }
  }
}
```

### Sample Payloads by Operation

**`create` (engagement):**
```json
{
  "schema_version": "1.0",
  "changed_fields": ["id", "prospect_id", "user_id", "team_id", "status"],
  "dsr_request_id": null,
  "ip_address": "hashed-ip-abc123",
  "user_agent_hash": null,
  "reason": null,
  "extensions": {}
}
```

**`dsr_erase` (prospect):**
```json
{
  "schema_version": "1.0",
  "changed_fields": ["email_encrypted", "linkedin_url_encrypted", "name_encrypted", "company_encrypted"],
  "dsr_request_id": "dsr-xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx",
  "ip_address": null,
  "user_agent_hash": null,
  "reason": "GDPR Article 17 erasure request",
  "extensions": {}
}
```

**`access_denied`:**
```json
{
  "schema_version": "1.0",
  "changed_fields": [],
  "dsr_request_id": null,
  "ip_address": "hashed-ip-def456",
  "user_agent_hash": null,
  "reason": "Engagement team_id mismatch for SE_Manager role",
  "extensions": {}
}
```

---

## Versioning Approach

All JSONB schemas include a `schema_version` field at the root level (string, semver format `"MAJOR.MINOR"`).

### Compatibility Rules

| Change Type | Action |
|---|---|
| Add optional field | Increment MINOR (e.g., `"1.0"` → `"1.1"`). Readers must handle absent fields gracefully. |
| Add required field | Increment MAJOR (e.g., `"1.0"` → `"2.0"`). Requires backfill migration and reader update. |
| Remove field | Increment MAJOR. Readers must not assume field presence. |
| Rename field | Increment MAJOR. Treated as remove + add. |
| Change type of existing field | Increment MAJOR. |

### Schema Version Column

Application code reads `enrichment_data->>'schema_version'` before deserializing to dispatch to the correct parser version. Unknown versions should be logged as a warning and returned unparsed to the caller rather than rejected outright.

---

## Validation Rules

Application code MUST validate JSONB on write. Recommended validation library per service:

| Service | Language | Library |
|---|---|---|
| Prospect Research Service | Python | `jsonschema` (Draft 2020-12) |
| AI Orchestration Service | Python | `jsonschema` (Draft 2020-12) |
| BFF / Engagement Service | Node.js/TypeScript | `ajv` v8 with `ajv-formats` |

**Pre-write validation failures must:**
1. Return a `422 Unprocessable Entity` HTTP error (BFF) or raise a structured `ValidationError` (service layer).
2. Write an `audit_log` entry with `operation = 'create'` or `operation = 'update'` noting the validation failure in `change_details.reason`.
3. Never persist malformed JSONB that would fail schema validation.
