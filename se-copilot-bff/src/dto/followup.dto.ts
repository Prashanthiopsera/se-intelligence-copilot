import { z } from 'zod';

/**
 * Shared DTO schemas for the follow-up drafting endpoint.
 *
 * These validate the request body for POST /api/v1/followups/draft and
 * shape the response returned to the caller. Validation failures are
 * surfaced by the controller as 400 VALIDATION_ERROR with field-level
 * detail (API Design Conventions policy).
 */

export const DRAFT_TYPES = ['follow_up', 'meeting_prep'] as const;
export type DraftType = (typeof DRAFT_TYPES)[number];

export const DRAFT_STATUSES = ['draft', 'confirmed', 'discarded'] as const;
export type DraftStatus = (typeof DRAFT_STATUSES)[number];

export const MEETING_NOTES_MAX_LENGTH = 50_000;

const uuidSchema = z.string().uuid({ message: 'engagement_id must be a valid UUID' });

export const CreateFollowUpDraftRequestSchema = z.object({
  engagement_id: uuidSchema,
  draft_type: z.enum(DRAFT_TYPES, {
    errorMap: () => ({ message: `draft_type must be one of: ${DRAFT_TYPES.join(', ')}` }),
  }),
  // Per the "extremely long input" edge case, oversized meeting_notes
  // should be truncated (with a warning) rather than rejected outright,
  // so validation only rejects genuinely unreasonable payloads (an
  // order of magnitude over the documented 50,000 char contract limit).
  // The actual truncation to MEETING_NOTES_MAX_LENGTH happens in
  // FollowUpService via sanitizeText().
  meeting_notes: z
    .string()
    .max(MEETING_NOTES_MAX_LENGTH * 4, 'meeting_notes exceeds the maximum accepted size')
    .optional(),
});

export type CreateFollowUpDraftRequest = z.infer<typeof CreateFollowUpDraftRequestSchema>;

export interface DraftSource {
  type: string;
  reference: string;
  snippet: string;
}

export interface FollowUpDraftResponse {
  draft_id: string;
  engagement_id: string;
  draft_type: DraftType;
  content: string;
  confidence_score: number;
  sources: DraftSource[];
  status: DraftStatus;
  created_at: string;
  context_truncated?: boolean;
}

export interface ValidationIssueDetail {
  field: string;
  message: string;
}

/**
 * Validates and normalizes a raw request body. Throws a ZodError on
 * failure; the controller maps that to the structured 400 response.
 */
export function parseCreateFollowUpDraftRequest(body: unknown): CreateFollowUpDraftRequest {
  return CreateFollowUpDraftRequestSchema.parse(body);
}

export function formatZodIssues(issues: z.ZodIssue[]): ValidationIssueDetail[] {
  return issues.map((issue) => ({
    field: issue.path.join('.') || '(root)',
    message: issue.message,
  }));
}
