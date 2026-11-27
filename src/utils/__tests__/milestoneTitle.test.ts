import { describe, it, expect } from 'vitest';
import { splitMilestoneTitle } from '../milestoneTitle';

describe('splitMilestoneTitle', () => {
  it('separates a bracket prefix from the label', () => {
    expect(splitMilestoneTitle('[GB1] 물류 창고 UI')).toEqual({ tag: 'GB1', label: '물류 창고 UI' });
  });

  it('keeps titles without a prefix or with an empty label unchanged', () => {
    expect(splitMilestoneTitle('기획 확정')).toEqual({ tag: null, label: '기획 확정' });
    expect(splitMilestoneTitle('[GB1]')).toEqual({ tag: null, label: '[GB1]' });
  });
});
