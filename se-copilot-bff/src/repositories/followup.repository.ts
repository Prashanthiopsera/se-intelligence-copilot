import { Queryable } from '../db/pool';
import { config } from '../config';
import { DraftSource, DraftStatus, DraftType } from '../dto/followup.dto';

/**
 * CRUD access to the `followup_drafts` table using parameterized
 * queries only (policy A05 - Injection). `draft_content` is written and
 * read through pgcrypto's `pgp_sym_encrypt` / `pgp_sym_decrypt` so the
 * PII-bearing payload is encrypted at rest (policy A04 / Confidential
 * data classification).
 */

export interface FollowUpDraftRecord {
  draftId: string;
  engagementId: string;
  userId: string;
  content: string;
  draftType: DraftType;
  status: DraftStatus;
  confidenceScore: number;
  sources: DraftSource[];
  createdAt: string;
  updatedAt: string;
  confirmedAt: string | null;
}

export interface CreateFollowUpDraftInput {
  engagementId: string;
  userId: string;
  content: string;
  draftType: DraftType;
  confidenceScore: number;
  sources: DraftSource[];
}

export interface FollowUpRepository {
  create(input: CreateFollowUpDraftInput): Promise<FollowUpDraftRecord>;
  findById(draftId: string): Promise<FollowUpDraftRecord | null>;
  findByUserAndEngagement(userId: string, engagementId: string): Promise<FollowUpDraftRecord[]>;
}

interface FollowUpDraftRow {
  draft_id: string;
  engagement_id: string;
  user_id: string;
  content: string;
  draft_type: DraftType;
  status: DraftStatus;
  confidence_score: string;
  sources: DraftSource[];
  created_at: string;
  updated_at: string;
  confirmed_at: string | null;
}

function rowToRecord(row: FollowUpDraftRow): FollowUpDraftRecord {
  return {
    draftId: row.draft_id,
    engagementId: row.engagement_id,
    userId: row.user_id,
    content: row.content,
    draftType: row.draft_type,
    status: row.status,
    confidenceScore: Number.parseFloat(row.confidence_score),
    sources: row.sources ?? [],
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    confirmedAt: row.confirmed_at,
  };
}

export class PostgresFollowUpRepository implements FollowUpRepository {
  constructor(private readonly db: Queryable) {}

  async create(input: CreateFollowUpDraftInput): Promise<FollowUpDraftRecord> {
    // draft_content is JSONB holding a hex-encoded pgp_sym_encrypt
    // ciphertext (see migration comment): the plaintext never touches
    // disk unencrypted.
    const result = await this.db.query<FollowUpDraftRow>(
      `INSERT INTO followup_drafts
         (engagement_id, user_id, draft_content, draft_type, status, confidence_score, sources)
       VALUES
         ($1, $2, to_jsonb(encode(pgp_sym_encrypt($3, $4), 'hex')), $5, 'draft', $6, $7::jsonb)
       RETURNING
         draft_id,
         engagement_id,
         user_id,
         pgp_sym_decrypt(decode(draft_content #>> '{}', 'hex'), $4) AS content,
         draft_type,
         status,
         confidence_score,
         sources,
         created_at,
         updated_at,
         confirmed_at`,
      [
        input.engagementId,
        input.userId,
        input.content,
        config.db.encryptionKey,
        input.draftType,
        input.confidenceScore,
        JSON.stringify(input.sources),
      ],
    );

    return rowToRecord(result.rows[0]);
  }

  async findById(draftId: string): Promise<FollowUpDraftRecord | null> {
    const result = await this.db.query<FollowUpDraftRow>(
      `SELECT
         draft_id,
         engagement_id,
         user_id,
         pgp_sym_decrypt(decode(draft_content #>> '{}', 'hex'), $2) AS content,
         draft_type,
         status,
         confidence_score,
         sources,
         created_at,
         updated_at,
         confirmed_at
       FROM followup_drafts
       WHERE draft_id = $1`,
      [draftId, config.db.encryptionKey],
    );

    if (result.rowCount === 0) return null;
    return rowToRecord(result.rows[0]);
  }

  async findByUserAndEngagement(userId: string, engagementId: string): Promise<FollowUpDraftRecord[]> {
    const result = await this.db.query<FollowUpDraftRow>(
      `SELECT
         draft_id,
         engagement_id,
         user_id,
         pgp_sym_decrypt(decode(draft_content #>> '{}', 'hex'), $3) AS content,
         draft_type,
         status,
         confidence_score,
         sources,
         created_at,
         updated_at,
         confirmed_at
       FROM followup_drafts
       WHERE user_id = $1 AND engagement_id = $2
       ORDER BY created_at DESC`,
      [userId, engagementId, config.db.encryptionKey],
    );

    return result.rows.map(rowToRecord);
  }
}

/**
 * In-memory implementation used by unit/integration tests so repository
 * consumers (service/controller) can be exercised without a live
 * PostgreSQL instance.
 */
export class InMemoryFollowUpRepository implements FollowUpRepository {
  private readonly records = new Map<string, FollowUpDraftRecord>();

  private seq = 0;

  async create(input: CreateFollowUpDraftInput): Promise<FollowUpDraftRecord> {
    this.seq += 1;
    const now = new Date(0).toISOString();
    const record: FollowUpDraftRecord = {
      draftId: `00000000-0000-4000-8000-${String(this.seq).padStart(12, '0')}`,
      engagementId: input.engagementId,
      userId: input.userId,
      content: input.content,
      draftType: input.draftType,
      status: 'draft',
      confidenceScore: input.confidenceScore,
      sources: input.sources,
      createdAt: now,
      updatedAt: now,
      confirmedAt: null,
    };
    this.records.set(record.draftId, record);
    return record;
  }

  async findById(draftId: string): Promise<FollowUpDraftRecord | null> {
    return this.records.get(draftId) ?? null;
  }

  async findByUserAndEngagement(userId: string, engagementId: string): Promise<FollowUpDraftRecord[]> {
    return Array.from(this.records.values()).filter(
      (record) => record.userId === userId && record.engagementId === engagementId,
    );
  }
}
