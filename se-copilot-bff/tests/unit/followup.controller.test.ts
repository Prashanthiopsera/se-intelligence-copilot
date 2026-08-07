import { Request, Response } from 'express';
import { FollowUpController } from '../../src/controllers/followup.controller';
import { FollowUpService } from '../../src/services/followup.service';
import { ApiError } from '../../src/utils/errors';
import {
  ENGAGEMENT_WITH_RICH_CONTEXT,
  OWNER_USER_ID,
} from '../fixtures/engagements.fixture';

function buildMockRes() {
  const res: Partial<Response> & { locals: Record<string, unknown> } = {
    locals: {},
    status: jest.fn().mockReturnThis(),
    json: jest.fn().mockReturnThis(),
  };
  return res as Response & { locals: Record<string, unknown> };
}

describe('FollowUpController.createDraft', () => {
  it('returns 401 when no authenticated user is present', async () => {
    const service = { createDraft: jest.fn() } as unknown as FollowUpService;
    const controller = new FollowUpController(service);
    const req = { body: {}, user: undefined } as unknown as Request;
    const res = buildMockRes();
    const next = jest.fn();

    await controller.createDraft(req, res, next);

    expect(next).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 401 }));
    expect(service.createDraft).not.toHaveBeenCalled();
  });

  it('returns 400 VALIDATION_ERROR with field details for a missing engagement_id', async () => {
    const service = { createDraft: jest.fn() } as unknown as FollowUpService;
    const controller = new FollowUpController(service);
    const req = {
      body: { draft_type: 'follow_up' },
      user: { userId: OWNER_USER_ID, email: 'se@example.com', roles: ['SE'] },
    } as unknown as Request;
    const res = buildMockRes();
    const next = jest.fn();

    await controller.createDraft(req, res, next);

    expect(next).toHaveBeenCalledTimes(1);
    const err = next.mock.calls[0][0] as ApiError;
    expect(err.statusCode).toBe(400);
    expect(err.code).toBe('VALIDATION_ERROR');
    expect(err.details?.issues).toBeDefined();
  });

  it('returns 400 for an invalid engagement_id format', async () => {
    const service = { createDraft: jest.fn() } as unknown as FollowUpService;
    const controller = new FollowUpController(service);
    const req = {
      body: { engagement_id: 'not-a-uuid', draft_type: 'follow_up' },
      user: { userId: OWNER_USER_ID, email: 'se@example.com', roles: ['SE'] },
    } as unknown as Request;
    const res = buildMockRes();
    const next = jest.fn();

    await controller.createDraft(req, res, next);

    const err = next.mock.calls[0][0] as ApiError;
    expect(err.statusCode).toBe(400);
  });

  it('returns 400 for oversized meeting_notes', async () => {
    const service = { createDraft: jest.fn() } as unknown as FollowUpService;
    const controller = new FollowUpController(service);
    const req = {
      body: {
        engagement_id: ENGAGEMENT_WITH_RICH_CONTEXT.engagementId,
        draft_type: 'follow_up',
        meeting_notes: 'a'.repeat(250_001),
      },
      user: { userId: OWNER_USER_ID, email: 'se@example.com', roles: ['SE'] },
    } as unknown as Request;
    const res = buildMockRes();
    const next = jest.fn();

    await controller.createDraft(req, res, next);

    const err = next.mock.calls[0][0] as ApiError;
    expect(err.statusCode).toBe(400);
  });

  it('returns 201 with the created draft for a valid payload', async () => {
    const draftResponse = {
      draft_id: 'draft-1',
      engagement_id: ENGAGEMENT_WITH_RICH_CONTEXT.engagementId,
      draft_type: 'follow_up' as const,
      content: 'Hello',
      confidence_score: 0.9,
      sources: [],
      status: 'draft' as const,
      created_at: new Date(0).toISOString(),
    };
    const service = {
      createDraft: jest.fn().mockResolvedValue(draftResponse),
    } as unknown as FollowUpService;
    const controller = new FollowUpController(service);
    const req = {
      body: {
        engagement_id: ENGAGEMENT_WITH_RICH_CONTEXT.engagementId,
        draft_type: 'follow_up',
      },
      user: { userId: OWNER_USER_ID, email: 'se@example.com', roles: ['SE'] },
    } as unknown as Request;
    const res = buildMockRes();
    res.locals.engagement = ENGAGEMENT_WITH_RICH_CONTEXT;
    const next = jest.fn();

    await controller.createDraft(req, res, next);

    expect(service.createDraft).toHaveBeenCalledWith(
      OWNER_USER_ID,
      ENGAGEMENT_WITH_RICH_CONTEXT,
      expect.objectContaining({ engagement_id: ENGAGEMENT_WITH_RICH_CONTEXT.engagementId }),
    );
    expect(res.status).toHaveBeenCalledWith(201);
    expect(res.json).toHaveBeenCalledWith(draftResponse);
    expect(next).not.toHaveBeenCalled();
  });
});
