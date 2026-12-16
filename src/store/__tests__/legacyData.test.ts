import { describe, it, expect, vi, beforeEach } from 'vitest';

/**
 * Data saved by v1.0.2 (no stage / boardRank) must load unchanged in this version,
 * and Kanban moves must only add fields, never rewrite existing ones.
 */

const storage = new Map<string, string>();
vi.stubGlobal('localStorage', {
  getItem: (k: string) => (storage.has(k) ? storage.get(k)! : null),
  setItem: (k: string, v: string) => void storage.set(k, String(v)),
  removeItem: (k: string) => void storage.delete(k),
  clear: () => storage.clear(),
  key: (i: number) => Array.from(storage.keys())[i] ?? null,
  get length() {
    return storage.size;
  }
});

vi.mock('../../crdt/provider', () => ({
  getCurrentSyncUrl: () => 'ws://127.0.0.1:1',
  getSyncHttpBaseUrl: () => 'http://127.0.0.1:1',
  getStoredSyncToken: () => '',
  reconnectSyncServer: () => {},
  activateRoom: () => {},
  deactivateRoom: () => {},
  getActiveRoom: () => null,
  attachRoomPersistence: async () => {},
  clearRoomCache: async () => {},
  onAwarenessChange: () => {},
  onDocReplaced: () => {},
  onRoomDeleted: () => {},
  onRoomSynced: () => {},
  onSyncStatusChange: () => {}
}));
vi.mock('../../crdt/awareness', () => ({
  initAwareness: () => {},
  setCurrentUserProfile: () => {},
  getCurrentUserProfile: () => null,
  setActiveEditingMilestone: () => {},
  getActiveEditors: () => []
}));
vi.mock('../../services/planDocs', async importOriginal => ({
  ...(await importOriginal<typeof import('../../services/planDocs')>()),
  readPlanMarkdown: async () => null
}));

const { useMilestoneStore } = await import('../useMilestoneStore');
const { yMilestonesMap, readYMilestones } = await import('../../crdt/ydoc');
const { groupByStage } = await import('../../utils/milestoneStage');

/** Shape of a .gantt / saved project written by v1.0.2, including legacy and integration fields. */
const legacyProject = {
  id: 'proj-legacy',
  name: '레거시 프로젝트',
  description: 'v1.0.2에서 저장',
  targetLaunchDate: '2999-03-01',
  members: [{ name: 'PM', role: 'PM', color: 'bg-indigo-100 text-indigo-700 border-indigo-200' }],
  settings: { calendarMode: 'calendar', autoCascade: true },
  createdAt: '2026-10-01',
  updatedAt: '2026-11-01',
  milestones: [
    {
      id: 'M1',
      title: '기획',
      owner: 'PM',
      status: 'at_risk',
      startDate: '2000-01-01',
      endDate: '2000-01-10',
      isDiamond: false,
      predecessors: [],
      subtasks: [{ id: 't1', title: 'a', done: true }],
      blockers: [
        { id: 'b1', tag: '블로커 발생', category: '외부', mention: 'PM', author: 'PM', message: '대기', createdAt: '2026-11-01', resolved: false }
      ],
      briefing: '브리핑',
      planDoc: { path: 'docs/plan.md', shareBody: false, checkedCount: 1, totalCount: 2, contentHash: 'h' },
      githubIssueNumber: 7,
      githubSyncedHash: 'abc',
      baseSnapshot: { title: '기획', startDate: '2000-01-01', endDate: '2000-01-10', status: 'at_risk', owner: 'PM', briefing: '브리핑', subtasksHash: 'x' },
      updatedAt: '2026-11-01T00:00:00.000Z'
    },
    {
      id: 'M2',
      title: '개발',
      owner: 'PM',
      status: 'on_track',
      startDate: '2000-02-01',
      endDate: '2000-02-10',
      isDiamond: false,
      predecessors: ['M1'],
      subtasks: [{ id: 't2', title: 'b', done: false }],
      blockers: []
    },
    {
      id: 'M3',
      title: '출시',
      owner: 'PM',
      status: 'on_track',
      startDate: '2999-03-01',
      endDate: '2999-03-01',
      isDiamond: true,
      predecessors: ['M2'],
      subtasks: [],
      blockers: []
    }
  ]
};

describe('v1.0.2 data compatibility', () => {
  beforeEach(() => {
    storage.clear();
    yMilestonesMap.clear();
    useMilestoneStore.setState({ projects: [], currentProject: null, milestones: [], undoStack: [], redoStack: [], simulationMode: false });
  });

  it('imports a v1.0.2 .gantt file without changing any milestone field', () => {
    const ok = useMilestoneStore.getState().importProjectFile(JSON.stringify(legacyProject));
    expect(ok).toBe(true);

    const state = useMilestoneStore.getState();
    expect(state.milestones).toEqual(legacyProject.milestones);
    expect(readYMilestones().sort((a, b) => a.id.localeCompare(b.id))).toEqual(legacyProject.milestones);
    const saved = JSON.parse(storage.get('hotaru_saved_projects_v2')!)[0];
    expect(saved.milestones).toEqual(legacyProject.milestones);
  });

  it('opens projects already saved by v1.0.2 in localStorage', () => {
    storage.set('hotaru_saved_projects_v2', JSON.stringify([legacyProject]));
    useMilestoneStore.setState({ projects: JSON.parse(storage.get('hotaru_saved_projects_v2')!) });
    useMilestoneStore.getState().selectProject('proj-legacy');
    expect(useMilestoneStore.getState().milestones).toEqual(legacyProject.milestones);
  });

  it('places legacy milestones on the board from their progress and dates', () => {
    const groups = groupByStage(legacyProject.milestones as never, '2026-11-27');
    expect(groups.done.map(m => m.id)).toEqual(['M1']);
    expect(groups.in_progress.map(m => m.id)).toEqual(['M2']);
    expect(groups.todo.map(m => m.id)).toEqual(['M3']);
  });

  it('defaults to the Gantt view when no view preference was saved', () => {
    expect(useMilestoneStore.getState().workspaceView).toBe('gantt');
  });

  it('a Kanban move only adds stage, boardRank and updatedAt to the moved milestone', () => {
    useMilestoneStore.getState().importProjectFile(JSON.stringify(legacyProject));
    useMilestoneStore.getState().moveMilestoneOnBoard('M2', 'review', null);

    const after = useMilestoneStore.getState().milestones;
    for (const before of legacyProject.milestones) {
      const now = after.find(m => m.id === before.id)!;
      if (before.id !== 'M2') {
        expect(now).toEqual(before);
        continue;
      }
      const { stage, boardRank, updatedAt, ...rest } = now;
      expect(rest).toEqual(before);
      expect(stage).toBe('review');
      expect(typeof boardRank).toBe('number');
      expect(typeof updatedAt).toBe('string');
    }
  });
});
