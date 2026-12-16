import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Milestone, ProjectData } from '../../types/milestone';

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
let roomDeletedCb: ((room: string) => void) | null = null;
let lastActivated: { room: string; serverUrl?: string; token?: string; deferPersistUntilSync?: boolean } | null = null;
let activeRoom: string | null = null;
const attachRoomPersistenceMock = vi.fn(async (_room: string, _options?: { reset?: boolean }) => {});
const clearRoomCacheMock = vi.fn(async (_room: string) => {});

vi.mock('@tauri-apps/api/core', () => ({
  isTauri: () => true,
  invoke: vi.fn()
}));

vi.mock('../../crdt/provider', () => ({
  getCurrentSyncUrl: () => 'ws://127.0.0.1:38124',
  getSyncHttpBaseUrl: () => 'http://127.0.0.1:38124',
  getStoredSyncToken: () => 'local-token',
  reconnectSyncServer: () => 'ws://127.0.0.1:38124',
  activateRoom: (opts: { room: string; serverUrl?: string; token?: string; deferPersistUntilSync?: boolean }) => {
    lastActivated = opts;
    activeRoom = opts.room;
  },
  deactivateRoom: () => {
    activeRoom = null;
  },
  getActiveRoom: () => activeRoom,
  attachRoomPersistence: (room: string, options?: { reset?: boolean }) => attachRoomPersistenceMock(room, options),
  clearRoomCache: (room: string) => clearRoomCacheMock(room),
  onAwarenessChange: () => {},
  onDocReplaced: () => {},
  onRoomDeleted: (cb: (room: string) => void) => {
    roomDeletedCb = cb;
  },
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
const { ydoc, yMetaMap, yMilestonesMap, readYMilestones, writeYMilestones } = await import('../../crdt/ydoc');
const { setProjectGanttPath } = await import('../../services/ganttFile');
const { NONE_SERVER_ID } = await import('../../services/serverBookmarks');

function makeMilestone(id: string, title = id): Milestone {
  return {
    id,
    title,
    owner: '호스트',
    status: 'on_track',
    startDate: '2026-10-01',
    endDate: '2026-10-05',
    isDiamond: false,
    predecessors: [],
    subtasks: [],
    blockers: []
  };
}

function makeRemoteProject(id: string, room: string, serverId: string, overrides: Partial<ProjectData> = {}): ProjectData {
  return {
    id,
    name: '원격 프로젝트',
    description: '',
    targetLaunchDate: '2026-12-31',
    members: [{ name: '호스트', role: 'PM', color: '#4f46e5' }],
    milestones: [],
    settings: { calendarMode: 'calendar', autoCascade: true },
    createdAt: '2026-10-01',
    updatedAt: '2026-10-01',
    sync: { serverId, room, syncedOnce: false },
    ...overrides
  };
}

describe('Team server sync persistence & participant auto-registration', () => {
  beforeEach(() => {
    storage.clear();
    lastActivated = null;
    activeRoom = null;
    attachRoomPersistenceMock.mockClear();
    clearRoomCacheMock.mockClear();
    useMilestoneStore.setState({
      projects: [],
      currentProject: null,
      milestones: [],
      serverBookmarks: [],
      simulationMode: false,
      baselineMilestones: null,
      cascadeInfo: {},
      selectedId: null,
      userProfile: {
        id: 'u-member',
        nickname: '김팀원',
        role: '개발자',
        color: '#0ea5e9',
        createdAt: '2026-10-01T00:00:00.000Z'
      }
    });
    yMilestonesMap.clear();
    yMetaMap.clear();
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

  it('does not pre-seed stale local milestones before remote sync or resurrect deleted tasks alongside new server tasks', () => {
    useMilestoneStore.getState().initApp();
    const bookmark = useMilestoneStore.getState().addServerBookmark('CF 팀 서버', 'https://cf.example.com', 'cf-token');
    const mDeleted = makeMilestone('m1', '삭제된 작업');
    const mExisting = makeMilestone('m2', '기존 작업');
    const mAdded = makeMilestone('m3', '신규 작업');

    const cachedProject = makeRemoteProject('proj-alpha', 'hotaru-p-alpha', bookmark.id, {
      milestones: [mDeleted, mExisting],
      sync: { serverId: bookmark.id, room: 'hotaru-p-alpha', syncedOnce: false }
    });
    useMilestoneStore.setState({ projects: [cachedProject] });

    // Opening a remote project defers IndexedDB persistence and never writes local milestones before server sync.
    useMilestoneStore.getState().selectProject(cachedProject.id);
    expect(lastActivated?.deferPersistUntilSync).toBe(true);
    expect(yMilestonesMap.size).toBe(0);

    // Server room delivers m2 + newly added m3 (m1 was deleted on the server).
    ydoc.transact(() => {
      yMetaMap.set('roomEpoch', 'epoch-1');
      writeYMilestones([mExisting, mAdded], 'replace');
    });
    roomSyncedCb!('hotaru-p-alpha');

    expect(useMilestoneStore.getState().milestones.map(m => m.id)).toEqual(['m2', 'm3']);
    expect(readYMilestones().map(m => m.id)).toEqual(['m2', 'm3']);
    expect(attachRoomPersistenceMock).toHaveBeenCalledWith('hotaru-p-alpha', { reset: false });
  });

  it('clears store milestones when all tasks are deleted remotely and never re-seeds stale cache on reconnect', () => {
    useMilestoneStore.getState().initApp();
    const bookmark = useMilestoneStore.getState().addServerBookmark('CF 팀 서버', 'https://cf.example.com', 'cf-token');
    const m1 = makeMilestone('m1', '마지막 작업');

    const staleProj = makeRemoteProject('proj-empty', 'hotaru-p-empty', bookmark.id, {
      milestones: [m1],
      sync: { serverId: bookmark.id, room: 'hotaru-p-empty', syncedOnce: false }
    });
    useMilestoneStore.setState({ projects: [staleProj] });

    // Even when all milestones were deleted (yMilestonesMap empty), yMetaMap marks the room as initialized.
    useMilestoneStore.getState().selectProject(staleProj.id);
    ydoc.transact(() => {
      yMetaMap.set('roomEpoch', 'epoch-empty');
      writeYMilestones([m1], 'replace');
    });
    roomSyncedCb!('hotaru-p-empty');
    expect(useMilestoneStore.getState().milestones.map(m => m.id)).toEqual(['m1']);

    // Deleting the last milestone clears store state to [].
    ydoc.transact(() => {
      yMilestonesMap.delete('m1');
    });
    expect(useMilestoneStore.getState().milestones).toEqual([]);
    expect(useMilestoneStore.getState().currentProject?.milestones).toEqual([]);

    // Reconnecting or opening with stale un-synced local cache respects the initialized empty server room.
    useMilestoneStore.setState(state => ({
      milestones: [m1],
      currentProject: state.currentProject
        ? {
            ...state.currentProject,
            milestones: [m1],
            sync: { ...state.currentProject.sync!, syncedOnce: false }
          }
        : null
    }));
    roomSyncedCb!('hotaru-p-empty');
    expect(yMilestonesMap.size).toBe(0);
    expect(useMilestoneStore.getState().milestones).toEqual([]);
  });

  it('resets local IndexedDB persistence when synced roomEpoch differs from server roomEpoch', () => {
    useMilestoneStore.getState().initApp();
    const bookmark = useMilestoneStore.getState().addServerBookmark('CF 팀 서버', 'https://cf.example.com', 'cf-token');
    const proj = makeRemoteProject('proj-recreated', 'hotaru-p-recreated', bookmark.id, {
      milestones: [makeMilestone('m-old', '구버전 작업')],
      sync: { serverId: bookmark.id, room: 'hotaru-p-recreated', syncedOnce: true, roomEpoch: 'old-epoch' }
    });
    useMilestoneStore.setState({ projects: [proj] });

    useMilestoneStore.getState().selectProject(proj.id);

    const mFresh = makeMilestone('m-fresh', '새 방 작업');
    ydoc.transact(() => {
      yMetaMap.set('roomEpoch', 'new-epoch');
      writeYMilestones([mFresh], 'replace');
    });
    roomSyncedCb!('hotaru-p-recreated');

    expect(attachRoomPersistenceMock).toHaveBeenCalledWith('hotaru-p-recreated', { reset: true });
    expect(useMilestoneStore.getState().currentProject?.sync?.roomEpoch).toBe('new-epoch');
    expect(useMilestoneStore.getState().milestones.map(m => m.id)).toEqual(['m-fresh']);
  });

  it('does not resurrect deleted tasks during commitDrag or applySimulation/revertSimulation', () => {
    useMilestoneStore.getState().initApp();
    const bookmark = useMilestoneStore.getState().addServerBookmark('CF 팀 서버', 'https://cf.example.com', 'cf-token');
    const m1 = makeMilestone('m1', '작업 1');
    const m2 = makeMilestone('m2', '삭제될 작업 2');
    const m3 = makeMilestone('m3', '작업 3');
    const proj = makeRemoteProject('proj-sim', 'hotaru-p-sim', bookmark.id, {
      milestones: [m1, m2, m3],
      sync: { serverId: bookmark.id, room: 'hotaru-p-sim', syncedOnce: true, roomEpoch: 'ep-sim' }
    });
    useMilestoneStore.setState({ projects: [proj] });

    useMilestoneStore.getState().selectProject(proj.id);
    ydoc.transact(() => {
      yMetaMap.set('roomEpoch', 'ep-sim');
      writeYMilestones([m1, m2, m3], 'replace');
    });
    roomSyncedCb!('hotaru-p-sim');

    // Simulate teammate deleting m2 in Yjs while a stale drag snapshot still includes m2.
    ydoc.transact(() => {
      yMilestonesMap.delete('m2');
    });
    const m1Dragged = { ...m1, startDate: '2026-10-02', endDate: '2026-10-06' };
    useMilestoneStore.setState({ milestones: [m1Dragged, m2, m3] });
    useMilestoneStore.getState().commitDrag('m1', 1, [m1, m2, m3]);

    expect(yMilestonesMap.has('m2')).toBe(false);
    expect(useMilestoneStore.getState().milestones.map(m => m.id)).toEqual(['m1', 'm3']);

    // Simulation mode: delete m3, add m4, then revert restores Yjs authoritative [m1, m3].
    useMilestoneStore.getState().toggleSimulation(true);
    useMilestoneStore.getState().deleteMilestone('m3');
    const m4 = makeMilestone('m4', '시뮬 신규 작업');
    useMilestoneStore.getState().addMilestone(m4);
    useMilestoneStore.getState().revertSimulation();
    expect(useMilestoneStore.getState().milestones.map(m => m.id)).toEqual(['m1', 'm3']);

    // Re-test applying simulation deletion + remote deletion of m1 without resurrecting m1 or m3.
    useMilestoneStore.getState().deleteMilestone('m3');
    useMilestoneStore.getState().addMilestone(m4);
    ydoc.transact(() => {
      yMilestonesMap.delete('m1');
    });
    useMilestoneStore.getState().applySimulation();

    expect(yMilestonesMap.has('m1')).toBe(false);
    expect(yMilestonesMap.has('m3')).toBe(false);
    expect(readYMilestones().map(m => m.id)).toEqual(['m4']);
    expect(useMilestoneStore.getState().milestones.map(m => m.id)).toEqual(['m4']);
  });

  it('clears room caches on onRoomDeleted, setProjectServer, and deleteProject without recreating deleted server rooms', () => {
    useMilestoneStore.getState().initApp();
    const bookmark = useMilestoneStore.getState().addServerBookmark('CF 팀 서버', 'https://cf.example.com', 'cf-token');
    const m1 = makeMilestone('m1', '로컬 보존 작업');
    const proj = makeRemoteProject('proj-del', 'hotaru-p-del', bookmark.id, {
      milestones: [m1],
      sync: { serverId: bookmark.id, room: 'hotaru-p-del', syncedOnce: true, roomEpoch: 'ep-del' }
    });
    useMilestoneStore.setState({ projects: [proj] });

    useMilestoneStore.getState().selectProject(proj.id);
    ydoc.transact(() => {
      yMetaMap.set('roomEpoch', 'ep-del');
      writeYMilestones([m1], 'replace');
    });
    roomSyncedCb!('hotaru-p-del');
    clearRoomCacheMock.mockClear();

    // Server explicitly closes room as deleted -> detach to local-only while keeping local milestones.
    roomDeletedCb!('hotaru-p-del');
    expect(clearRoomCacheMock).toHaveBeenCalledWith('hotaru-p-del');
    expect(useMilestoneStore.getState().currentProject?.sync?.serverId).toBe(NONE_SERVER_ID);
    expect(useMilestoneStore.getState().milestones.map(m => m.id)).toEqual(['m1']);

    // Switching servers also clears room cache.
    clearRoomCacheMock.mockClear();
    useMilestoneStore.getState().setProjectServer(bookmark.id);
    expect(clearRoomCacheMock).toHaveBeenCalledWith('hotaru-p-del');

    // Deleting project clears orphaned room cache.
    clearRoomCacheMock.mockClear();
    useMilestoneStore.getState().deleteProject(proj.id);
    expect(clearRoomCacheMock).toHaveBeenCalledWith('hotaru-p-del');
  });
});
