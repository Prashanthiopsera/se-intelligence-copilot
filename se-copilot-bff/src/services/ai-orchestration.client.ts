import fetch from 'node-fetch';
import { config } from '../config';
import { ApiError } from '../utils/errors';
import { DraftSource, DraftType } from '../dto/followup.dto';

/**
 * Internal HTTP client for the AI Orchestration Service (se-copilot-ai,
 * Python/LangGraph). Talks to POST /agents/followup/draft, which runs
 * the generate-then-critique follow-up agent graph.
 *
 * On timeout / network failure / non-2xx response this throws a 503
 * ApiError — the BFF must never fabricate or return a partial draft
 * when the orchestration service is unavailable.
 */

export interface GenerateFollowUpDraftRequest {
  engagementId: string;
  draftType: DraftType;
  prospectBrief: Record<string, unknown> | null;
  meetingNotes: string | null;
  contextTruncated: boolean;
}

export interface GenerateFollowUpDraftResult {
  content: string;
  confidenceScore: number;
  sources: DraftSource[];
}

export interface AiOrchestrationClient {
  generateFollowUpDraft(
    request: GenerateFollowUpDraftRequest,
  ): Promise<GenerateFollowUpDraftResult>;
}

export class HttpAiOrchestrationClient implements AiOrchestrationClient {
  constructor(
    private readonly baseUrl: string = config.aiOrchestration.baseUrl,
    private readonly timeoutMs: number = config.aiOrchestration.timeoutMs,
  ) {}

  async generateFollowUpDraft(
    request: GenerateFollowUpDraftRequest,
  ): Promise<GenerateFollowUpDraftResult> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);

    try {
      const response = await fetch(`${this.baseUrl}/api/v1/agents/followup/draft`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          engagement_id: request.engagementId,
          draft_type: request.draftType,
          prospect_brief: request.prospectBrief,
          meeting_notes: request.meetingNotes,
          context_truncated: request.contextTruncated,
        }),
        signal: controller.signal as never,
      });

      if (!response.ok) {
        throw ApiError.serviceUnavailable('Draft generation service temporarily unavailable');
      }

      const body = (await response.json()) as {
        content: string;
        confidence_score: number;
        sources: DraftSource[];
      };

      return {
        content: body.content,
        confidenceScore: body.confidence_score,
        sources: body.sources ?? [],
      };
    } catch (err) {
      if (err instanceof ApiError) throw err;
      // Network error, abort (timeout), or JSON parse failure — all map
      // to 503 per the Error Handling policy; internal details are
      // logged, never exposed to the caller.
      // eslint-disable-next-line no-console
      console.error('[ai-orchestration.client] follow-up draft generation failed', {
        engagementId: request.engagementId,
        error: err instanceof Error ? err.message : String(err),
      });
      throw ApiError.serviceUnavailable('Draft generation service temporarily unavailable');
    } finally {
      clearTimeout(timer);
    }
  }
}
