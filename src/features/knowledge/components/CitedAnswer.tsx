import { ConfidenceIndicator } from '../../../components/ui/ConfidenceIndicator';
import type { KnowledgeCitation } from '../types';
import './CitedAnswer.css';

export interface CitedAnswerProps {
  answer: string;
  citations: KnowledgeCitation[];
  /** Optional confidence badge; omit to hide the indicator entirely. */
  confidenceLevel?: 'low' | 'medium' | 'high';
}

/**
 * Renders a RAG answer with its supporting source citations. Used for the
 * `normal` and `partial` knowledge confidence levels — the `no_results`
 * level renders {@link KnowledgeLimitedMessage} instead and never reaches
 * this component with fabricated content.
 */
export function CitedAnswer({ answer, citations, confidenceLevel }: CitedAnswerProps) {
  return (
    <div className="cited-answer">
      <p className="cited-answer__text">{answer}</p>
      {citations.length > 0 && (
        <ul className="cited-answer__sources" aria-label="Sources">
          {citations.map((citation) => (
            <li key={citation.id} className="cited-answer__source">
              {citation.url ? (
                <a href={citation.url} target="_blank" rel="noreferrer">
                  {citation.title}
                </a>
              ) : (
                <span>{citation.title}</span>
              )}
              {citation.source && (
                <span className="cited-answer__source-label"> — {citation.source}</span>
              )}
            </li>
          ))}
        </ul>
      )}
      {confidenceLevel && <ConfidenceIndicator level={confidenceLevel} />}
    </div>
  );
}
