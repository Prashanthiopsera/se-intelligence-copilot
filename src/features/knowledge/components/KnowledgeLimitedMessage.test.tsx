import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { axe } from 'vitest-axe';
import {
  KNOWLEDGE_LIMITED_MESSAGE,
  KNOWLEDGE_LIMITED_SUGGESTIONS,
  KnowledgeLimitedMessage,
} from './KnowledgeLimitedMessage';

describe('KnowledgeLimitedMessage', () => {
  it('renders a role="alert" banner with the low-confidence explanation', () => {
    render(<KnowledgeLimitedMessage />);
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent(KNOWLEDGE_LIMITED_MESSAGE);
  });

  it('renders all three actionable suggestions', () => {
    render(<KnowledgeLimitedMessage />);
    expect(KNOWLEDGE_LIMITED_SUGGESTIONS).toHaveLength(3);
    for (const suggestion of KNOWLEDGE_LIMITED_SUGGESTIONS) {
      expect(screen.getByText(suggestion)).toBeInTheDocument();
    }
  });

  it('does not reference specific internal document/system names in its suggestions', () => {
    const combined = KNOWLEDGE_LIMITED_SUGGESTIONS.join(' ').toLowerCase();
    expect(combined).not.toMatch(/salesforce|hubspot|confluence|sharepoint|qdrant/);
  });

  it('renders a low confidence indicator', () => {
    render(<KnowledgeLimitedMessage />);
    expect(screen.getByText(/low confidence/i)).toBeInTheDocument();
  });

  it('is visually distinct via the warning card variant', () => {
    const { container } = render(<KnowledgeLimitedMessage />);
    expect(container.querySelector('.card--warning')).not.toBeNull();
  });

  it('has no detectable accessibility violations', async () => {
    const { container } = render(<KnowledgeLimitedMessage />);
    const results = await axe(container);
    expect(results).toHaveNoViolations();
  });
});
