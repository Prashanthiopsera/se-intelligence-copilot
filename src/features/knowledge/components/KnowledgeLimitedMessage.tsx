import { Card } from '../../../components/ui/Card';
import { ConfidenceIndicator } from '../../../components/ui/ConfidenceIndicator';
import { LowConfidenceAlert } from '../../../components/ui/LowConfidenceAlert';
import './KnowledgeLimitedMessage.css';

export const KNOWLEDGE_LIMITED_MESSAGE =
  'I could not find relevant internal documents to answer this question.';

/**
 * Generic, actionable suggestions shown alongside a knowledge-limited
 * response. These must never reference specific internal document names or
 * systems that may not exist.
 */
export const KNOWLEDGE_LIMITED_SUGGESTIONS: readonly string[] = [
  'Try rephrasing your question',
  'Check if the topic is covered in battle cards or product docs',
  'Contact your SE enablement team for this information.',
];

/**
 * Assistant message rendered when the RAG system found no relevant
 * internal documents (the `no_results` knowledge level). Never renders a
 * fabricated answer — only the low-confidence alert, actionable next
 * steps, and a low confidence indicator.
 */
export function KnowledgeLimitedMessage() {
  return (
    <Card variant="warning" className="knowledge-limited-message">
      <LowConfidenceAlert message={KNOWLEDGE_LIMITED_MESSAGE} />
      <div className="knowledge-limited-message__suggestions">
        <p className="knowledge-limited-message__suggestions-heading">You could try:</p>
        <ul>
          {KNOWLEDGE_LIMITED_SUGGESTIONS.map((suggestion) => (
            <li key={suggestion}>{suggestion}</li>
          ))}
        </ul>
      </div>
      <ConfidenceIndicator level="low" />
    </Card>
  );
}
