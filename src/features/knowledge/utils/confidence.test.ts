import { describe, expect, it } from 'vitest';
import {
  KNOWLEDGE_EXPECTED_CITATION_COUNT,
  KNOWLEDGE_NO_RESULTS_THRESHOLD,
  KNOWLEDGE_PARTIAL_THRESHOLD,
  getKnowledgeConfidenceLevel,
  isKnowledgeLimited,
} from './confidence';

describe('confidence thresholds', () => {
  it('exposes the documented threshold constants', () => {
    expect(KNOWLEDGE_NO_RESULTS_THRESHOLD).toBe(0.3);
    expect(KNOWLEDGE_PARTIAL_THRESHOLD).toBe(0.5);
    expect(KNOWLEDGE_EXPECTED_CITATION_COUNT).toBeGreaterThan(0);
  });
});

describe('isKnowledgeLimited', () => {
  const confidenceBoundaries = [0, 0.29, 0.3, 0.31, 0.49, 0.5, 0.51, 1.0];

  it.each(confidenceBoundaries)(
    'returns no_results for zero citations at confidence %s',
    (confidence) => {
      expect(isKnowledgeLimited(0, confidence)).toBe('no_results');
      expect(isKnowledgeLimited([], confidence)).toBe('no_results');
    }
  );

  it.each(confidenceBoundaries)(
    'returns partial for a single citation at confidence %s (fewer than expected)',
    (confidence) => {
      expect(isKnowledgeLimited(1, confidence)).toBe('partial');
      expect(isKnowledgeLimited([{ id: 'a', title: 'Doc A' }], confidence)).toBe('partial');
    }
  );

  it.each([
    [0, 'partial'],
    [0.29, 'partial'],
    [0.3, 'partial'],
    [0.31, 'partial'],
    [0.49, 'partial'],
    [0.5, 'normal'],
    [0.51, 'normal'],
    [1.0, 'normal'],
  ] as const)('with %s confidence and expected+ citations returns %s', (confidence, expected) => {
    expect(isKnowledgeLimited(KNOWLEDGE_EXPECTED_CITATION_COUNT, confidence)).toBe(expected);
    expect(isKnowledgeLimited(KNOWLEDGE_EXPECTED_CITATION_COUNT + 2, confidence)).toBe(expected);
  });

  it('treats missing or invalid confidence as zero confidence', () => {
    expect(isKnowledgeLimited(5, null)).toBe('partial');
    expect(isKnowledgeLimited(5, undefined)).toBe('partial');
    expect(isKnowledgeLimited(5, Number.NaN)).toBe('partial');
  });

  it('treats a high-confidence, zero-citation answer as no_results (no source to verify)', () => {
    expect(isKnowledgeLimited(0, 0.95)).toBe('no_results');
  });

  it('treats many citations with very low confidence as partial, not no_results', () => {
    expect(isKnowledgeLimited(5, 0.05)).toBe('partial');
  });

  it('is consistent at the exact 0.3 and 0.5 boundary values', () => {
    expect(isKnowledgeLimited(0, KNOWLEDGE_NO_RESULTS_THRESHOLD)).toBe('no_results');
    expect(isKnowledgeLimited(KNOWLEDGE_EXPECTED_CITATION_COUNT, KNOWLEDGE_PARTIAL_THRESHOLD)).toBe(
      'normal'
    );
  });
});

describe('getKnowledgeConfidenceLevel', () => {
  it('returns no_results when the response is missing', () => {
    expect(getKnowledgeConfidenceLevel(null)).toBe('no_results');
    expect(getKnowledgeConfidenceLevel(undefined)).toBe('no_results');
  });

  it('returns no_results when the stream errored before confidence/citations arrived', () => {
    expect(
      getKnowledgeConfidenceLevel({ citations: [], confidence: null, erroredBeforeComplete: true })
    ).toBe('no_results');
    expect(
      getKnowledgeConfidenceLevel({
        erroredBeforeComplete: true,
        confidence: 0.9,
        citations: [{ id: '1', title: 'A' }, { id: '2', title: 'B' }, { id: '3', title: 'C' }],
      })
    ).toBe('no_results');
  });

  it('returns no_results when confidence was never reported', () => {
    expect(
      getKnowledgeConfidenceLevel({
        citations: [{ id: '1', title: 'A' }, { id: '2', title: 'B' }, { id: '3', title: 'C' }],
        confidence: null,
      })
    ).toBe('no_results');
    expect(getKnowledgeConfidenceLevel({ citations: [] })).toBe('no_results');
  });

  it('delegates to isKnowledgeLimited for a complete response', () => {
    expect(getKnowledgeConfidenceLevel({ citations: [], confidence: 0.1 })).toBe('no_results');
    expect(
      getKnowledgeConfidenceLevel({
        citations: [{ id: '1', title: 'A' }, { id: '2', title: 'B' }],
        confidence: 0.4,
      })
    ).toBe('partial');
    expect(
      getKnowledgeConfidenceLevel({
        citations: [
          { id: '1', title: 'A' },
          { id: '2', title: 'B' },
          { id: '3', title: 'C' },
          { id: '4', title: 'D' },
          { id: '5', title: 'E' },
        ],
        confidence: 0.85,
      })
    ).toBe('normal');
  });
});
