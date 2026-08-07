import { useCallback, useRef, useState } from 'react';
import { getKnowledgeConfidenceLevel } from '../utils/confidence';
import type { ChatMessageData, KnowledgeCitation, KnowledgeConfidenceLevel } from '../types';

const DEFAULT_ENDPOINT = '/api/v1/knowledge/query';

export interface UseKnowledgeQueryOptions {
  /** BFF knowledge query endpoint. Defaults to `/api/v1/knowledge/query`. */
  endpoint?: string;
}

export interface UseKnowledgeQueryResult {
  messages: ChatMessageData[];
  isStreaming: boolean;
  error: string | null;
  askQuestion: (question: string) => Promise<void>;
}

/**
 * Drives the knowledge chat: sends a question to the RAG knowledge-query
 * endpoint, consumes the streamed SSE response (`token`, `citations`,
 * `confidence`, `done`, `error` events), and — once the response completes
 * (or errors) — computes the `knowledgeLevel` for the assistant message so
 * {@link ChatMessage} can render the correct knowledge-limited / partial /
 * normal variant.
 *
 * Per the "never fabricate" constraint, if the stream errors before a
 * confidence or citations event arrives, the resulting message defaults to
 * the `no_results` knowledge level rather than showing whatever partial
 * answer text had streamed in.
 */
export function useKnowledgeQuery(options: UseKnowledgeQueryOptions = {}): UseKnowledgeQueryResult {
  const endpoint = options.endpoint ?? DEFAULT_ENDPOINT;
  const [messages, setMessages] = useState<ChatMessageData[]>([]);
  const [isStreaming, setIsStreaming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const idCounter = useRef(0);

  const nextId = useCallback((prefix: string) => {
    idCounter.current += 1;
    return `${prefix}-${idCounter.current}`;
  }, []);

  const askQuestion = useCallback(
    async (question: string) => {
      const trimmed = question.trim();
      if (!trimmed) return;

      const userMessage: ChatMessageData = {
        id: nextId('user'),
        role: 'user',
        content: trimmed,
      };

      const assistantId = nextId('assistant');
      const assistantMessage: ChatMessageData = {
        id: assistantId,
        role: 'assistant',
        content: '',
        citations: [],
        confidence: null,
        isStreaming: true,
      };

      setMessages((prev) => [...prev, userMessage, assistantMessage]);
      setIsStreaming(true);
      setError(null);

      let answer = '';
      let citations: KnowledgeCitation[] = [];
      let confidence: number | null = null;
      let erroredBeforeComplete = false;

      const finalize = (level: KnowledgeConfidenceLevel) => {
        setMessages((prev) =>
          prev.map((message) =>
            message.id === assistantId
              ? {
                  ...message,
                  content: answer,
                  citations,
                  confidence,
                  knowledgeLevel: level,
                  isStreaming: false,
                  erroredBeforeComplete,
                }
              : message
          )
        );
        setIsStreaming(false);
      };

      try {
        const response = await fetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ query: trimmed }),
        });

        if (!response.ok || !response.body) {
          erroredBeforeComplete = true;
          throw new Error(`Knowledge query failed with status ${response.status}`);
        }

        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        let sawDoneEvent = false;

        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });

          const rawEvents = buffer.split('\n\n');
          buffer = rawEvents.pop() ?? '';

          for (const rawEvent of rawEvents) {
            const eventName = rawEvent.match(/^event:\s*(.+)$/m)?.[1]?.trim();
            const dataLine = rawEvent.match(/^data:\s*(.+)$/m)?.[1]?.trim();
            if (!eventName || !dataLine) continue;

            const payload = JSON.parse(dataLine);

            switch (eventName) {
              case 'token':
                answer += payload.token ?? '';
                break;
              case 'citations':
                citations = Array.isArray(payload.citations) ? payload.citations : [];
                break;
              case 'confidence':
                confidence = typeof payload.confidence === 'number' ? payload.confidence : null;
                break;
              case 'error':
                erroredBeforeComplete = true;
                break;
              case 'done':
                sawDoneEvent = true;
                break;
              default:
                break;
            }
          }

          if (sawDoneEvent) break;
        }

        finalize(getKnowledgeConfidenceLevel({ citations, confidence, erroredBeforeComplete }));
      } catch (err) {
        erroredBeforeComplete = true;
        setError(err instanceof Error ? err.message : 'Knowledge query failed');
        finalize('no_results');
      }
    },
    [endpoint, nextId]
  );

  return { messages, isStreaming, error, askQuestion };
}
