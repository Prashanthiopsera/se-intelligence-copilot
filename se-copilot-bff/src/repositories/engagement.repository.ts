import { Queryable } from '../db/pool';

/**
 * Minimal read-side accessor for the `engagements` table (owned by the
 * Engagement Service / engagement epic). Only what the follow-up flow
 * needs to enforce ownership RBAC and assemble AI context is exposed
 * here: existence, owning user, and any attached prospect brief.
 */
export interface EngagementRecord {
  engagementId: string;
  ownerUserId: string;
  prospectBrief: Record<string, unknown> | null;
  meetingNotes: string | null;
}

export interface EngagementRepository {
  findById(engagementId: string): Promise<EngagementRecord | null>;
}

export class PostgresEngagementRepository implements EngagementRepository {
  constructor(private readonly db: Queryable) {}

  async findById(engagementId: string): Promise<EngagementRecord | null> {
    const result = await this.db.query<{
      engagement_id: string;
      owner_user_id: string;
      prospect_brief: Record<string, unknown> | null;
      meeting_notes: string | null;
    }>(
      `SELECT engagement_id, owner_user_id, prospect_brief, meeting_notes
       FROM engagements
       WHERE engagement_id = $1`,
      [engagementId],
    );

    if (result.rowCount === 0) return null;
    const row = result.rows[0];
    return {
      engagementId: row.engagement_id,
      ownerUserId: row.owner_user_id,
      prospectBrief: row.prospect_brief,
      meetingNotes: row.meeting_notes,
    };
  }
}
