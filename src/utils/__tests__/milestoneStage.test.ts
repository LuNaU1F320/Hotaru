import { describe, it, expect } from 'vitest';
import { Milestone } from '../../types/milestone';
import {
  RANK_STEP,
  computeRankBetween,
  getMilestoneStage,
  groupByStage,
  planBoardMove,
  sortByBoardRank
} from '../milestoneStage';
// @ts-expect-error Node ESM bridge core without .d.ts
import { deriveStage } from '../../../server/horizon-core.mjs';

const TODAY = '2026-11-10';
const NOW = '2026-11-10T09:00:00.000Z';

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

const columnIds = (list: Milestone[], stage: Milestone['stage']) =>
  groupByStage(list, TODAY)[stage!].map(m => m.id);

describe('getMilestoneStage', () => {
  it('uses an explicit stage first', () => {
    expect(getMilestoneStage(ms('M1', { stage: 'review' }), TODAY)).toBe('review');
  });

  it('derives done when every subtask is done', () => {
    const m = ms('M1', { subtasks: [{ id: 'a', title: 'a', done: true }] });
    expect(getMilestoneStage(m, TODAY)).toBe('done');
  });

  it('derives in_progress once started and todo before that', () => {
    expect(getMilestoneStage(ms('M1', { startDate: TODAY }), TODAY)).toBe('in_progress');
    expect(getMilestoneStage(ms('M1', { startDate: '2026-11-11' }), TODAY)).toBe('todo');
  });

  it('does not treat a milestone without subtasks as done', () => {
    expect(getMilestoneStage(ms('M1', { subtasks: [] }), TODAY)).toBe('todo');
  });

  it('ignores an unknown stage value from old or foreign data', () => {
    expect(getMilestoneStage(ms('M1', { stage: 'blocked' as never }), TODAY)).toBe('todo');
  });

  it('matches the server-side deriveStage rule', () => {
    const cases = [
      ms('A', { stage: 'review' }),
      ms('B', { subtasks: [{ id: 'x', title: 'x', done: true }] }),
      ms('C', { startDate: '2026-11-01' }),
      ms('D'),
      ms('E', { subtasks: [] })
    ];
    for (const m of cases) {
      expect(deriveStage(m, TODAY)).toBe(getMilestoneStage(m, TODAY));
    }
  });
});

describe('sortByBoardRank / computeRankBetween', () => {
  it('puts ranked cards first, then unranked by ID number', () => {
    const sorted = sortByBoardRank([ms('M10'), ms('M2'), ms('M3', { boardRank: 5 }), ms('M1', { boardRank: 1 })]);
    expect(sorted.map(m => m.id)).toEqual(['M1', 'M3', 'M2', 'M10']);
  });

  it('computes ranks at the edges and in the middle', () => {
    expect(computeRankBetween()).toBe(RANK_STEP);
    expect(computeRankBetween(undefined, 1000)).toBe(0);
    expect(computeRankBetween(1000)).toBe(2000);
    expect(computeRankBetween(1000, 2000)).toBe(1500);
  });

  it('asks for renumbering when the gap is exhausted', () => {
    expect(computeRankBetween(1, 1 + 1e-9)).toBeNull();
  });
});

describe('planBoardMove', () => {
  it('moves a card into another column and stamps only the moved card', () => {
    const list = [ms('M1'), ms('M2'), ms('M3', { startDate: '2026-11-01', updatedAt: 'old' })];
    const next = planBoardMove(list, 'M1', 'in_progress', null, TODAY, NOW)!;
    expect(next).not.toBeNull();
    expect(columnIds(next, 'in_progress')).toEqual(['M3', 'M1']);
    expect(columnIds(next, 'todo')).toEqual(['M2']);
    const moved = next.find(m => m.id === 'M1')!;
    expect(moved.stage).toBe('in_progress');
    expect(moved.updatedAt).toBe(NOW);
    expect(next.find(m => m.id === 'M3')!.updatedAt).toBe('old');
  });

  it('reorders inside a column by renumbering unranked cards once', () => {
    const list = [ms('M1'), ms('M2'), ms('M3')];
    const next = planBoardMove(list, 'M3', 'todo', 'M1', TODAY, NOW)!;
    expect(columnIds(next, 'todo')).toEqual(['M3', 'M1', 'M2']);
    expect(next.every(m => typeof m.boardRank === 'number')).toBe(true);
  });

  it('uses a midpoint rank when the column is already ranked', () => {
    const list = [ms('M1', { boardRank: 1000 }), ms('M2', { boardRank: 2000 }), ms('M3', { boardRank: 3000 })];
    const next = planBoardMove(list, 'M3', 'todo', 'M2', TODAY, NOW)!;
    expect(next.find(m => m.id === 'M3')!.boardRank).toBe(1500);
    expect(next.find(m => m.id === 'M1')).toBe(list[0]);
    expect(columnIds(next, 'todo')).toEqual(['M1', 'M3', 'M2']);
  });

  it('returns null when the card would land where it already is', () => {
    const list = [ms('M1'), ms('M2')];
    expect(planBoardMove(list, 'M1', 'todo', 'M2', TODAY, NOW)).toBeNull();
    expect(planBoardMove(list, 'M2', 'todo', null, TODAY, NOW)).toBeNull();
    expect(planBoardMove(list, 'M1', 'todo', 'M1', TODAY, NOW)).toBeNull();
    expect(planBoardMove(list, 'missing', 'done', null, TODAY, NOW)).toBeNull();
  });

  it('pins a derived stage explicitly when dropped in the same column at a new spot', () => {
    const list = [ms('M1'), ms('M2')];
    const next = planBoardMove(list, 'M2', 'todo', 'M1', TODAY, NOW)!;
    expect(next.find(m => m.id === 'M2')!.stage).toBe('todo');
    expect(columnIds(next, 'todo')).toEqual(['M2', 'M1']);
  });

  it('does not change dates', () => {
    const list = [ms('M1'), ms('M2')];
    const next = planBoardMove(list, 'M1', 'done', null, TODAY, NOW)!;
    const moved = next.find(m => m.id === 'M1')!;
    expect(moved.startDate).toBe('2026-12-01');
    expect(moved.endDate).toBe('2026-12-05');
  });
});
