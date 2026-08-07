import { FollowUpService } from '../../src/services/followup.service';
import { InMemoryFollowUpRepository } from '../../src/repositories/followup.repository';
import { InMemoryAuditService } from '../../src/services/audit.service';
import { AiOrchestrationClient } from '../../src/services/ai-orchestration.client';
import {
  ENGAGEMENT_WITH_RICH_CONTEXT,
  ENGAGEMENT_WITH_SPARSE_CONTEXT,
  OWNER_USER_ID,
} from '../fixtures/engagements.fixture';
import {
  RICH_CONTEXT_DRAFT_RESULT,
  SPARSE_CONTEXT_DRAFT_RESULT,
} from '../fixtures/llm-responses.fixture';

function buildStubAiClient(result: typeof RICH_CONTEXT_DRAFT_RESULT): AiOrchestrationClient {
  return {
    generateFollowUpDraft: jest.fn().mockResolvedValue(result),
  };
}

describe('FollowUpService.createDraft', () => {
  it('persists a high-confidence draft and writes an audit log entry', async () => {
    const aiClient = buildStubAiClient(RICH_CONTEXT_DRAFT_RESULT);
    const followUpRepository = new InMemoryFollowUpRepository();
    const auditService = new InMemoryAuditService();
    const service = new FollowUpService(aiClient, followUpRepository, auditService);

    const response = await service.createDraft(OWNER_USER_ID, ENGAGEMENT_WITH_RICH_CONTEXT, {
      engagement_id: ENGAGEMENT_WITH_RICH_CONTEXT.engagementId,
      draft_type: 'follow_up',
    });

    expect(response.status).toBe('draft');
    expect(response.confidence_score).toBe(RICH_CONTEXT_DRAFT_RESULT.confidenceScore);
    expect(response.sources.length).toBeGreaterThan(0);
    expect(response.draft_id).toBeTruthy();

    expect(auditService.entries).toHaveLength(1);
    expect(auditService.entries[0]).toMatchObject({
      actorId: OWNER_USER_ID,
      operation: 'create',
      resourceType: 'followup_draft',
      resourceId: response.draft_id,
    });
  });

  it('returns a low-confidence draft with a context-limited message for sparse engagement context', async () => {
    const aiClient = buildStubAiClient(SPARSE_CONTEXT_DRAFT_RESULT);
    const followUpRepository = new InMemoryFollowUpRepository();
    const auditService = new InMemoryAuditService();
    const service = new FollowUpService(aiClient, followUpRepository, auditService);

    const response = await service.createDraft(OWNER_USER_ID, ENGAGEMENT_WITH_SPARSE_CONTEXT, {
      engagement_id: ENGAGEMENT_WITH_SPARSE_CONTEXT.engagementId,
      draft_type: 'meeting_prep',
    });

    expect(response.confidence_score).toBeLessThan(0.5);
    expect(response.content.toLowerCase()).toContain('context');
    expect(response.sources).toEqual([]);
  });

  it('flags context_truncated when meeting_notes exceeds the max length', async () => {
    const aiClient = buildStubAiClient(RICH_CONTEXT_DRAFT_RESULT);
    const followUpRepository = new InMemoryFollowUpRepository();
    const auditService = new InMemoryAuditService();
    const service = new FollowUpService(aiClient, followUpRepository, auditService);

    const longNotes = 'x'.repeat(60_000);
    const response = await service.createDraft(OWNER_USER_ID, ENGAGEMENT_WITH_RICH_CONTEXT, {
      engagement_id: ENGAGEMENT_WITH_RICH_CONTEXT.engagementId,
      draft_type: 'follow_up',
      meeting_notes: longNotes,
    });

    expect(response.context_truncated).toBe(true);
    expect(aiClient.generateFollowUpDraft).toHaveBeenCalledWith(
      expect.objectContaining({ contextTruncated: true }),
    );
  });

  it('creates a unique draft_id for concurrent requests on the same engagement', async () => {
    const aiClient = buildStubAiClient(RICH_CONTEXT_DRAFT_RESULT);
    const followUpRepository = new InMemoryFollowUpRepository();
    const auditService = new InMemoryAuditService();
    const service = new FollowUpService(aiClient, followUpRepository, auditService);

    const request = {
      engagement_id: ENGAGEMENT_WITH_RICH_CONTEXT.engagementId,
      draft_type: 'follow_up' as const,
    };

    const [first, second] = await Promise.all([
      service.createDraft(OWNER_USER_ID, ENGAGEMENT_WITH_RICH_CONTEXT, request),
      service.createDraft(OWNER_USER_ID, ENGAGEMENT_WITH_RICH_CONTEXT, request),
    ]);

    expect(first.draft_id).not.toBe(second.draft_id);
  });
});
