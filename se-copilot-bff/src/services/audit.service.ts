import { Queryable } from '../db/pool';

/**
 * Immutable audit logging service (cross-cutting infrastructure epic).
 *
 * Every access decision and mutating operation is recorded with actor,
 * timestamp, resource, and operation per policy A09 (Security Logging)
 * and US-010 (deny-by-default RBAC auditing). Records are append-only:
 * this service only ever inserts, never updates or deletes.
 */

export type AuditOperation = 'create' | 'read' | 'update' | 'delete' | 'access_denied';

export interface AuditLogEntry {
  actorId: string;
  operation: AuditOperation;
  resourceType: string;
  resourceId: string | null;
  metadata?: Record<string, unknown>;
}

export interface AuditService {
  record(entry: AuditLogEntry): Promise<void>;
}

export class PostgresAuditService implements AuditService {
  constructor(private readonly db: Queryable) {}

  async record(entry: AuditLogEntry): Promise<void> {
    // The append-only audit store schema is owned by the cross-cutting
    // audit infrastructure epic; this service writes into it via the
    // shared `audit_log` table. Failures here must never be silently
    // swallowed (policy A10) so callers should let this reject and
    // handle/log upstream if the write itself fails.
    await this.db.query(
      `INSERT INTO audit_log (actor_id, operation, resource_type, resource_id, metadata, created_at)
       VALUES ($1, $2, $3, $4, $5, now())`,
      [entry.actorId, entry.operation, entry.resourceType, entry.resourceId, JSON.stringify(entry.metadata ?? {})],
    );
  }
}

/**
 * In-memory audit service used by unit tests / local dev when no
 * database is wired up. Never used in production.
 */
export class InMemoryAuditService implements AuditService {
  public readonly entries: AuditLogEntry[] = [];

  async record(entry: AuditLogEntry): Promise<void> {
    this.entries.push(entry);
  }
}
