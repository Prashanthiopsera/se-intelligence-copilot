import type { KnowledgeQueryResponse } from '../../features/knowledge/types';

/**
 * Mock knowledge query responses used across confidence utility and
 * component tests, and reusable in future integration tests (WO-051).
 */

/** Zero citations, confidence 0.1 — should render the knowledge-limited (no_results) message. */
export const noResultsResponse: KnowledgeQueryResponse = {
  answer: '',
  citations: [],
  confidence: 0.1,
};

/** 2 citations, confidence 0.4 — should render CitedAnswer with a PartialConfidenceNote. */
export const partialConfidenceResponse: KnowledgeQueryResponse = {
  answer:
    'Our platform supports SSO via SAML and OIDC. Documentation coverage for this specific integration path is limited.',
  citations: [
    { id: 'cit-1', title: 'SSO Integration Guide', source: 'Product Docs' },
    { id: 'cit-2', title: 'Identity Provider Setup', source: 'Battle Card: Enterprise Security' },
  ],
  confidence: 0.4,
};

/** 5 citations, confidence 0.85 — should render CitedAnswer normally with no warning UI. */
export const normalResponse: KnowledgeQueryResponse = {
  answer:
    'Our platform differentiates on five dimensions: unified data model, hybrid deployment, native integrations, compliance certifications, and total cost of ownership.',
  citations: [
    { id: 'cit-1', title: 'Competitive Differentiators Overview', source: 'Battle Card: Overview' },
    { id: 'cit-2', title: 'Platform Architecture Overview', source: 'Product Docs' },
    { id: 'cit-3', title: 'Security & Compliance Whitepaper', source: 'Product Docs' },
    { id: 'cit-4', title: 'Customer Success Story: Acme Corp', source: 'Case Studies' },
    { id: 'cit-5', title: 'Integration Ecosystem', source: 'Product Docs' },
  ],
  confidence: 0.85,
};

/** SSE stream errored before any confidence/citation events arrived. */
export const erroredBeforeCompleteResponse: KnowledgeQueryResponse = {
  answer: '',
  citations: [],
  confidence: null,
  erroredBeforeComplete: true,
};
