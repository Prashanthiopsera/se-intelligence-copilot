import { Request, Response, NextFunction } from 'express';
import { ZodError } from 'zod';
import { formatZodIssues, parseCreateFollowUpDraftRequest } from '../dto/followup.dto';
import { FollowUpService } from '../services/followup.service';
import { ApiError } from '../utils/errors';
import { EngagementRecord } from '../repositories/engagement.repository';

/**
 * HTTP controller for the follow-up drafting endpoint. Responsible for
 * input validation and response formatting only; all business logic is
 * delegated to FollowUpService (clean-code / single-responsibility
 * policy).
 */
export class FollowUpController {
  constructor(private readonly followUpService: FollowUpService) {}

  createDraft = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!req.user) {
        next(ApiError.unauthenticated());
        return;
      }

      let parsed;
      try {
        parsed = parseCreateFollowUpDraftRequest(req.body);
      } catch (err) {
        if (err instanceof ZodError) {
          next(
            ApiError.validation('Request payload failed validation', {
              issues: formatZodIssues(err.issues),
            }),
          );
          return;
        }
        throw err;
      }

      // Populated by requireEngagementOwnership after confirming this
      // user owns the engagement referenced in the request body.
      const engagement = res.locals.engagement as EngagementRecord | undefined;
      if (!engagement) {
        next(ApiError.internal('Engagement context missing after authorization check'));
        return;
      }

      const draft = await this.followUpService.createDraft(req.user.userId, engagement, parsed);
      res.status(201).json(draft);
    } catch (err) {
      next(err);
    }
  };
}
