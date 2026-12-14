import { describe, expect, it } from 'vitest';
import type { UserProfile } from '../../types/milestone';
import { getEffectiveProfile, withProjectProfileOverride } from '../projectProfile';

const base: UserProfile = { id: 'u1', nickname: '홍길동', role: 'PM', color: '#4f46e5', createdAt: '2026-01-01' };

describe('projectProfile', () => {
  it('falls back to the global profile without an override', () => {
    expect(getEffectiveProfile(base, 'p1')).toBe(base);
  });

  it('applies only the overridden fields', () => {
    const next = withProjectProfileOverride(base, 'p1', { nickname: 'Sarah', color: '#ff0000' });
    const effective = getEffectiveProfile(next, 'p1');
    expect(effective).toMatchObject({ nickname: 'Sarah', role: 'PM', color: '#ff0000' });
    expect(getEffectiveProfile(next, 'p2').nickname).toBe('홍길동');
  });

  it('removes the override when every field is empty', () => {
    const next = withProjectProfileOverride(base, 'p1', { nickname: 'Sarah' });
    const cleared = withProjectProfileOverride(next, 'p1', { nickname: ' ' });
    expect(cleared.projectProfiles).toEqual({});
  });
});
