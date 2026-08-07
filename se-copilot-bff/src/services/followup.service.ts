import { CreateFollowUpDraftRequest, FollowUpDraftResponse } from '../dto/followup.dto';
import { AiOrchestrationClient } from './ai-orchestration.client';
import { AuditService } from './audit.service';
import { EngagementRecord } from '../repositories/engagement.repository';
import { FollowUpRepository } from '../repositories/followup.repository';
import { sanitizeText } from '../utils/sanitize';
import { config } from '../config';

/**
 * Business logic for follow-up draft generation:
 *   1. Sanitize/truncate user-provided meeting notes.
 *   2. Assemble engagement context (prospect brief + notes).
 *   3. Invoke the AI orchestration service (LangGraph follow-up agent).
 *   4. Persist the returned draft with status 'draft' (never auto-sent).
 *   5. Write an immutable audit log record for the creation.
 *
 * Ownership verification happens upstream in the RBAC middleware; this
 * service receives the already-authorized engagement record.
 */
export class FollowUpService {
  constructor(
    private readonly aiClient: AiOrchestrationClient,
    private readonly followUpRepository: FollowUpRepository,
    private readonly auditService: AuditService,
  ) {}

  async createDraft(
    userId: string,
    engagement: EngagementRecord,
    request: CreateFollowUpDraftRequest,
  ): Promise<FollowUpDraftResponse> {
    const { value: sanitizedNotes, truncated } = request.meeting_notes
      ? sanitizeText(request.meeting_notes, { maxLength: config.meetingNotes.maxLength })
      : { value: null as unknown as string, truncated: false };

    const meetingNotes = request.meeting_notes ? sanitizedNotes : engagement.meetingNotes;

    const generation = await this.aiClient.generateFollowUpDraft({
      engagementId: engagement.engagementId,
      draftType: request.draft_type,
      prospectBrief: engagement.prospectBrief,
      meetingNotes,
      contextTruncated: truncated,
    });

    const record = await this.followUpRepository.create({
      engagementId: engagement.engagementId,
      userId,
      content: generation.content,
      draftType: request.draft_type,
      confidenceScore: generation.confidenceScore,
      sources: generation.sources,
    });

    await this.auditService.record({
      actorId: userId,
      operation: 'create',
      resourceType: 'followup_draft',
      resourceId: record.draftId,
      metadata: { engagementId: engagement.engagementId, draftType: request.draft_type },
    });

    const response: FollowUpDraftResponse = {
      draft_id: record.draftId,
      engagement_id: record.engagementId,
      draft_type: record.draftType,
      content: record.content,
      confidence_score: record.confidenceScore,
      sources: record.sources,
      status: record.status,
      created_at: record.createdAt,
    };

    if (truncated) {
      response.context_truncated = true;
    }

    return response;
  }
}
