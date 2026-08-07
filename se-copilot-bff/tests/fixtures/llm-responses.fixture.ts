import { GenerateFollowUpDraftResult } from '../../src/services/ai-orchestration.client';

/**
 * Deterministic stubbed AI-orchestration responses so BFF tests never
 * depend on a live LLM (AC12).
 */

export const RICH_CONTEXT_DRAFT_RESULT: GenerateFollowUpDraftResult = {
  content:
    'Hi team, thanks for the great discussion today. Attached is the security review doc and pricing for 500 seats as requested. Let’s lock in the Q4 rollout timeline this week.',
  confidenceScore: 0.87,
  sources: [
    { type: 'prospect_brief', reference: 'painPoints', snippet: 'manual QA bottlenecks' },
    { type: 'meeting_notes', reference: 'pricing_request', snippet: 'pricing breakdown for 500 seats' },
  ],
};

export const SPARSE_CONTEXT_DRAFT_RESULT: GenerateFollowUpDraftResult = {
  content:
    'We do not have sufficient engagement context (no prospect brief or meeting notes) to draft specific follow-up details. This is a placeholder draft — please review and add details before sending.',
  confidenceScore: 0.15,
  sources: [],
};
