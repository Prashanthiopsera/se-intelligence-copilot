import { parseCreateFollowUpDraftRequest } from '../../src/dto/followup.dto';
import { ZodError } from 'zod';

describe('CreateFollowUpDraftRequestSchema', () => {
  const validEngagementId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

  it('accepts a valid payload with meeting_notes', () => {
    const parsed = parseCreateFollowUpDraftRequest({
      engagement_id: validEngagementId,
      draft_type: 'follow_up',
      meeting_notes: 'Discussed pricing.',
    });
    expect(parsed.engagement_id).toBe(validEngagementId);
    expect(parsed.draft_type).toBe('follow_up');
    expect(parsed.meeting_notes).toBe('Discussed pricing.');
  });

  it('accepts a valid payload without meeting_notes', () => {
    const parsed = parseCreateFollowUpDraftRequest({
      engagement_id: validEngagementId,
      draft_type: 'meeting_prep',
    });
    expect(parsed.meeting_notes).toBeUndefined();
  });

  it('rejects a missing engagement_id', () => {
    expect(() => parseCreateFollowUpDraftRequest({ draft_type: 'follow_up' })).toThrow(ZodError);
  });

  it('rejects an invalid engagement_id format', () => {
    expect(() =>
      parseCreateFollowUpDraftRequest({ engagement_id: 'not-a-uuid', draft_type: 'follow_up' }),
    ).toThrow(ZodError);
  });

  it('rejects a missing draft_type', () => {
    expect(() => parseCreateFollowUpDraftRequest({ engagement_id: validEngagementId })).toThrow(
      ZodError,
    );
  });

  it('rejects an invalid draft_type value', () => {
    expect(() =>
      parseCreateFollowUpDraftRequest({ engagement_id: validEngagementId, draft_type: 'summary' }),
    ).toThrow(ZodError);
  });

  it('rejects oversized meeting_notes', () => {
    const huge = 'a'.repeat(250_001);
    expect(() =>
      parseCreateFollowUpDraftRequest({
        engagement_id: validEngagementId,
        draft_type: 'follow_up',
        meeting_notes: huge,
      }),
    ).toThrow(ZodError);
  });
});
