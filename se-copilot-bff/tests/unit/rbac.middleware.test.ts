import { Request, Response } from 'express';
import { requireEngagementOwnership } from '../../src/middleware/rbac.middleware';
import { InMemoryAuditService } from '../../src/services/audit.service';
import {
  ENGAGEMENT_OWNED_BY_OTHER_USER,
  ENGAGEMENT_WITH_RICH_CONTEXT,
  NON_EXISTENT_ENGAGEMENT_ID,
  OWNER_USER_ID,
  buildInMemoryEngagementRepository,
} from '../fixtures/engagements.fixture';

function buildReqRes(userId: string | undefined, engagementId: string) {
  const req = {
    user: userId ? { userId, email: 'se@example.com', roles: ['SE'] } : undefined,
    body: { engagement_id: engagementId },
    originalUrl: '/api/v1/followups/draft',
  } as unknown as Request;
  const res = { locals: {} } as unknown as Response & { locals: Record<string, unknown> };
  return { req, res };
}

describe('requireEngagementOwnership', () => {
  it('allows access when the authenticated user owns the engagement', async () => {
    const engagementRepository = buildInMemoryEngagementRepository();
    const auditService = new InMemoryAuditService();
    const middleware = requireEngagementOwnership(engagementRepository, auditService);
    const { req, res } = buildReqRes(OWNER_USER_ID, ENGAGEMENT_WITH_RICH_CONTEXT.engagementId);
    const next = jest.fn();

    await middleware(req, res, next);

    expect(next).toHaveBeenCalledWith();
    expect((res as unknown as { locals: Record<string, unknown> }).locals.engagement).toEqual(
      ENGAGEMENT_WITH_RICH_CONTEXT,
    );
    expect(auditService.entries).toHaveLength(0);
  });

  it('denies access with 403 and writes an audit record for another user’s engagement', async () => {
    const engagementRepository = buildInMemoryEngagementRepository();
    const auditService = new InMemoryAuditService();
    const middleware = requireEngagementOwnership(engagementRepository, auditService);
    const { req, res } = buildReqRes(OWNER_USER_ID, ENGAGEMENT_OWNED_BY_OTHER_USER.engagementId);
    const next = jest.fn();

    await middleware(req, res, next);

    expect(next).toHaveBeenCalledTimes(1);
    const err = next.mock.calls[0][0];
    expect(err.statusCode).toBe(403);
    expect(auditService.entries).toHaveLength(1);
    expect(auditService.entries[0]).toMatchObject({
      actorId: OWNER_USER_ID,
      operation: 'access_denied',
      resourceType: 'engagement',
      resourceId: ENGAGEMENT_OWNED_BY_OTHER_USER.engagementId,
    });
  });

  it('returns 401 when there is no authenticated user', async () => {
    const engagementRepository = buildInMemoryEngagementRepository();
    const auditService = new InMemoryAuditService();
    const middleware = requireEngagementOwnership(engagementRepository, auditService);
    const { req, res } = buildReqRes(undefined, ENGAGEMENT_WITH_RICH_CONTEXT.engagementId);
    const next = jest.fn();

    await middleware(req, res, next);

    const err = next.mock.calls[0][0];
    expect(err.statusCode).toBe(401);
  });

  it('returns 404 when the engagement does not exist', async () => {
    const engagementRepository = buildInMemoryEngagementRepository();
    const auditService = new InMemoryAuditService();
    const middleware = requireEngagementOwnership(engagementRepository, auditService);
    const { req, res } = buildReqRes(OWNER_USER_ID, NON_EXISTENT_ENGAGEMENT_ID);
    const next = jest.fn();

    await middleware(req, res, next);

    const err = next.mock.calls[0][0];
    expect(err.statusCode).toBe(404);
  });

  it('returns 400 when engagement_id is not a valid UUID', async () => {
    const engagementRepository = buildInMemoryEngagementRepository();
    const auditService = new InMemoryAuditService();
    const middleware = requireEngagementOwnership(engagementRepository, auditService);
    const { req, res } = buildReqRes(OWNER_USER_ID, 'not-a-uuid');
    const next = jest.fn();

    await middleware(req, res, next);

    const err = next.mock.calls[0][0];
    expect(err.statusCode).toBe(400);
  });
});
