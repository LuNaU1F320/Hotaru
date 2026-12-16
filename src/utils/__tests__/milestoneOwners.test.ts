import { describe, expect, it } from 'vitest';
import type { Milestone } from '../../types/milestone';
import {
  applyOwnersFields,
  buildOwnersFields,
  formatMilestoneOwners,
  getMilestoneOwners,
  normalizeOwnerList,
  renameOwnerInMilestone,
  resolveOwnersPatch
} from '../milestoneOwners';
import { getFilteredMilestones, getUniqueOwners } from '../milestoneFilters';
import { describeMilestoneChanges } from '../discordChanges';

const base = (overrides: Partial<Milestone> = {}): Milestone => ({
  id: 'M1',
  title: '협업 태스크',
  owner: 'Alice',
  status: 'on_track',
  startDate: '2026-12-01',
  endDate: '2026-12-05',
  isDiamond: false,
  predecessors: [],
  subtasks: [],
  blockers: [],
  ...overrides
});

describe('milestoneOwners helpers', () => {
  it('normalizes duplicates, whitespace, and unassigned placeholders', () => {
    expect(normalizeOwnerList([' Alice ', 'Bob', 'Alice', '', '미지정'])).toEqual(['Alice', 'Bob']);
    expect(normalizeOwnerList(['미지정', '  '])).toEqual(['미지정']);
    expect(buildOwnersFields(['Alice', 'Bob'])).toEqual({ owner: 'Alice', owners: ['Alice', 'Bob'] });
    expect(buildOwnersFields([])).toEqual({ owner: '미지정', owners: undefined });
  });

  it('keeps owner and owners synchronized across patches and member renames', () => {
    const legacy = base({ owner: 'Alice' });
    expect(getMilestoneOwners(legacy)).toEqual(['Alice']);
    expect(formatMilestoneOwners(legacy)).toBe('Alice');

    const addedSecond = applyOwnersFields(
      legacy,
      resolveOwnersPatch(legacy, { owners: ['Alice', 'Bob'] })!
    );
    expect(addedSecond.owner).toBe('Alice');
    expect(addedSecond.owners).toEqual(['Alice', 'Bob']);
    expect(formatMilestoneOwners(addedSecond)).toBe('Alice, Bob');

    const renamed = renameOwnerInMilestone(addedSecond, 'Bob', 'Charlie');
    expect(renamed.owner).toBe('Alice');
    expect(renamed.owners).toEqual(['Alice', 'Charlie']);

    // Merging into an already-assigned name deduplicates cleanly
    const deduped = renameOwnerInMilestone(renamed, 'Charlie', 'Alice');
    expect(deduped.owner).toBe('Alice');
    expect(deduped.owners).toEqual(['Alice']);

    const cleared = applyOwnersFields(
      addedSecond,
      resolveOwnersPatch(addedSecond, { owners: [] })!
    );
    expect(cleared.owner).toBe('미지정');
    expect('owners' in cleared).toBe(false);
  });

  it('collects unique owners and filters/searches across multi-owner tasks', () => {
    const list: Milestone[] = [
      base({ id: 'M1', owner: 'Alice', owners: ['Alice', 'Bob'] }),
      base({ id: 'M2', owner: 'Charlie' })
    ];
    expect(getUniqueOwners(list)).toEqual(['Alice', 'Bob', 'Charlie']);
    expect(
      getFilteredMilestones(list, {
        searchQuery: '',
        filterOwner: 'Bob',
        filterFeature: 'all',
        filterTask: 'all'
      }).map(m => m.id)
    ).toEqual(['M1']);
    expect(
      getFilteredMilestones(list, {
        searchQuery: 'bob',
        filterOwner: 'all',
        filterFeature: 'all',
        filterTask: 'all'
      }).map(m => m.id)
    ).toEqual(['M1']);
  });

  it('reports owner additions and removals in describeMilestoneChanges even when primary owner is unchanged', () => {
    const single = base({ owner: 'Alice' });
    expect(
      describeMilestoneChanges(single, { owner: 'Alice', owners: ['Alice', 'Bob'] })
    ).toEqual(['담당자: Alice → Alice, Bob']);

    const multi = base({ owner: 'Alice', owners: ['Alice', 'Bob'] });
    expect(
      describeMilestoneChanges(multi, { owner: 'Alice', owners: undefined })
    ).toEqual(['담당자: Alice, Bob → Alice']);
  });
});
