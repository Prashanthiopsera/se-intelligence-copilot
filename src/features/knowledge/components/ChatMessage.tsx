import { getKnowledgeConfidenceLevel } from '../utils/confidence';
import type { ChatMessageData } from '../types';
import { CitedAnswer } from './CitedAnswer';
import { KnowledgeLimitedMessage } from './KnowledgeLimitedMessage';
import { PartialConfidenceNote } from './PartialConfidenceNote';
import './ChatMessage.css';

export interface ChatMessageProps {
  message: ChatMessageData;
}

/**
 * Renders a single chat message. Assistant messages are routed based on
 * their knowledge confidence level:
 * - `no_results` -> {@link KnowledgeLimitedMessage} (no fabricated answer).
 * - `partial` -> {@link CitedAnswer} plus an inline {@link PartialConfidenceNote}.
 * - `normal` -> {@link CitedAnswer} rendered with no extra caveats.
 *
 * If a message doesn't carry a pre-computed `knowledgeLevel` (e.g. it
 * predates WO-052, or the SSE stream errored before confidence/citation
 * events arrived), the level is derived defensively from the available
 * citation/confidence data, defaulting to `no_results` when that data is
 * incomplete.
 */
export function ChatMessage({ message }: ChatMessageProps) {
  if (message.role === 'user') {
    return (
      <div className="chat-message chat-message--user">
        <p className="chat-message__content">{message.content}</p>
      </div>
    );
  }

  if (message.isStreaming) {
    return (
      <div
        className="chat-message chat-message--assistant chat-message--streaming"
        aria-live="polite"
      >
        <p className="chat-message__content">{message.content || 'Thinking…'}</p>
      </div>
    );
  }

  const knowledgeLevel =
    message.knowledgeLevel ??
    getKnowledgeConfidenceLevel({
      citations: message.citations,
      confidence: message.confidence,
      erroredBeforeComplete: message.erroredBeforeComplete,
    });

  if (knowledgeLevel === 'no_results') {
    return <KnowledgeLimitedMessage />;
  }

  if (knowledgeLevel === 'partial') {
    return (
      <div className="chat-message chat-message--assistant">
        <CitedAnswer
          answer={message.content}
          citations={message.citations ?? []}
          confidenceLevel="medium"
        />
        <PartialConfidenceNote />
      </div>
    );
  }

  return (
    <div className="chat-message chat-message--assistant">
      <CitedAnswer answer={message.content} citations={message.citations ?? []} confidenceLevel="high" />
    </div>
  );
}
