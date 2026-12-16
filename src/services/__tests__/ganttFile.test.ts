import { beforeEach, describe, expect, it, vi } from 'vitest';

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

const diskFiles = new Map<string, { content: string; modifiedMs: number }>();
let mockDesktop = true;
const mockInvoke = vi.fn(async (cmd: string, args?: any) => {
  if (cmd === 'read_gantt_file') {
    const entry = diskFiles.get(args.filePath);
    if (!entry) throw new Error('missing file');
    return { path: args.filePath, content: entry.content, modifiedMs: entry.modifiedMs };
  }
  if (cmd === 'write_gantt_file') {
    const nextMs = (diskFiles.get(args.filePath)?.modifiedMs ?? 1000) + 100;
    diskFiles.set(args.filePath, { content: args.content, modifiedMs: nextMs });
    return nextMs;
  }
  if (cmd === 'get_startup_gantt_path') {
    return null;
  }
  return null;
});

vi.mock('@tauri-apps/api/core', () => ({
  isTauri: () => mockDesktop,
  invoke: (cmd: string, args?: any) => mockInvoke(cmd, args)
}));

vi.mock('../../crdt/provider', () => ({
  getCurrentSyncUrl: () => 'ws://127.0.0.1:1',
  getSyncHttpBaseUrl: () => 'http://127.0.0.1:1',
  getStoredSyncToken: () => '',
  reconnectSyncServer: () => '',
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

vi.mock('../planDocs', async importOriginal => ({
  ...(await importOriginal<typeof import('../planDocs')>()),
  readPlanMarkdown: async () => {
    throw new Error('not used');
  }
}));

const {
  getProjectGanttPath,
  parseGanttFileContent,
  serializeProjectForGanttFile
} = await import('../ganttFile');
const { useMilestoneStore } = await import('../../store/useMilestoneStore');
const { yMilestonesMap } = await import('../../crdt/ydoc');

const sampleProject = {
  id: 'proj-vcs-1',
  name: 'VCS 연동 프로젝트',
  description: 'Git으로 관리하는 일정',
  targetLaunchDate: '2026-12-31',
  members: [{ name: 'PM', role: 'PM', color: 'bg-indigo-600 text-white border-indigo-700' }],
  settings: { calendarMode: 'calendar' as const, autoCascade: true },
  createdAt: '2026-12-01',
  updatedAt: '2026-12-01',
  milestones: [
    {
      id: 'M1',
      title: '초기 설계',
      owner: 'PM',
      status: 'on_track' as const,
      startDate: '2026-12-01',
      endDate: '2026-12-05',
      isDiamond: false,
      predecessors: [],
      subtasks: [],
      blockers: []
    }
  ]
};

describe('ganttFile service and linked project lifecycle', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    storage.clear();
    diskFiles.clear();
    yMilestonesMap.clear();
    mockDesktop = true;
    useMilestoneStore.setState({
      projects: [],
      currentProject: null,
      ganttFilePaths: {},
      ganttFileStatus: 'idle',
      ganttFileError: null,
      milestones: [],
      undoStack: [],
      redoStack: [],
      simulationMode: false
    });
  });

  it('serializes deterministically with trailing newline and parses cleanly', () => {
    const serialized = serializeProjectForGanttFile(sampleProject);
    expect(serialized.endsWith('\n')).toBe(true);
    const parsed = parseGanttFileContent(serialized);
    expect(parsed).toEqual(sampleProject);
  });

  it('opens a .gantt file by path, reuses the project entry, and auto-saves edits to that path', async () => {
    const filePath = 'D:\\repo\\docs\\roadmap.gantt';
    diskFiles.set(filePath, {
      content: serializeProjectForGanttFile(sampleProject),
      modifiedMs: 2000
    });

    const res = await useMilestoneStore.getState().openGanttFileFromPath(filePath);
    expect(res.success).toBe(true);
    expect(getProjectGanttPath('proj-vcs-1')).toBe(filePath);
    expect(useMilestoneStore.getState().projects).toHaveLength(1);

    // Reopening the same path should update in-place without duplicating projects
    const updatedOnDisk = {
      ...sampleProject,
      milestones: [{ ...sampleProject.milestones[0], title: '외부 Git 풀 반영' }]
    };
    diskFiles.set(filePath, {
      content: serializeProjectForGanttFile(updatedOnDisk),
      modifiedMs: 3000
    });

    await useMilestoneStore.getState().openGanttFileFromPath(filePath);
    expect(useMilestoneStore.getState().projects).toHaveLength(1);
    expect(useMilestoneStore.getState().milestones[0].title).toBe('외부 Git 풀 반영');

    // Editing a milestone and returning to hub flushes auto-save to the linked file
    useMilestoneStore.getState().updateMilestone('M1', { title: '앱에서 수정한 제목' });
    useMilestoneStore.getState().returnToHub();
    await Promise.resolve();

    const savedOnDisk = parseGanttFileContent(diskFiles.get(filePath)!.content);
    expect(savedOnDisk?.milestones[0].title).toBe('앱에서 수정한 제목');
  });

  it('reloads the linked .gantt file from disk when selecting the project or focusing after external edit', async () => {
    const filePath = 'D:\\repo\\team.gantt';
    diskFiles.set(filePath, {
      content: serializeProjectForGanttFile(sampleProject),
      modifiedMs: 2000
    });

    await useMilestoneStore.getState().openGanttFileFromPath(filePath);
    useMilestoneStore.getState().returnToHub();

    // Simulate external git pull / edit while project is closed
    const pulled = {
      ...sampleProject,
      milestones: [{ ...sampleProject.milestones[0], title: '재열기 시 디스크 최신값' }]
    };
    diskFiles.set(filePath, {
      content: serializeProjectForGanttFile(pulled),
      modifiedMs: 4000
    });

    useMilestoneStore.getState().selectProject('proj-vcs-1');
    await vi.waitFor(() => {
      expect(useMilestoneStore.getState().milestones[0].title).toBe('재열기 시 디스크 최신값');
    });

    // Simulate external git checkout while workspace is already open
    const checkedOut = {
      ...sampleProject,
      milestones: [{ ...sampleProject.milestones[0], title: '브랜치 전환 반영' }]
    };
    diskFiles.set(filePath, {
      content: serializeProjectForGanttFile(checkedOut),
      modifiedMs: 5000
    });

    await useMilestoneStore.getState().refreshLinkedGanttIfChanged();
    expect(useMilestoneStore.getState().milestones[0].title).toBe('브랜치 전환 반영');
  });
});
