import { type FormEvent, useState } from 'react';
import { useKnowledgeQuery } from '../hooks/useKnowledgeQuery';
import { ChatMessage } from './ChatMessage';
import './KnowledgeChatPage.css';

/**
 * Knowledge Assistant chat page. Wires {@link useKnowledgeQuery} to
 * {@link ChatMessage} so every assistant response renders with its correct
 * knowledge-limited / partial-confidence / normal presentation.
 */
export function KnowledgeChatPage() {
  const { messages, isStreaming, error, askQuestion } = useKnowledgeQuery();
  const [draft, setDraft] = useState('');

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!draft.trim() || isStreaming) return;
    void askQuestion(draft);
    setDraft('');
  };

  return (
    <section className="knowledge-chat-page" aria-label="Knowledge Assistant">
      <div className="knowledge-chat-page__messages">
        {messages.map((message) => (
          <ChatMessage key={message.id} message={message} />
        ))}
      </div>
      {error && <p className="knowledge-chat-page__error">{error}</p>}
      <form className="knowledge-chat-page__input" onSubmit={handleSubmit}>
        <label htmlFor="knowledge-chat-input" className="knowledge-chat-page__label">
          Ask a product or enablement question
        </label>
        <textarea
          id="knowledge-chat-input"
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          placeholder="e.g. What are our top competitive differentiators?"
        />
        <button type="submit" disabled={isStreaming || !draft.trim()}>
          {isStreaming ? 'Asking…' : 'Ask'}
        </button>
      </form>
    </section>
  );
}
