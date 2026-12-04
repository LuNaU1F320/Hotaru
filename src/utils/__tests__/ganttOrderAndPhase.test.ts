import { describe, it, expect } from 'vitest';
import { Milestone } from '../../types/milestone';
import {
  GANTT_ORDER_STEP,
  computeGanttOrderBetween,
  planGanttMove,
  resolveBeforeIdForVisibleIndex,
  sortByGanttOrder
} from '../ganttOrder';
import { getFilteredMilestones } from '../milestoneFilters';
// @ts-expect-error Node ESM bridge core without .d.ts
import { sortByGanttOrder as serverSortByGanttOrder, planGanttMove as serverPlanGanttMove } from '../../../server/horizon-core.mjs';

const NOW = '2026-12-04T09:00:00.000Z';

const ms = (id: string, overrides: Partial<Milestone> = {}): Milestone => ({
  id,
  title: id,
  owner: 'PM',
  status: 'on_track',
  startDate: '2026-12-01',
  endDate: '2026-12-05',
  isDiamond: false,
  predecessors: [],
  subtasks: [{ id: `${id}-t`, title: 'task', done: false }],
  blockers: [],
  ...overrides
});

describe('ganttOrder utilities', () => {
  it('sorts ranked rows ascending before unranked rows in ID order and matches server core', () => {
    const input = [ms('M10'), ms('M2'), ms('M3', { ganttOrder: 2000 }), ms('M1', { ganttOrder: 1000 })];
    const clientIds = sortByGanttOrder(input).map(m => m.id);
    const serverIds = serverSortByGanttOrder(input).map((m: Milestone) => m.id);
    expect(clientIds).toEqual(['M1', 'M3', 'M2', 'M10']);
    expect(serverIds).toEqual(clientIds);
  });

  it('moves a row up/down, stamps updatedAt only on moved item, and matches server planGanttMove', () => {
    const list = [
      ms('M1', { updatedAt: 'old-1' }),
      ms('M2', { updatedAt: 'old-2' }),
      ms('M3', { updatedAt: 'old-3' })
    ];
    const moved = planGanttMove(list, 'M3', 'M1', NOW)!;
    const serverMoved = serverPlanGanttMove(list, 'M3', 'M1', NOW)!;
    expect(moved.map(m => m.id)).toEqual(['M3', 'M1', 'M2']);
    expect(serverMoved.map((m: Milestone) => m.id)).toEqual(['M3', 'M1', 'M2']);
    expect(moved.find(m => m.id === 'M3')?.updatedAt).toBe(NOW);
    expect(moved.find(m => m.id === 'M1')?.updatedAt).toBe('old-1');
    expect(moved.every(m => typeof m.ganttOrder === 'number')).toBe(true);
  });

  it('uses midpoint order when rows are already ranked and renumbers when gap is exhausted', () => {
    expect(computeGanttOrderBetween(1000, 2000)).toBe(1500);
    expect(computeGanttOrderBetween(1, 1 + 1e-9)).toBeNull();

    const ranked = [
      ms('M1', { ganttOrder: 1000 }),
      ms('M2', { ganttOrder: 2000 }),
      ms('M3', { ganttOrder: 3000 })
    ];
    const moved = planGanttMove(ranked, 'M3', 'M2', NOW)!;
    expect(moved.map(m => m.id)).toEqual(['M1', 'M3', 'M2']);
    expect(moved.find(m => m.id === 'M3')?.ganttOrder).toBe(1500);
    expect(moved.find(m => m.id === 'M1')).toBe(ranked[0]);
  });

  it('returns null on no-op move and resolves filtered visible indices accurately', () => {
    const list = [ms('M1'), ms('M2'), ms('M3'), ms('M4')];
    expect(planGanttMove(list, 'M1', 'M2', NOW)).toBeNull();
    expect(planGanttMove(list, 'M4', null, NOW)).toBeNull();

    // Filtered view showing only [M1, M3]
    const beforeIdDown = resolveBeforeIdForVisibleIndex(list, ['M1', 'M3'], 'M1', 1);
    expect(beforeIdDown).toBe('M4');
    const afterDown = planGanttMove(list, 'M1', beforeIdDown, NOW)!;
    expect(afterDown.map(m => m.id)).toEqual(['M2', 'M3', 'M1', 'M4']);

    const beforeIdUp = resolveBeforeIdForVisibleIndex(afterDown, ['M3', 'M1'], 'M1', 0);
    expect(beforeIdUp).toBe('M3');
    const afterUp = planGanttMove(afterDown, 'M1', beforeIdUp, NOW)!;
    expect(afterUp.map(m => m.id)).toEqual(['M2', 'M1', 'M3', 'M4']);
    expect(GANTT_ORDER_STEP).toBe(1000);
  });
});

describe('milestone phase filtering', () => {
  it('filters by prototype, alpha, beta, release, and unassigned', () => {
    const list: Milestone[] = [
      ms('M1', { phase: 'prototype', owner: 'Alice' }),
      ms('M2', { phase: 'alpha', owner: 'Bob' }),
      ms('M3', { phase: 'beta', owner: 'Alice' }),
      ms('M4', { phase: 'release', owner: 'Bob' }),
      ms('M5', { owner: 'Alice' })
    ];

    const base = { searchQuery: '', filterOwner: 'all', filterFeature: 'all', filterTask: 'all' };
    expect(getFilteredMilestones(list, { ...base, filterPhase: 'prototype' }).map(m => m.id)).toEqual(['M1']);
    expect(getFilteredMilestones(list, { ...base, filterPhase: 'alpha' }).map(m => m.id)).toEqual(['M2']);
    expect(getFilteredMilestones(list, { ...base, filterPhase: 'beta' }).map(m => m.id)).toEqual(['M3']);
    expect(getFilteredMilestones(list, { ...base, filterPhase: 'release' }).map(m => m.id)).toEqual(['M4']);
    expect(getFilteredMilestones(list, { ...base, filterPhase: 'unassigned' }).map(m => m.id)).toEqual(['M5']);
    expect(getFilteredMilestones(list, { ...base, filterOwner: 'Alice', filterPhase: 'beta' }).map(m => m.id)).toEqual(['M3']);
  });
});
