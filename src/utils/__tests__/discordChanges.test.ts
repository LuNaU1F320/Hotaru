import { describe, expect, it } from 'vitest';
import type { Milestone } from '../../types/milestone';
import { describeMilestoneChanges } from '../discordChanges';

const base = {
  id: 'M1',
  title: 'Login',
  owner: 'a',
  status: 'on_track',
  startDate: '2026-03-01',
  endDate: '2026-03-05'
} as Milestone;

describe('describeMilestoneChanges', () => {
  it('lists only fields that actually change', () => {
    expect(describeMilestoneChanges(base, { endDate: '2026-03-07', owner: 'a', status: 'at_risk' })).toEqual([
      '종료일: 2026-03-05 → 2026-03-07',
      '상태: 정상 → 주의'
    ]);
  });

  it('ignores fields that are not notification-worthy', () => {
    expect(describeMilestoneChanges(base, { discordNotify: { update: true }, updatedAt: 'x', briefing: 'y' } as Partial<Milestone>)).toEqual([]);
  });

  it('shows 없음 for a newly set optional field', () => {
    expect(describeMilestoneChanges(base, { phase: 'alpha' })).toEqual(['개발 단계: 없음 → 알파']);
  });
});
