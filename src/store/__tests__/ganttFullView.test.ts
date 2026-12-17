import { describe, it, expect, vi, beforeEach } from 'vitest';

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

const { useMilestoneStore, isGanttFullView } = await import('../useMilestoneStore');

describe('ganttExpanded full-view state', () => {
  beforeEach(() => {
    storage.clear();
    useMilestoneStore.setState({ workspaceView: 'gantt', ganttExpanded: false });
  });

  it('toggles and persists ganttExpanded in one step', () => {
    expect(useMilestoneStore.getState().ganttExpanded).toBe(false);

    useMilestoneStore.getState().toggleGanttExpanded();
    expect(useMilestoneStore.getState().ganttExpanded).toBe(true);
    expect(storage.get('hotaru_gantt_expanded_v1')).toBe('true');

    useMilestoneStore.getState().toggleGanttExpanded();
    expect(useMilestoneStore.getState().ganttExpanded).toBe(false);
    expect(storage.get('hotaru_gantt_expanded_v1')).toBe('false');
  });

  it('applies full-view expansion only to the Gantt view, never Kanban', () => {
    expect(isGanttFullView('gantt', false)).toBe(false);
    expect(isGanttFullView('gantt', true)).toBe(true);
    expect(isGanttFullView('kanban', true)).toBe(false);
  });
});
