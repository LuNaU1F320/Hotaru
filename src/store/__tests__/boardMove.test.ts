import { describe, it, expect, vi, beforeEach } from 'vitest';
import { Milestone } from '../../types/milestone';

vi.mock('../../crdt/provider', () => ({
  getCurrentSyncUrl: () => 'ws://127.0.0.1:1',
  getSyncHttpBaseUrl: () => 'http://127.0.0.1:1',
  getStoredSyncToken: () => '',
  reconnectSyncServer: () => {},
  attachRoomPersistence: async () => {},
  clearRoomCache: async () => {},
  onAwarenessChange: () => {},
  onRoomDeleted: () => {},
  onSyncStatusChange: () => {}
}));
vi.mock('../../crdt/awareness', () => ({
  initAwareness: () => {},
  setCurrentUserProfile: () => {},
  getCurrentUserProfile: () => null,
  setActiveEditingMilestone: () => {},
  getActiveEditors: () => []
}));

const { useMilestoneStore } = await import('../useMilestoneStore');
const { yMilestonesMap, readYMilestones } = await import('../../crdt/ydoc');
const storedMilestone = (id: string) => readYMilestones().find(m => m.id === id);

const ms = (id: string, overrides: Partial<Milestone> = {}): Milestone => ({
  id,
  title: id,
  owner: 'PM',
  status: 'on_track',
  startDate: '2999-01-01',
  endDate: '2999-01-05',
  isDiamond: false,
  predecessors: [],
  subtasks: [{ id: `${id}-t`, title: 'task', done: false }],
  blockers: [],
  ...overrides
});

function reset(milestones: Milestone[], simulationMode = false) {
  yMilestonesMap.clear();
  useMilestoneStore.setState({
    milestones,
    currentProject: null,
    simulationMode,
    undoStack: [],
    redoStack: []
  });
}

describe('moveMilestoneOnBoard', () => {
  beforeEach(() => reset([ms('M1'), ms('M2'), ms('M3')]));

  it('moves a card, writes it to Yjs and undoes in one step', () => {
    useMilestoneStore.getState().moveMilestoneOnBoard('M2', 'review', null);

    const state = useMilestoneStore.getState();
    expect(state.milestones.find(m => m.id === 'M2')?.stage).toBe('review');
    expect(storedMilestone('M2')?.stage).toBe('review');
    expect(state.undoStack).toHaveLength(1);

    state.undo();
    expect(useMilestoneStore.getState().milestones.find(m => m.id === 'M2')?.stage).toBeUndefined();
    expect(storedMilestone('M2')?.stage).toBeUndefined();
  });

  it('reorders within a column as a single undo entry even when neighbours are renumbered', () => {
    useMilestoneStore.getState().moveMilestoneOnBoard('M3', 'todo', 'M1');
    const state = useMilestoneStore.getState();
    expect(state.undoStack).toHaveLength(1);
    expect(state.milestones.every(m => typeof m.boardRank === 'number')).toBe(true);
  });

  it('does nothing when dropped in place', () => {
    useMilestoneStore.getState().moveMilestoneOnBoard('M1', 'todo', 'M2');
    expect(useMilestoneStore.getState().undoStack).toHaveLength(0);
  });

  it('keeps simulation-mode moves out of Yjs and the undo stack', () => {
    reset([ms('M1'), ms('M2')], true);
    useMilestoneStore.getState().moveMilestoneOnBoard('M1', 'done', null);
    const state = useMilestoneStore.getState();
    expect(state.milestones.find(m => m.id === 'M1')?.stage).toBe('done');
    expect(yMilestonesMap.size).toBe(0);
    expect(state.undoStack).toHaveLength(0);
  });
});

describe('deleteBlocker', () => {
  it('removes a resolved blocker from the milestone and Yjs without changing its status', () => {
    const blocker = { id: 'b1', tag: '블로커 발생' as const, category: '외부', mention: 'PM', author: 'PM', message: '대기', createdAt: '오늘', resolved: true };
    const active = { ...blocker, id: 'b2', resolved: false };
    reset([ms('M1', { status: 'at_risk', blockers: [blocker, active] })]);

    useMilestoneStore.getState().deleteBlocker('M1', 'b1');

    expect(useMilestoneStore.getState().milestones[0].blockers).toEqual([active]);
    expect(useMilestoneStore.getState().milestones[0].status).toBe('at_risk');
    expect(storedMilestone('M1')?.blockers).toEqual([active]);

    useMilestoneStore.getState().deleteBlocker('M1', 'b2');
    expect(useMilestoneStore.getState().milestones[0].blockers).toEqual([active]);
  });
});

describe('commitDrag', () => {
  it('records the pre-drag state so undo restores the original dates', () => {
    const before = [ms('M1')];
    reset(before);
    const moved = [ms('M1', { startDate: '2999-01-04', endDate: '2999-01-08' })];
    useMilestoneStore.getState().applyDragPreview(moved, {});
    useMilestoneStore.getState().commitDrag('M1', 3, before);
    expect(storedMilestone('M1')?.startDate).toBe('2999-01-04');

    useMilestoneStore.getState().undo();
    expect(useMilestoneStore.getState().milestones[0].startDate).toBe('2999-01-01');
    expect(storedMilestone('M1')?.startDate).toBe('2999-01-01');
  });

  it('persists vertical row reorder during drag and undoes in one step', () => {
    const before = [ms('M1'), ms('M2'), ms('M3')];
    reset(before);
    const reordered = [
      ms('M3', { ganttOrder: 1000 }),
      ms('M1', { ganttOrder: 2000 }),
      ms('M2', { ganttOrder: 3000 })
    ];
    useMilestoneStore.getState().applyDragPreview(reordered, {});
    useMilestoneStore.getState().commitDrag('M3', 0, before);

    expect(useMilestoneStore.getState().milestones.map(m => m.id)).toEqual(['M3', 'M1', 'M2']);
    expect(storedMilestone('M3')?.ganttOrder).toBe(1000);

    useMilestoneStore.getState().undo();
    expect(useMilestoneStore.getState().milestones.map(m => m.id)).toEqual(['M1', 'M2', 'M3']);
    expect(storedMilestone('M3')?.ganttOrder).toBeUndefined();
  });
});

describe('moveMilestoneRow', () => {
  it('moves a Gantt row before target and undoes cleanly', () => {
    reset([ms('M1'), ms('M2'), ms('M3')]);
    useMilestoneStore.getState().moveMilestoneRow('M3', 'M1');

    const state = useMilestoneStore.getState();
    expect(state.milestones.map(m => m.id)).toEqual(['M3', 'M1', 'M2']);
    expect(storedMilestone('M3')?.ganttOrder).toBe(1000);
    expect(state.undoStack).toHaveLength(1);

    state.undo();
    expect(useMilestoneStore.getState().milestones.map(m => m.id)).toEqual(['M1', 'M2', 'M3']);
    expect(storedMilestone('M3')?.ganttOrder).toBeUndefined();
  });
});

describe('updateMilestone (via shared commit helper)', () => {
  beforeEach(() => reset([ms('M1'), ms('M2', { predecessors: ['M1'], startDate: '2999-01-06', endDate: '2999-01-08' })]));

  it('still cascades and records undo', () => {
    useMilestoneStore.getState().updateMilestone('M1', { endDate: '2999-01-10' }, true);
    const state = useMilestoneStore.getState();
    expect(state.cascadeInfo.M2).toBeDefined();
    expect(state.milestones.find(m => m.id === 'M2')!.startDate > '2999-01-06').toBe(true);
    expect(state.undoStack).toHaveLength(1);
    expect(storedMilestone('M1')?.endDate).toBe('2999-01-10');
  });
});
