import type { KnowledgeConfidenceLevel, KnowledgeQueryResponse } from '../types';

/**
 * Confidence below this value, when combined with zero citations, means the
 * RAG pipeline found no relevant internal documents at all. The SPA must
 * show the "knowledge limited" no-results state instead of any answer text
 * (see PRD US-009 — never fabricate an answer when no grounding documents
 * exist).
 */
export const KNOWLEDGE_NO_RESULTS_THRESHOLD = 0.3;

/**
 * Confidence below this value (but with at least one citation) means the
 * answer exists but is only partially supported and must carry a visible
 * "please verify" caveat.
 */
export const KNOWLEDGE_PARTIAL_THRESHOLD = 0.5;

/**
 * Number of citations a fully-confident answer is expected to carry. Fewer
 * than this many citations downgrades an otherwise-confident answer to the
 * partial-confidence state, per the "fewer than expected citations" rule.
 */
export const KNOWLEDGE_EXPECTED_CITATION_COUNT = 3;

function normalizeCitationCount(citations: unknown): number {
  if (Array.isArray(citations)) {
    return citations.length;
  }
  if (typeof citations === 'number' && Number.isFinite(citations)) {
    return Math.max(0, Math.trunc(citations));
  }
  return 0;
}

function normalizeConfidence(confidence: number | null | undefined): number {
  if (typeof confidence !== 'number' || Number.isNaN(confidence)) {
    return 0;
  }
  return Math.min(1, Math.max(0, confidence));
}

/**
 * Classifies a knowledge answer as `no_results`, `partial`, or `normal`
 * based on its citation count and overall confidence score.
 *
 * - `no_results`: zero citations were returned. There is no source
 *   attribution to verify the answer against, so — regardless of how
 *   confident the model claims to be — it is treated as though no relevant
 *   internal documents were found (see acceptance criterion: zero citations
 *   and confidence below {@link KNOWLEDGE_NO_RESULTS_THRESHOLD} renders the
 *   knowledge-limited message; a high-confidence, zero-citation answer is
 *   treated the same way since it still has no source to verify).
 * - `partial`: at least one citation exists, but confidence is below
 *   {@link KNOWLEDGE_PARTIAL_THRESHOLD} and/or fewer citations than
 *   {@link KNOWLEDGE_EXPECTED_CITATION_COUNT} were returned.
 * - `normal`: confidence and citation count both meet expectations.
 */
export function isKnowledgeLimited(
  citations: unknown,
  confidence: number | null | undefined
): KnowledgeConfidenceLevel {
  const citationCount = normalizeCitationCount(citations);
  const normalizedConfidence = normalizeConfidence(confidence);

  if (citationCount === 0) {
    return 'no_results';
  }

  if (
    normalizedConfidence < KNOWLEDGE_PARTIAL_THRESHOLD ||
    citationCount < KNOWLEDGE_EXPECTED_CITATION_COUNT
  ) {
    return 'partial';
  }

  return 'normal';
}

export interface KnowledgeConfidenceInput
  extends Partial<Pick<KnowledgeQueryResponse, 'citations' | 'confidence' | 'erroredBeforeComplete'>> {}

/**
 * Computes the knowledge confidence level for a completed (or errored)
 * knowledge query response.
 *
 * Defaults to `no_results` when:
 * - the response itself is missing,
 * - the SSE stream errored before confidence/citation events arrived, or
 * - a confidence score was never reported.
 *
 * This ensures the SPA never silently renders an incomplete or ambiguous
 * response as a normal, trustworthy answer.
 */
export function getKnowledgeConfidenceLevel(
  response: KnowledgeConfidenceInput | null | undefined
): KnowledgeConfidenceLevel {
  if (!response || response.erroredBeforeComplete) {
    return 'no_results';
  }

  if (response.confidence === null || response.confidence === undefined) {
    return 'no_results';
  }

  return isKnowledgeLimited(response.citations, response.confidence);
}
