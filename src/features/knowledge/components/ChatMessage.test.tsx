import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { axe } from 'vitest-axe';
import { ChatMessage } from './ChatMessage';
import { getKnowledgeConfidenceLevel } from '../utils/confidence';
import type { ChatMessageData } from '../types';
import {
  noResultsResponse,
  normalResponse,
  partialConfidenceResponse,
} from '../../../test/fixtures/knowledge-limited';
import { KNOWLEDGE_LIMITED_MESSAGE } from './KnowledgeLimitedMessage';
import { PARTIAL_CONFIDENCE_MESSAGE } from './PartialConfidenceNote';

function assistantMessage(
  response: typeof noResultsResponse,
  overrides: Partial<ChatMessageData> = {}
): ChatMessageData {
  return {
    id: 'assistant-1',
    role: 'assistant',
    content: response.answer,
    citations: response.citations,
    confidence: response.confidence,
    knowledgeLevel: getKnowledgeConfidenceLevel(response),
    ...overrides,
  };
}

describe('ChatMessage', () => {
  it('renders KnowledgeLimitedMessage for the no_results knowledge level', () => {
    render(<ChatMessage message={assistantMessage(noResultsResponse)} />);
    expect(screen.getByRole('alert')).toHaveTextContent(KNOWLEDGE_LIMITED_MESSAGE);
  });

  it('renders CitedAnswer with a PartialConfidenceNote for the partial knowledge level', () => {
    render(<ChatMessage message={assistantMessage(partialConfidenceResponse)} />);
    expect(screen.getByText(partialConfidenceResponse.answer)).toBeInTheDocument();
    expect(screen.getByText(PARTIAL_CONFIDENCE_MESSAGE)).toBeInTheDocument();
  });

  it('renders CitedAnswer normally (no alert, no partial note) for the normal knowledge level', () => {
    render(<ChatMessage message={assistantMessage(normalResponse)} />);
    expect(screen.getByText(normalResponse.answer)).toBeInTheDocument();
    expect(screen.queryByText(PARTIAL_CONFIDENCE_MESSAGE)).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('defaults to the knowledge-limited state when knowledgeLevel is missing and the stream errored', () => {
    render(
      <ChatMessage
        message={{
          id: 'assistant-2',
          role: 'assistant',
          content: '',
          citations: [],
          confidence: null,
          erroredBeforeComplete: true,
        }}
      />
    );
    expect(screen.getByRole('alert')).toHaveTextContent(KNOWLEDGE_LIMITED_MESSAGE);
  });

  it('renders each knowledge-limited response independently without accumulating alerts', () => {
    render(
      <>
        <ChatMessage message={assistantMessage(noResultsResponse, { id: 'a' })} />
        <ChatMessage message={assistantMessage(noResultsResponse, { id: 'b' })} />
      </>
    );
    expect(screen.getAllByRole('alert')).toHaveLength(2);
  });

  it('renders user messages as plain text without any confidence UI', () => {
    render(<ChatMessage message={{ id: 'u1', role: 'user', content: 'What are our differentiators?' }} />);
    expect(screen.getByText('What are our differentiators?')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('has no detectable accessibility violations in the knowledge-limited state', async () => {
    const { container } = render(<ChatMessage message={assistantMessage(noResultsResponse)} />);
    const results = await axe(container);
    expect(results).toHaveNoViolations();
  });
});
