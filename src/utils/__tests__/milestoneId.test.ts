import { describe, expect, it } from 'vitest';
import { phaseIdPrefix, suggestNextMilestoneId, validateMilestoneId } from '../milestoneId';

describe('milestoneId helpers', () => {
  it('maps each phase to its expected prefix', () => {
    expect(phaseIdPrefix('prototype')).toBe('P');
    expect(phaseIdPrefix('alpha')).toBe('A');
    expect(phaseIdPrefix('beta')).toBe('B');
    expect(phaseIdPrefix('release')).toBe('R');
    expect(phaseIdPrefix('')).toBe('M');
    expect(phaseIdPrefix(undefined)).toBe('M');
  });

  it('suggests the next sequential ID per phase prefix independently', () => {
    const existing = [{ id: 'M1' }, { id: 'M2' }, { id: 'P1' }, { id: 'P3' }, { id: 'A1' }];
    expect(suggestNextMilestoneId(existing, 'prototype')).toBe('P4');
    expect(suggestNextMilestoneId(existing, 'alpha')).toBe('A2');
    expect(suggestNextMilestoneId(existing, 'beta')).toBe('B1');
    expect(suggestNextMilestoneId(existing, 'release')).toBe('R1');
    expect(suggestNextMilestoneId(existing, '')).toBe('M3');
  });

  it('validates custom and renamed milestone IDs', () => {
    const existing = ['P1', 'A1'];
    expect(validateMilestoneId('UI-01', existing)).toBeNull();
    expect(validateMilestoneId('P1', existing, 'P1')).toBeNull();
    expect(validateMilestoneId('P1', existing, 'A1')).toContain('이미 사용 중');
    expect(validateMilestoneId('', existing)).toContain('ID를 입력');
    expect(validateMilestoneId('bad id', existing)).toContain('공백');
    expect(validateMilestoneId('bad|id', existing)).toContain('|');
  });
});
