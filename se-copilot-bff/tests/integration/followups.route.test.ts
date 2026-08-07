import request from 'supertest';
import { createApp } from '../../src/app';
import { InMemoryAuditService } from '../../src/services/audit.service';
import { InMemoryFollowUpRepository } from '../../src/repositories/followup.repository';
import { AiOrchestrationClient } from '../../src/services/ai-orchestration.client';
import { ApiError } from '../../src/utils/errors';
import {
  ENGAGEMENT_OWNED_BY_OTHER_USER,
  ENGAGEMENT_WITH_RICH_CONTEXT,
  ENGAGEMENT_WITH_SPARSE_CONTEXT,
  NON_EXISTENT_ENGAGEMENT_ID,
  OWNER_USER_ID,
  buildInMemoryEngagementRepository,
} from '../fixtures/engagements.fixture';
import {
  RICH_CONTEXT_DRAFT_RESULT,
  SPARSE_CONTEXT_DRAFT_RESULT,
} from '../fixtures/llm-responses.fixture';

/**
 * Full HTTP-level integration coverage for POST /api/v1/followups/draft
 * (AC11): request -> auth -> RBAC -> service -> (stubbed) AI
 * orchestration -> in-memory persistence -> audit log, verifying
 * response shape, status codes, and side effects.
 */

function sessionTokenFor(userId: string): string {
  return Buffer.from(JSON.stringify({ userId, email: 'se@example.com', roles: ['SE'] })).toString(
    'base64',
  );
}

function buildApp(aiClient: AiOrchestrationClient) {
  const auditService = new InMemoryAuditService();
  const followUpRepository = new InMemoryFollowUpRepository();
  const engagementRepository = buildInMemoryEngagementRepository();
  const app = createApp({
    auditService,
    followUpRepository,
    engagementRepository,
    aiOrchestrationClient: aiClient,
  });
  return { app, auditService, followUpRepository };
}

describe('POST /api/v1/followups/draft', () => {
  it('creates a draft and returns 201 with the expected response shape', async () => {
    const aiClient: AiOrchestrationClient = {
      generateFollowUpDraft: jest.fn().mockResolvedValue(RICH_CONTEXT_DRAFT_RESULT),
    };
    const { app, auditService } = buildApp(aiClient);

    const res = await request(app)
      .post('/api/v1/followups/draft')
      .set('Authorization', `Bearer ${sessionTokenFor(OWNER_USER_ID)}`)
      .send({ engagement_id: ENGAGEMENT_WITH_RICH_CONTEXT.engagementId, draft_type: 'follow_up' });

    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      engagement_id: ENGAGEMENT_WITH_RICH_CONTEXT.engagementId,
      draft_type: 'follow_up',
      status: 'draft',
      confidence_score: RICH_CONTEXT_DRAFT_RESULT.confidenceScore,
    });
    expect(res.body.draft_id).toBeTruthy();
    expect(Array.isArray(res.body.sources)).toBe(true);
    expect(res.body.sources.length).toBeGreaterThan(0);

    // Audit log records the creation (AC9).
    expect(auditService.entries).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          actorId: OWNER_USER_ID,
          operation: 'create',
          resourceType: 'followup_draft',
          resourceId: res.body.draft_id,
        }),
      ]),
    );
  });

  it('returns 401 for unauthenticated requests', async () => {
    const aiClient: AiOrchestrationClient = { generateFollowUpDraft: jest.fn() };
    const { app } = buildApp(aiClient);

    const res = await request(app)
      .post('/api/v1/followups/draft')
      .send({ engagement_id: ENGAGEMENT_WITH_RICH_CONTEXT.engagementId, draft_type: 'follow_up' });

    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHENTICATED');
  });

  it('returns 400 with actionable details for a missing engagement_id', async () => {
    const aiClient: AiOrchestrationClient = { generateFollowUpDraft: jest.fn() };
    const { app } = buildApp(aiClient);

    const res = await request(app)
      .post('/api/v1/followups/draft')
      .set('Authorization', `Bearer ${sessionTokenFor(OWNER_USER_ID)}`)
      .send({ draft_type: 'follow_up' });

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('returns 404 when the engagement does not exist', async () => {
    const aiClient: AiOrchestrationClient = { generateFollowUpDraft: jest.fn() };
    const { app } = buildApp(aiClient);

    const res = await request(app)
      .post('/api/v1/followups/draft')
      .set('Authorization', `Bearer ${sessionTokenFor(OWNER_USER_ID)}`)
      .send({ engagement_id: NON_EXISTENT_ENGAGEMENT_ID, draft_type: 'follow_up' });

    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
  });

  it('returns 403 and records a denied-access audit entry for another user’s engagement', async () => {
    const aiClient: AiOrchestrationClient = { generateFollowUpDraft: jest.fn() };
    const { app, auditService } = buildApp(aiClient);

    const res = await request(app)
      .post('/api/v1/followups/draft')
      .set('Authorization', `Bearer ${sessionTokenFor(OWNER_USER_ID)}`)
      .send({ engagement_id: ENGAGEMENT_OWNED_BY_OTHER_USER.engagementId, draft_type: 'follow_up' });

    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
    expect(auditService.entries).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          actorId: OWNER_USER_ID,
          operation: 'access_denied',
          resourceType: 'engagement',
          resourceId: ENGAGEMENT_OWNED_BY_OTHER_USER.engagementId,
        }),
      ]),
    );
  });

  it('returns a low-confidence draft with a context-limited message for sparse engagement context', async () => {
    const aiClient: AiOrchestrationClient = {
      generateFollowUpDraft: jest.fn().mockResolvedValue(SPARSE_CONTEXT_DRAFT_RESULT),
    };
    const { app } = buildApp(aiClient);

    const res = await request(app)
      .post('/api/v1/followups/draft')
      .set('Authorization', `Bearer ${sessionTokenFor(OWNER_USER_ID)}`)
      .send({ engagement_id: ENGAGEMENT_WITH_SPARSE_CONTEXT.engagementId, draft_type: 'meeting_prep' });

    expect(res.status).toBe(201);
    expect(res.body.confidence_score).toBeLessThan(0.5);
    expect(res.body.content.toLowerCase()).toContain('context');
  });

  it('returns 503 with retry-after when the AI orchestration service is unavailable', async () => {
    const aiClient: AiOrchestrationClient = {
      generateFollowUpDraft: jest
        .fn()
        .mockRejectedValue(ApiError.serviceUnavailable()),
    };
    const { app } = buildApp(aiClient);

    const res = await request(app)
      .post('/api/v1/followups/draft')
      .set('Authorization', `Bearer ${sessionTokenFor(OWNER_USER_ID)}`)
      .send({ engagement_id: ENGAGEMENT_WITH_RICH_CONTEXT.engagementId, draft_type: 'follow_up' });

    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe('SERVICE_UNAVAILABLE');
    expect(res.headers['retry-after']).toBeDefined();
  });

  it('allows multiple drafts for the same engagement without deduplication', async () => {
    const aiClient: AiOrchestrationClient = {
      generateFollowUpDraft: jest.fn().mockResolvedValue(RICH_CONTEXT_DRAFT_RESULT),
    };
    const { app } = buildApp(aiClient);

    const payload = { engagement_id: ENGAGEMENT_WITH_RICH_CONTEXT.engagementId, draft_type: 'follow_up' };
    const [first, second] = await Promise.all([
      request(app)
        .post('/api/v1/followups/draft')
        .set('Authorization', `Bearer ${sessionTokenFor(OWNER_USER_ID)}`)
        .send(payload),
      request(app)
        .post('/api/v1/followups/draft')
        .set('Authorization', `Bearer ${sessionTokenFor(OWNER_USER_ID)}`)
        .send(payload),
    ]);

    expect(first.status).toBe(201);
    expect(second.status).toBe(201);
    expect(first.body.draft_id).not.toBe(second.body.draft_id);
  });
});
