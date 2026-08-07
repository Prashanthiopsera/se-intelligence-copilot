export type KnowledgeConfidenceLevel = 'no_results' | 'partial' | 'normal';

export interface KnowledgeCitation {
  id: string;
  title: string;
  /** Human-readable source label, e.g. "Battle Card: Enterprise Security". */
  source?: string;
  url?: string;
  snippet?: string;
}

/**
 * Shape of a completed (or errored) knowledge query response coming back
 * from the RAG service, as consumed by the confidence utilities.
 */
export interface KnowledgeQueryResponse {
  answer: string;
  citations: KnowledgeCitation[];
  /** Overall confidence score in the range [0, 1], or null if never reported. */
  confidence: number | null;
  /** True when the SSE stream errored before confidence/citation events arrived. */
  erroredBeforeComplete?: boolean;
}

export type ChatRole = 'user' | 'assistant';

export interface ChatMessageData {
  id: string;
  role: ChatRole;
  content: string;
  citations?: KnowledgeCitation[];
  confidence?: number | null;
  /** Pre-computed knowledge confidence level for assistant messages. */
  knowledgeLevel?: KnowledgeConfidenceLevel;
  isStreaming?: boolean;
  erroredBeforeComplete?: boolean;
}
