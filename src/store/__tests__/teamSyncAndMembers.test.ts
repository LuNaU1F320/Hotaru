import { describe, it, expect, vi, beforeEach } from 'vitest';

const storage = new Map<string, string>();
vi.stubGlobal('window', { addEventListener: () => {} });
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

let roomSyncedCb: ((room: string) => void) | null = null;
let lastActivated: { room: string; serverUrl?: string; token?: string } | null = null;
let activeRoom: string | null = null;

vi.mock('@tauri-apps/api/core', () => ({
  isTauri: () => true,
  invoke: vi.fn()
}));

vi.mock('../../crdt/provider', () => ({
  getCurrentSyncUrl: () => 'ws://127.0.0.1:38124',
  getSyncHttpBaseUrl: () => 'http://127.0.0.1:38124',
  getStoredSyncToken: () => 'local-token',
  reconnectSyncServer: () => 'ws://127.0.0.1:38124',
  activateRoom: (opts: { room: string; serverUrl?: string; token?: string }) => {
    lastActivated = opts;
    activeRoom = opts.room;
  },
  deactivateRoom: () => {
    activeRoom = null;
  },
  getActiveRoom: () => activeRoom,
  onAwarenessChange: () => {},
  onDocReplaced: () => {},
  onRoomSynced: (cb: (room: string) => void) => {
    roomSyncedCb = cb;
  },
  onSyncStatusChange: () => {}
}));

vi.mock('../../crdt/awareness', () => ({
  initAwareness: () => {},
  setCurrentUserProfile: () => {},
  getCurrentUserProfile: () => null,
  setActiveEditingMilestone: () => {},
  getActiveEditors: () => []
}));

vi.mock('../../services/ganttFile', async importOriginal => {
  const orig = await importOriginal<typeof import('../../services/ganttFile')>();
  return {
    ...orig,
    getStartupGanttPath: async () => null,
    readGanttFile: async (filePath: string) => ({
      path: filePath,
      modifiedMs: Date.now(),
      content: JSON.stringify({
        id: 'proj-team',
        name: '팀 프로젝트 (파일)',
        description: '',
        targetLaunchDate: '2026-12-31',
        members: [{ name: '호스트', role: 'PM', color: '#4f46e5' }],
        milestones: [],
        settings: { calendarMode: 'calendar', autoCascade: true },
        createdAt: '2026-10-01',
        updatedAt: '2026-10-01'
      })
    }),
    writeGanttFile: async () => Date.now()
  };
});

vi.mock('../../services/planDocs', async importOriginal => ({
  ...(await importOriginal<typeof import('../../services/planDocs')>()),
  readPlanMarkdown: async () => null
}));

const { useMilestoneStore } = await import('../useMilestoneStore');
const { yMetaMap, yMilestonesMap } = await import('../../crdt/ydoc');
const { setProjectGanttPath } = await import('../../services/ganttFile');

describe('Team server sync persistence & participant auto-registration', () => {
  beforeEach(() => {
    storage.clear();
    yMilestonesMap.clear();
    yMetaMap.clear();
    lastActivated = null;
    activeRoom = null;
    useMilestoneStore.setState({
      projects: [],
      currentProject: null,
      milestones: [],
      serverBookmarks: [],
      userProfile: {
        id: 'u-member',
        nickname: '김팀원',
        role: '개발자',
        color: '#0ea5e9',
        createdAt: '2026-10-01T00:00:00.000Z'
      }
    });
  });

  it('preserves team server sync link when returning to hub, reopening, or reloading a linked .gantt file', async () => {
    const bookmark = useMilestoneStore.getState().addServerBookmark('우리 팀 서버', 'https://team.example.com', 'team-token');
    useMilestoneStore.getState().joinServerProject(bookmark.id, {
      room: 'hotaru-p-proj-team',
      name: '팀 프로젝트',
      description: '',
      targetLaunchDate: '2026-12-31',
      memberCount: 1,
      milestoneCount: 0,
      updatedAt: '2026-10-01'
    });

    const projectId = useMilestoneStore.getState().currentProject!.id;
    setProjectGanttPath(projectId, 'D:/team/project.gantt');

    // Return to hub and re-open the project
    useMilestoneStore.getState().returnToHub();
    useMilestoneStore.getState().selectProject(projectId);
    expect(useMilestoneStore.getState().currentProject?.sync?.serverId).toBe(bookmark.id);
    expect(lastActivated?.serverUrl).toBe('https://team.example.com');

    // Even an explicit manual reload from the linked .gantt file keeps the team server link
    const res = await useMilestoneStore.getState().reloadLinkedGanttFile(projectId);
    expect(res.success).toBe(true);
    expect(useMilestoneStore.getState().currentProject?.sync?.serverId).toBe(bookmark.id);
    expect(lastActivated?.serverUrl).toBe('https://team.example.com');
  });

  it('automatically registers the joined participant into project members on room sync without duplicates', () => {
    useMilestoneStore.getState().initApp();
    useMilestoneStore.setState({
      userProfile: {
        id: 'u-member',
        nickname: '김팀원',
        role: '개발자',
        color: '#0ea5e9',
        createdAt: '2026-10-01T00:00:00.000Z'
      }
    });

    const bookmark = useMilestoneStore.getState().addServerBookmark('우리 팀 서버', 'https://team.example.com', 'team-token');
    useMilestoneStore.getState().joinServerProject(bookmark.id, {
      room: 'hotaru-p-alpha',
      name: '알파 프로젝트',
      description: '',
      targetLaunchDate: '2026-12-31',
      memberCount: 1,
      milestoneCount: 0,
      updatedAt: '2026-10-01'
    });

    // Simulate remote project meta already containing the host
    yMetaMap.set('name', '알파 프로젝트');
    yMetaMap.set('members', JSON.stringify([{ name: '호스트', role: 'PM', color: '#4f46e5' }]));

    expect(roomSyncedCb).toBeTruthy();
    roomSyncedCb!('hotaru-p-alpha');

    const members = useMilestoneStore.getState().currentProject?.members || [];
    expect(members.map(m => m.name)).toEqual(['호스트', '김팀원']);
    expect(JSON.parse(yMetaMap.get('members') || '[]').map((m: { name: string }) => m.name)).toEqual(['호스트', '김팀원']);

    // Re-firing sync does not duplicate the participant
    roomSyncedCb!('hotaru-p-alpha');
    expect(useMilestoneStore.getState().currentProject?.members.map(m => m.name)).toEqual(['호스트', '김팀원']);
  });
});
