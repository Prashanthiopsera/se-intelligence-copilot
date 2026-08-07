import { NextFunction, Request, Response } from 'express';
import { ApiError } from '../utils/errors';
import { AuditService } from '../services/audit.service';
import { EngagementRepository } from '../repositories/engagement.repository';
import { isValidUuid } from '../utils/sanitize';

/**
 * Deny-by-default ownership RBAC for engagement-scoped resources
 * (policy A01). Only the SE who owns the referenced engagement may act
 * on it. Every denial is written to the immutable audit log with the
 * denied actor and resource before the 403 is returned (US-010).
 *
 * The engagement_id is read from the request body (this endpoint takes
 * it there); a route with the id in params could pass a custom
 * extractor.
 */
export function requireEngagementOwnership(
  engagementRepository: EngagementRepository,
  auditService: AuditService,
  extractEngagementId: (req: Request) => unknown = (req) => req.body?.engagement_id,
) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!req.user) {
        next(ApiError.unauthenticated());
        return;
      }

      const engagementId = extractEngagementId(req);
      if (!isValidUuid(engagementId)) {
        // Malformed input is a validation concern, not an authorization
        // one; let the controller's schema validation produce the
        // detailed 400. We still deny by default here.
        next(ApiError.validation('engagement_id must be a valid UUID', { field: 'engagement_id' }));
        return;
      }

      const engagement = await engagementRepository.findById(engagementId);
      if (!engagement) {
        next(ApiError.notFound('Engagement not found'));
        return;
      }

      if (engagement.ownerUserId !== req.user.userId) {
        await auditService.record({
          actorId: req.user.userId,
          operation: 'access_denied',
          resourceType: 'engagement',
          resourceId: engagementId,
          metadata: { reason: 'not_owner', route: req.originalUrl },
        });
        next(ApiError.forbidden('You do not have access to this engagement'));
        return;
      }

      res.locals.engagement = engagement;
      next();
    } catch (err) {
      next(err);
    }
  };
}
