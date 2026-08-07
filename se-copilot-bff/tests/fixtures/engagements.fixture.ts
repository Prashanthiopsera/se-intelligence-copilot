import { EngagementRecord } from '../../src/repositories/engagement.repository';

/**
 * Deterministic sample engagement records used across unit and
 * integration tests, committed per AC12 (mock data / fixtures).
 */

export const OWNER_USER_ID = '11111111-1111-4111-8111-111111111111';
export const OTHER_USER_ID = '22222222-2222-4222-8222-222222222222';

export const ENGAGEMENT_WITH_RICH_CONTEXT: EngagementRecord = {
  engagementId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  ownerUserId: OWNER_USER_ID,
  prospectBrief: {
    company: 'Acme Robotics',
    industry: 'Industrial Automation',
    persona: 'VP of Engineering',
    painPoints: ['manual QA bottlenecks', 'slow release cycles'],
    priorInteractions: ['discovery call on 2026-07-20', 'demo on 2026-07-28'],
  },
  meetingNotes:
    'Discussed rollout timeline for Q4, prospect asked for a security review doc and a pricing breakdown for 500 seats.',
};

export const ENGAGEMENT_WITH_SPARSE_CONTEXT: EngagementRecord = {
  engagementId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
  ownerUserId: OWNER_USER_ID,
  prospectBrief: null,
  meetingNotes: null,
};

export const ENGAGEMENT_OWNED_BY_OTHER_USER: EngagementRecord = {
  engagementId: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
  ownerUserId: OTHER_USER_ID,
  prospectBrief: { company: 'Globex' },
  meetingNotes: null,
};

export const NON_EXISTENT_ENGAGEMENT_ID = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';

export function buildInMemoryEngagementRepository() {
  const records = new Map<string, EngagementRecord>([
    [ENGAGEMENT_WITH_RICH_CONTEXT.engagementId, ENGAGEMENT_WITH_RICH_CONTEXT],
    [ENGAGEMENT_WITH_SPARSE_CONTEXT.engagementId, ENGAGEMENT_WITH_SPARSE_CONTEXT],
    [ENGAGEMENT_OWNED_BY_OTHER_USER.engagementId, ENGAGEMENT_OWNED_BY_OTHER_USER],
  ]);

  return {
    async findById(engagementId: string) {
      return records.get(engagementId) ?? null;
    },
  };
}
