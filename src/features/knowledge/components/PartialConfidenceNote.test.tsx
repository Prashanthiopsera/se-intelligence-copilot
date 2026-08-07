import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { axe } from 'vitest-axe';
import { PARTIAL_CONFIDENCE_MESSAGE, PartialConfidenceNote } from './PartialConfidenceNote';

describe('PartialConfidenceNote', () => {
  it('renders the limited-supporting-documentation note text', () => {
    render(<PartialConfidenceNote />);
    expect(screen.getByText(PARTIAL_CONFIDENCE_MESSAGE)).toBeInTheDocument();
  });

  it('applies warning/yellow styling', () => {
    render(<PartialConfidenceNote />);
    const note = screen.getByText(PARTIAL_CONFIDENCE_MESSAGE).closest('.alert');
    expect(note).not.toBeNull();
    expect(note).toHaveClass('alert--warning');
  });

  it('is announced to assistive technology', () => {
    render(<PartialConfidenceNote />);
    expect(screen.getByRole('status')).toHaveTextContent(PARTIAL_CONFIDENCE_MESSAGE);
  });

  it('has no detectable accessibility violations', async () => {
    const { container } = render(<PartialConfidenceNote />);
    const results = await axe(container);
    expect(results).toHaveNoViolations();
  });
});
