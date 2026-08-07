import { Router } from 'express';
import { requireAuth } from '../middleware/auth.middleware';
import { requireEngagementOwnership } from '../middleware/rbac.middleware';
import { FollowUpController } from '../controllers/followup.controller';
import { AuditService } from '../services/audit.service';
import { EngagementRepository } from '../repositories/engagement.repository';

/**
 * Registers POST /api/v1/followups/draft.
 *
 * Middleware order matters: authenticate the session first (401 on
 * failure), then enforce deny-by-default ownership RBAC (403/404 on
 * failure, with an audit record on denial), and only then hand off to
 * the controller for input validation and draft generation.
 */
export function createFollowUpsRouter(
  controller: FollowUpController,
  engagementRepository: EngagementRepository,
  auditService: AuditService,
): Router {
  const router = Router();

  router.post(
    '/draft',
    requireAuth(),
    requireEngagementOwnership(engagementRepository, auditService),
    controller.createDraft,
  );

  return router;
}
