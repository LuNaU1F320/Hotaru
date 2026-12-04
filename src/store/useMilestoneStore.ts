import { create } from 'zustand';
import {
  Milestone,
  ActiveEditor,
  CascadeResult,
  NotificationItem,
  BlockerTag,
  Blocker,
  Subtask,
  UserProfile,
  ProjectData,
  TeamMember,
  IntegrationSettings,
  NotionSyncPreviewItem,
  NotionValidationResult,
  GitHubSyncPreviewResult,
  PlanDocLink,
  MilestoneStage
} from '../types/milestone';
import { planBoardMove } from '../utils/milestoneStage';
import { pushMilestoneToGitHub, closeGitHubIssue } from '../integrations/githubClient';
import { syncFromNotion, pushMilestoneToNotion } from '../integrations/notionClient';
import {
  previewGitHubChanges,
  applyValidatedGitHubPull,
  publishSelectedToGitHub,
  runGitHubBidirectionalSync,
  previewNotionPull,
  applyValidatedNotionChanges,
  publishAppToNotion,
  publishSelectedToNotion
} from '../integrations/syncOrchestrator';
import { universalFetch } from '../integrations/httpClient';
import { computeMilestoneSyncHash, createBaseSnapshot } from '../integrations/briefingFormatter';
import { ydoc, yMilestonesMap, yPlanDocsMap } from '../crdt/ydoc';
import {
  PlanMarkdownFile,
  buildPlanRefresh,
  getPlanDocLinks,
  getPlanRepoRoot,
  getPlanSnapshotKey,
  readPlanMarkdown,
  summarizePlanMarkdown
} from '../services/planDocs';
import {
  getCurrentSyncUrl,
  getSyncHttpBaseUrl,
  getStoredSyncToken,
  reconnectSyncServer,
  onAwarenessChange,
  onSyncStatusChange
} from '../crdt/provider';
import {
  initAwareness,
  setCurrentUserProfile,
  getCurrentUserProfile,
  setActiveEditingMilestone,
  getActiveEditors
} from '../crdt/awareness';
import { propagateCascade } from '../engine/cascadeEngine';
import {
  getTodayStr,
  calculateTimelineRange,
  diffDays
} from '../engine/dateUtils';
import {
  createSoftwareDevTemplate,
  createMarketingTemplate,
  createBlankProject
} from '../templates/sampleTemplates';

export type AppView = 'profile_setup' | 'project_hub' | 'workspace';
export type WorkspaceView = 'gantt' | 'kanban';

interface MilestoneStoreState {
  currentView: AppView;
  workspaceView: WorkspaceView;
  userProfile: UserProfile | null;

  // Project Hub State
  projects: ProjectData[];
  currentProject: ProjectData | null;

  // Timeline & Milestones State
  milestones: Milestone[];
  activeEditors: ActiveEditor[];
  simulationMode: boolean;
  baselineMilestones: Milestone[] | null;
  selectedId: string | null;
  hoveredId: string | null;
  dayWidth: number; // 54=day, 28=week, 14=month, 7=quarter
  zoomLevel: 'day' | 'week' | 'month' | 'quarter';
  timelineStartStr: string;
  totalDays: number;
  cascadeInfo: Record<string, CascadeResult>;
  notifications: NotificationItem[];
  activeBlockerTag: BlockerTag;
  isSyncConnected: boolean;

  // Search & Filter
  searchQuery: string;
  filterOwner: string | 'all';
  filterFeature: string | 'all';
  filterTask: string | 'all';
  filterStatus: string | 'all';

  // Undo / Redo history
  undoStack: Milestone[][];
  redoStack: Milestone[][];

  // Actions: User Profile
  initApp: () => void;
  saveProfile: (nickname: string, role: string, color: string) => void;
  updateProfile: (partial: Partial<UserProfile>) => void;
  logout: () => void;

  // Actions: Project Hub
  createProject: (name: string, targetDate: string, description: string, templateType: 'software' | 'marketing' | 'blank') => void;
  selectProject: (projectId: string) => void;
  deleteProject: (projectId: string) => void;
  updateProjectMeta: (partial: Partial<ProjectData>) => void;
  returnToHub: () => void;
  exportProjectFile: () => void;
  importProjectFile: (jsonText: string) => boolean;

  // Team Member Management
  addTeamMember: (member: TeamMember) => void;
  updateTeamMember: (oldName: string, updated: TeamMember) => void;
  deleteTeamMember: (name: string) => void;

  // Workspace Actions
  openDrawer: (id: string) => void;
  closeDrawer: () => void;
  setHoveredMilestone: (id: string | null) => void;
  setZoomLevel: (level: 'day' | 'week' | 'month' | 'quarter') => void;
  /** Zooms one notch along DAY_WIDTH_STEPS: +1 zooms in (wider days), -1 zooms out. */
  stepDayWidth: (direction: 1 | -1) => void;
  /** Sets an arbitrary day width (px), clamped to the supported range. */
  setDayWidth: (width: number) => void;
  setWorkspaceView: (view: WorkspaceView) => void;
  setActiveBlockerTag: (tag: BlockerTag) => void;
  clearCascade: () => void;
  setSearchQuery: (query: string) => void;
  setFilterOwner: (owner: string | 'all') => void;
  setFilterFeature: (feature: string | 'all') => void;
  setFilterTask: (task: string | 'all') => void;
  setFilterStatus: (status: string | 'all') => void;
  resetFilters: () => void;

  // Milestone Mutations & Undo
  updateMilestone: (id: string, partial: Partial<Milestone>, triggerCascade?: boolean) => void;
  addMilestone: (m: Milestone, predId?: string) => void;
  deleteMilestone: (id: string) => void;
  /** Kanban move: set stage and place before `beforeId` (null = end of column). One undo step. */
  moveMilestoneOnBoard: (id: string, toStage: MilestoneStage, beforeId: string | null) => void;
  undo: () => void;
  redo: () => void;

  // Drag interaction
  applyDragPreview: (milestones: Milestone[], cascadeInfo: Record<string, CascadeResult>) => void;
  /** Saves a finished drag. `before` is the state from before the drag started, recorded as one undo step. */
  commitDrag: (milestoneId: string, deltaDays: number, before: Milestone[]) => void;

  // Simulation mode
  toggleSimulation: (enabled: boolean) => void;
  applySimulation: () => void;
  revertSimulation: () => void;

  // Drawer features
  addPredecessor: (targetId: string, predId: string) => void;
  removePredecessor: (targetId: string, predId: string) => void;
  addSubtask: (milestoneId: string, title: string) => void;
  toggleSubtask: (milestoneId: string, subtaskId: string, done: boolean) => void;
  deleteSubtask: (milestoneId: string, subtaskId: string) => void;
  addBlocker: (milestoneId: string, blocker: Omit<Blocker, 'id' | 'createdAt' | 'resolved'>) => void;
  resolveBlocker: (milestoneId: string, blockerId: string) => void;
  deleteBlocker: (milestoneId: string, blockerId: string) => void;
  addNotification: (item: Omit<NotificationItem, 'id' | 'time' | 'read'>) => void;
  markNotificationsAsRead: () => void;

  // External Integrations (GitHub & Notion & Tailscale Bridge)
  isIntegrationsModalOpen: boolean;
  isSyncingExternal: boolean;
  integrationSettings: IntegrationSettings;
  githubPreviewResult: GitHubSyncPreviewResult | null;
  notionPreviewItems: NotionSyncPreviewItem[];
  notionPreviewResult: NotionValidationResult | null;
  syncServerUrl: string;
  openIntegrationsModal: () => void;
  closeIntegrationsModal: () => void;
  saveIntegrationSettings: (settings: IntegrationSettings) => void;
  disconnectGitHub: () => void;
  disconnectNotion: () => void;
  unlinkMilestoneIntegration: (milestoneId: string, target: 'github' | 'notion') => void;
  setSyncServerUrl: (url: string, apiToken?: string) => void;
  clearGitHubPreview: () => void;
  clearNotionPreview: () => void;
  previewGitHubSync: () => Promise<{ success: boolean; message: string; result?: GitHubSyncPreviewResult }>;
  applyGitHubPull: (selectedIds: string[]) => Promise<{ success: boolean; message: string }>;
  applyGitHubPush: (selectedIds: string[]) => Promise<{ success: boolean; message: string }>;
  syncGitHub: () => Promise<{ success: boolean; message: string }>;
  syncNotion: () => Promise<{ success: boolean; message: string }>;
  previewNotionSync: () => Promise<{ success: boolean; message: string; result?: NotionValidationResult }>;
  applyNotionSync: (selectedIds: string[]) => Promise<{ success: boolean; message: string }>;
  pushSelectedToNotion: (selectedIds: string[]) => Promise<{ success: boolean; message: string }>;
  pushAllToNotion: () => Promise<{ success: boolean; message: string }>;
  pushToGitHub: (milestoneId: string) => Promise<{ success: boolean; message: string }>;
  pushToNotion: (milestoneId: string) => Promise<{ success: boolean; message: string }>;

  // Plan markdown reference (repository file)
  linkPlanDocs: (milestoneId: string, relativePaths: string[]) => Promise<{ success: boolean; message: string }>;
  unlinkPlanDoc: (milestoneId: string, path: string) => void;
  setPlanDocShareBody: (milestoneId: string, path: string, shareBody: boolean) => void;
  refreshPlanDocs: (milestoneIds?: string[]) => Promise<void>;
}

const STORAGE_KEY_PROFILE = 'hotaru_user_profile_v2';
const STORAGE_KEY_PROJECTS = 'hotaru_saved_projects_v2';
const STORAGE_KEY_INTEGRATIONS = 'hotaru_integrations_v1';
const STORAGE_KEY_WORKSPACE_VIEW = 'hotaru_workspace_view_v1';

/** Day column widths (px) the timeline can step through; 54/28/14/7 are the named zoom presets. */
export const DAY_WIDTH_STEPS = [4, 7, 10, 14, 20, 28, 36, 46, 54, 72];
export const DAY_WIDTH_MIN = DAY_WIDTH_STEPS[0];
export const DAY_WIDTH_MAX = DAY_WIDTH_STEPS[DAY_WIDTH_STEPS.length - 1];

export function zoomLevelForDayWidth(width: number): 'day' | 'week' | 'month' | 'quarter' {
  if (width >= 54) return 'day';
  if (width >= 28) return 'week';
  if (width >= 14) return 'month';
  return 'quarter';
}

/** Returns the adjacent step in DAY_WIDTH_STEPS (+1 widens, -1 narrows), clamped at the ends. */
export function getNextDayWidth(current: number, direction: 1 | -1): number {
  const narrower = DAY_WIDTH_STEPS.filter(w => w < current);
  const wider = DAY_WIDTH_STEPS.filter(w => w > current);
  return direction > 0 ? (wider[0] ?? current) : (narrower[narrower.length - 1] ?? current);
}

function readWorkspaceView(): WorkspaceView {
  try {
    return localStorage.getItem(STORAGE_KEY_WORKSPACE_VIEW) === 'kanban' ? 'kanban' : 'gantt';
  } catch {
    return 'gantt';
  }
}

type StoreGet = () => MilestoneStoreState;
type StoreSet = (partial: Partial<MilestoneStoreState>) => void;

/**
 * Writes a new milestone list the same way every mutation does: in simulation mode only the
 * local state changes; otherwise Yjs, the saved project list and the undo stack are updated too.
 */
function commitMilestones(
  get: StoreGet,
  set: StoreSet,
  newMilestones: Milestone[],
  extra: Partial<MilestoneStoreState> = {}
): void {
  const { milestones, simulationMode, currentProject, undoStack } = get();
  const bounds = calculateTimelineRange(newMilestones, currentProject?.targetLaunchDate);

  if (simulationMode) {
    set({
      ...extra,
      milestones: newMilestones,
      timelineStartStr: bounds.startDate,
      totalDays: bounds.totalDays
    });
    return;
  }

  ydoc.transact(() => {
    newMilestones.forEach(m => {
      yMilestonesMap.set(m.id, m);
    });
  });

  // Auto-save immediately to localStorage projects list
  const { projects } = get();
  if (currentProject) {
    const updatedCp = { ...currentProject, milestones: newMilestones, updatedAt: getTodayStr() };
    const updatedPj = projects.map(p => (p.id === currentProject.id ? updatedCp : p));
    try {
      localStorage.setItem(STORAGE_KEY_PROJECTS, JSON.stringify(updatedPj));
    } catch {}
    set({ currentProject: updatedCp, projects: updatedPj });
  }

  set({
    ...extra,
    milestones: newMilestones,
    timelineStartStr: bounds.startDate,
    totalDays: bounds.totalDays,
    undoStack: [...undoStack.slice(-20), milestones],
    redoStack: []
  });
}

async function pushConfigToSyncBridge(
  settings: IntegrationSettings,
  project?: ProjectData | null
): Promise<void> {
  try {
    const serverUrl = settings.syncNetwork?.serverUrl || getCurrentSyncUrl();
    const baseUrl = getSyncHttpBaseUrl(serverUrl);
    const token = settings.syncNetwork?.apiToken || getStoredSyncToken();
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (token) headers.Authorization = `Bearer ${token}`;

    await universalFetch(`${baseUrl}/api/integrations/config`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        github: { token: settings.github.token, repo: settings.github.repo },
        notion: { token: settings.notion.token, databaseId: settings.notion.databaseId },
        ...(useMilestoneStore.getState().userProfile?.nickname
          ? { currentUserName: useMilestoneStore.getState().userProfile!.nickname }
          : {}),
        ...(project
          ? { projectName: project.name, targetLaunchDate: project.targetLaunchDate }
          : {})
      })
    });
  } catch {
    // Bridge offline: ignore gracefully in local-only mode
  }
}

function readStorageWithLegacyFallback(key: string, legacyKey: string): string | null {
  const current = localStorage.getItem(key);
  if (current !== null) return current;
  const legacy = localStorage.getItem(legacyKey);
  if (legacy !== null) {
    localStorage.setItem(key, legacy);
  }
  return legacy;
}

const defaultIntegrationSettings: IntegrationSettings = {
  github: {
    enabled: false,
    token: '',
    repo: '',
    syncMode: 'issues',
    conflictPolicy: 'latest'
  },
  notion: {
    enabled: false,
    token: '',
    databaseId: ''
  },
  syncNetwork: {
    serverUrl: getCurrentSyncUrl(),
    apiToken: getStoredSyncToken(),
    autoSyncGitHub: false
  }
};

export const useMilestoneStore = create<MilestoneStoreState>((set, get) => ({
  currentView: 'profile_setup',
  workspaceView: readWorkspaceView(),
  userProfile: null,
  projects: [],
  currentProject: null,
  milestones: [],
  activeEditors: [],
  simulationMode: false,
  baselineMilestones: null,
  selectedId: null,
  hoveredId: null,
  dayWidth: 28,
  zoomLevel: 'week',
  timelineStartStr: getTodayStr(),
  totalDays: 60,
  cascadeInfo: {},
  notifications: [],
  activeBlockerTag: '블로커 발생',
  isSyncConnected: false,
  isIntegrationsModalOpen: false,
  isSyncingExternal: false,
  integrationSettings: defaultIntegrationSettings,
  githubPreviewResult: null,
  notionPreviewItems: [],
  notionPreviewResult: null,
  syncServerUrl: getCurrentSyncUrl(),
  searchQuery: '',
  filterOwner: 'all',
  filterFeature: 'all',
  filterTask: 'all',
  filterStatus: 'all',
  undoStack: [],
  redoStack: [],

  initApp: () => {
    // 1. Load User Profile from localStorage
    let savedProfile: UserProfile | null = null;
    try {
      const raw = readStorageWithLegacyFallback(STORAGE_KEY_PROFILE, 'horizon_user_profile_v2');
      if (raw) savedProfile = JSON.parse(raw);
    } catch {}

    // 2. Load Projects from localStorage
    let savedProjects: ProjectData[] = [];
    try {
      const rawP = readStorageWithLegacyFallback(STORAGE_KEY_PROJECTS, 'horizon_saved_projects_v2');
      if (rawP) savedProjects = JSON.parse(rawP);
    } catch {}

    // 3. Load Integration settings from localStorage
    let savedIntegrations: IntegrationSettings = defaultIntegrationSettings;
    try {
      const rawI = readStorageWithLegacyFallback(STORAGE_KEY_INTEGRATIONS, 'horizon_integrations_v1');
      if (rawI) savedIntegrations = { ...defaultIntegrationSettings, ...JSON.parse(rawI) };
    } catch {}

    if (savedProfile) {
      setCurrentUserProfile(savedProfile);
      initAwareness();

      set({
        userProfile: savedProfile,
        projects: savedProjects,
        integrationSettings: savedIntegrations,
        currentView: 'project_hub'
      });
    } else {
      set({
        currentView: 'profile_setup',
        projects: savedProjects,
        integrationSettings: savedIntegrations
      });
    }

    // Subscribe to Yjs changes
    yMilestonesMap.observe(() => {
      const { currentProject } = get();
      if (!currentProject) return;

      const arr = Array.from(yMilestonesMap.values());
      if (arr.length > 0) {
        arr.sort((a, b) => {
          const numA = parseInt(a.id.replace(/\D/g, ''), 10) || 0;
          const numB = parseInt(b.id.replace(/\D/g, ''), 10) || 0;
          return numA - numB;
        });

        const bounds = calculateTimelineRange(arr, currentProject.targetLaunchDate);
        set({
          milestones: arr,
          timelineStartStr: bounds.startDate,
          totalDays: bounds.totalDays
        });
      }
    });

    // Subscribe to Awareness presence
    onAwarenessChange(() => {
      set({ activeEditors: getActiveEditors() });
    });

    // Members holding plan files publish changes when they come back to the app
    window.addEventListener('focus', () => {
      void get().refreshPlanDocs();
    });

    // Subscribe to Sync connection status
    onSyncStatusChange((status) => {
      set({ isSyncConnected: status === 'connected' });
      if (status === 'connected') {
        const { integrationSettings, currentProject } = get();
        if (
          integrationSettings.github.token ||
          integrationSettings.github.repo ||
          integrationSettings.notion.token ||
          integrationSettings.notion.databaseId
        ) {
          void pushConfigToSyncBridge(integrationSettings, currentProject);
        }
      }
    });
  },

  saveProfile: (nickname: string, role: string, color: string) => {
    const newProfile: UserProfile = {
      id: 'u-' + Date.now(),
      nickname: nickname.trim(),
      role: role.trim(),
      color,
      createdAt: new Date().toISOString()
    };

    localStorage.setItem(STORAGE_KEY_PROFILE, JSON.stringify(newProfile));
    setCurrentUserProfile(newProfile);
    initAwareness();

    const { projects } = get();

    set({
      userProfile: newProfile,
      projects,
      currentView: 'project_hub'
    });
    void pushConfigToSyncBridge(get().integrationSettings, get().currentProject);
  },

  updateProfile: (partial: Partial<UserProfile>) => {
    const { userProfile } = get();
    if (!userProfile) return;

    const updated = { ...userProfile, ...partial };
    localStorage.setItem(STORAGE_KEY_PROFILE, JSON.stringify(updated));
    setCurrentUserProfile(updated);
    set({ userProfile: updated });
  },

  logout: () => {
    try {
      localStorage.removeItem(STORAGE_KEY_PROFILE);
    } catch {}
    set({
      userProfile: null,
      currentProject: null,
      currentView: 'profile_setup',
      selectedId: null
    });
  },

  createProject: (name, targetDate, description, templateType) => {
    const { userProfile, projects } = get();
    const userName = userProfile?.nickname || '나';

    let newProj: ProjectData;
    if (templateType === 'software') {
      newProj = createSoftwareDevTemplate(userName);
      newProj.name = name.trim() || newProj.name;
      if (targetDate) newProj.targetLaunchDate = targetDate;
      if (description) newProj.description = description;
    } else if (templateType === 'marketing') {
      newProj = createMarketingTemplate(userName);
      newProj.name = name.trim() || newProj.name;
      if (targetDate) newProj.targetLaunchDate = targetDate;
      if (description) newProj.description = description;
    } else {
      newProj = createBlankProject(name, targetDate, userName);
      if (description) newProj.description = description;
    }

    const updatedProjects = [newProj, ...projects];
    localStorage.setItem(STORAGE_KEY_PROJECTS, JSON.stringify(updatedProjects));

    set({ projects: updatedProjects });
    get().selectProject(newProj.id);
  },

  selectProject: (projectId: string) => {
    const { projects } = get();
    const target = projects.find(p => p.id === projectId);
    if (!target) return;

    // Load project milestones into Yjs CRDT
    ydoc.transact(() => {
      yMilestonesMap.clear();
      target.milestones.forEach(m => {
        yMilestonesMap.set(m.id, m);
      });
    });

    const bounds = calculateTimelineRange(target.milestones, target.targetLaunchDate);

    set({
      currentProject: target,
      milestones: target.milestones,
      timelineStartStr: bounds.startDate,
      totalDays: bounds.totalDays,
      currentView: 'workspace',
      simulationMode: false,
      baselineMilestones: null,
      selectedId: null,
      cascadeInfo: {},
      undoStack: [],
      redoStack: []
    });

    void get().refreshPlanDocs();
  },

  deleteProject: (projectId: string) => {
    const { projects, currentProject } = get();
    const filtered = projects.filter(p => p.id !== projectId);
    localStorage.setItem(STORAGE_KEY_PROJECTS, JSON.stringify(filtered));

    if (currentProject?.id === projectId) {
      set({
        projects: filtered,
        currentProject: null,
        currentView: 'project_hub'
      });
    } else {
      set({ projects: filtered });
    }
  },

  updateProjectMeta: (partial: Partial<ProjectData>) => {
    const { currentProject, projects, milestones } = get();
    if (!currentProject) return;

    const updated = {
      ...currentProject,
      ...partial,
      milestones,
      updatedAt: getTodayStr()
    };

    const updatedProjects = projects.map(p => (p.id === currentProject.id ? updated : p));
    localStorage.setItem(STORAGE_KEY_PROJECTS, JSON.stringify(updatedProjects));

    const bounds = calculateTimelineRange(milestones, updated.targetLaunchDate);

    set({
      currentProject: updated,
      projects: updatedProjects,
      timelineStartStr: bounds.startDate,
      totalDays: bounds.totalDays
    });
  },

  returnToHub: () => {
    // Save current workspace state into projects list before returning
    const { currentProject, milestones, projects } = get();
    if (currentProject) {
      const updated = {
        ...currentProject,
        milestones,
        updatedAt: getTodayStr()
      };
      const updatedProjects = projects.map(p => (p.id === currentProject.id ? updated : p));
      localStorage.setItem(STORAGE_KEY_PROJECTS, JSON.stringify(updatedProjects));
      set({ projects: updatedProjects });
    }

    setActiveEditingMilestone(null);
    set({
      currentView: 'project_hub',
      currentProject: null,
      selectedId: null,
      simulationMode: false,
      cascadeInfo: {}
    });
  },

  exportProjectFile: async () => {
    const { currentProject, milestones } = get();
    if (!currentProject) return;

    const dataToExport: ProjectData = {
      ...currentProject,
      milestones,
      updatedAt: getTodayStr()
    };

    const jsonStr = JSON.stringify(dataToExport, null, 2);
    const defaultFilename = `${currentProject.name.replace(/\s+/g, '_')}_${getTodayStr()}.gantt`;

    if (typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window) {
      try {
        const { save } = await import('@tauri-apps/plugin-dialog');
        const { writeTextFile } = await import('@tauri-apps/plugin-fs');
        const filePath = await save({
          defaultPath: defaultFilename,
          filters: [
            { name: 'Hotaru Gantt Project', extensions: ['gantt', 'json'] }
          ]
        });
        if (filePath) {
          await writeTextFile(filePath, jsonStr);
        }
        return;
      } catch (err) {
        console.error('Tauri native export failed, falling back to browser download:', err);
      }
    }

    const blob = new Blob([jsonStr], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = defaultFilename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  },

  importProjectFile: (jsonText: string) => {
    try {
      const parsed = JSON.parse(jsonText) as ProjectData;
      if (!parsed.name || !Array.isArray(parsed.milestones)) {
        return false;
      }
      parsed.id = 'proj-' + Date.now();
      parsed.updatedAt = getTodayStr();

      const { projects } = get();
      const updatedProjects = [parsed, ...projects];
      localStorage.setItem(STORAGE_KEY_PROJECTS, JSON.stringify(updatedProjects));

      set({ projects: updatedProjects });
      get().selectProject(parsed.id);
      return true;
    } catch {
      return false;
    }
  },

  addTeamMember: (member: TeamMember) => {
    const { currentProject } = get();
    if (!currentProject) return;

    if (currentProject.members.some(m => m.name === member.name)) return;
    const newMembers = [...currentProject.members, member];
    get().updateProjectMeta({ members: newMembers });
  },

  updateTeamMember: (oldName: string, updated: TeamMember) => {
    const { currentProject, milestones } = get();
    if (!currentProject) return;

    const newMembers = currentProject.members.map(m => (m.name === oldName ? updated : m));
    // also update milestones owned by oldName if name changed
    const newMilestones = milestones.map(m => (m.owner === oldName ? { ...m, owner: updated.name } : m));

    get().updateProjectMeta({ members: newMembers, milestones: newMilestones });
    set({ milestones: newMilestones });
  },

  deleteTeamMember: (name: string) => {
    const { currentProject } = get();
    if (!currentProject) return;

    const newMembers = currentProject.members.filter(m => m.name !== name);
    get().updateProjectMeta({ members: newMembers });
  },

  openDrawer: (id: string) => {
    setActiveEditingMilestone(id);
    set({ selectedId: id });
  },

  closeDrawer: () => {
    setActiveEditingMilestone(null);
    set({ selectedId: null });
  },

  setHoveredMilestone: (id: string | null) => {
    set({ hoveredId: id });
  },

  setZoomLevel: (level: 'day' | 'week' | 'month' | 'quarter') => {
    const widthMap = {
      day: 54,
      week: 28,
      month: 14,
      quarter: 7
    };
    set({
      zoomLevel: level,
      dayWidth: widthMap[level]
    });
  },

  setDayWidth: (width: number) => {
    const clamped = Math.min(DAY_WIDTH_MAX, Math.max(DAY_WIDTH_MIN, Math.round(width)));
    set({ dayWidth: clamped, zoomLevel: zoomLevelForDayWidth(clamped) });
  },

  stepDayWidth: (direction: 1 | -1) => {
    const nextWidth = getNextDayWidth(get().dayWidth, direction);
    set({ dayWidth: nextWidth, zoomLevel: zoomLevelForDayWidth(nextWidth) });
  },

  setWorkspaceView: (view: WorkspaceView) => {
    try {
      localStorage.setItem(STORAGE_KEY_WORKSPACE_VIEW, view);
    } catch {}
    set({ workspaceView: view });
  },

  setActiveBlockerTag: (tag: BlockerTag) => {
    set({ activeBlockerTag: tag });
  },

  clearCascade: () => {
    set({ cascadeInfo: {} });
  },

  setSearchQuery: (query: string) => {
    set({ searchQuery: query });
  },

  setFilterOwner: (owner: string | 'all') => {
    set({ filterOwner: owner });
  },

  setFilterFeature: (feature: string | 'all') => {
    set({ filterFeature: feature });
  },

  setFilterTask: (task: string | 'all') => {
    set({ filterTask: task });
  },

  setFilterStatus: (status: string | 'all') => {
    set({ filterStatus: status });
  },

  resetFilters: () => {
    set({ searchQuery: '', filterOwner: 'all', filterFeature: 'all', filterTask: 'all', filterStatus: 'all' });
  },

  undo: () => {
    const { undoStack, milestones, redoStack, currentProject } = get();
    if (undoStack.length === 0) return;

    const prevMilestones = undoStack[undoStack.length - 1];
    const newUndo = undoStack.slice(0, -1);
    const newRedo = [milestones, ...redoStack];

    ydoc.transact(() => {
      yMilestonesMap.clear();
      prevMilestones.forEach(m => yMilestonesMap.set(m.id, m));
    });

    const bounds = calculateTimelineRange(prevMilestones, currentProject?.targetLaunchDate);

    set({
      milestones: prevMilestones,
      undoStack: newUndo,
      redoStack: newRedo,
      cascadeInfo: {},
      timelineStartStr: bounds.startDate,
      totalDays: bounds.totalDays
    });
  },

  redo: () => {
    const { redoStack, milestones, undoStack, currentProject } = get();
    if (redoStack.length === 0) return;

    const nextMilestones = redoStack[0];
    const newRedo = redoStack.slice(1);
    const newUndo = [...undoStack, milestones];

    ydoc.transact(() => {
      yMilestonesMap.clear();
      nextMilestones.forEach(m => yMilestonesMap.set(m.id, m));
    });

    const bounds = calculateTimelineRange(nextMilestones, currentProject?.targetLaunchDate);

    set({
      milestones: nextMilestones,
      undoStack: newUndo,
      redoStack: newRedo,
      cascadeInfo: {},
      timelineStartStr: bounds.startDate,
      totalDays: bounds.totalDays
    });
  },

  updateMilestone: (id: string, partial: Partial<Milestone>, triggerCascade = false) => {
    const { milestones } = get();
    const target = milestones.find(m => m.id === id);
    if (!target) return;

    const preDates: Record<string, { startDate: string; endDate: string }> = {};
    milestones.forEach(m => {
      preDates[m.id] = { startDate: m.startDate, endDate: m.endDate };
    });

    const updated = { ...target, ...partial, updatedAt: new Date().toISOString() };
    const newMilestones = milestones.map(m => (m.id === id ? updated : m));

    let cascadeResult: Record<string, CascadeResult> = {};
    if (triggerCascade) {
      cascadeResult = propagateCascade(newMilestones, [id], preDates);
    }

    commitMilestones(get, set, newMilestones, {
      cascadeInfo: { ...get().cascadeInfo, ...cascadeResult }
    });

    if (triggerCascade && Object.keys(cascadeResult).length > 0) {
      const affectedNames = Object.keys(cascadeResult)
        .map(cid => {
          const item = newMilestones.find(m => m.id === cid);
          return `${item?.title || cid}(+${cascadeResult[cid].delta}일)`;
        })
        .join(', ');

      get().addNotification({
        type: 'cascade',
        milestoneId: Object.keys(cascadeResult)[0],
        title: `연쇄 지연 감지 · ${Object.keys(cascadeResult).length}개 마일스톤 영향`,
        body: `'${updated.title}' 일정 변경으로 후행 작업이 밀렸습니다: ${affectedNames}`
      });
    }
  },

  addMilestone: (m: Milestone, predId?: string) => {
    const { milestones, simulationMode, currentProject, undoStack } = get();
    const newMilestones = [...milestones, m];

    const preDates: Record<string, { startDate: string; endDate: string }> = {};
    milestones.forEach(item => {
      preDates[item.id] = { startDate: item.startDate, endDate: item.endDate };
    });

    if (predId) {
      propagateCascade(newMilestones, [predId], preDates);
    }

    const bounds = calculateTimelineRange(newMilestones, currentProject?.targetLaunchDate);

    if (simulationMode) {
      set({
        milestones: newMilestones,
        timelineStartStr: bounds.startDate,
        totalDays: bounds.totalDays
      });
    } else {
      ydoc.transact(() => {
        newMilestones.forEach(item => {
          yMilestonesMap.set(item.id, item);
        });
      });

      const { currentProject: cp, projects: pj } = get();
      if (cp) {
        const updatedCp = { ...cp, milestones: newMilestones, updatedAt: getTodayStr() };
        const updatedPj = pj.map(p => (p.id === cp.id ? updatedCp : p));
        try {
          localStorage.setItem(STORAGE_KEY_PROJECTS, JSON.stringify(updatedPj));
        } catch {}
        set({ currentProject: updatedCp, projects: updatedPj });
      }

      set({
        milestones: newMilestones,
        timelineStartStr: bounds.startDate,
        totalDays: bounds.totalDays,
        undoStack: [...undoStack.slice(-20), milestones],
        redoStack: []
      });
    }
  },

  moveMilestoneOnBoard: (id: string, toStage: MilestoneStage, beforeId: string | null) => {
    const next = planBoardMove(get().milestones, id, toStage, beforeId);
    if (!next) return;
    commitMilestones(get, set, next);
  },

  deleteMilestone: (id: string) => {
    const { milestones, simulationMode, currentProject, undoStack, integrationSettings } = get();
    const targetToDelete = milestones.find(m => m.id === id);
    const filtered = milestones
      .filter(m => m.id !== id)
      .map(m => ({
        ...m,
        predecessors: m.predecessors.filter(pId => pId !== id)
      }));

    const bounds = calculateTimelineRange(filtered, currentProject?.targetLaunchDate);

    if (simulationMode) {
      set({
        milestones: filtered,
        selectedId: null,
        timelineStartStr: bounds.startDate,
        totalDays: bounds.totalDays
      });
    } else {
      ydoc.transact(() => {
        yMilestonesMap.delete(id);
        filtered.forEach(m => {
          yMilestonesMap.set(m.id, m);
        });
      });

      const { currentProject: cp, projects: pj } = get();
      if (cp) {
        const updatedCp = { ...cp, milestones: filtered, updatedAt: getTodayStr() };
        const updatedPj = pj.map(p => (p.id === cp.id ? updatedCp : p));
        try {
          localStorage.setItem(STORAGE_KEY_PROJECTS, JSON.stringify(updatedPj));
        } catch {}
        set({ currentProject: updatedCp, projects: updatedPj });
      }

      set({
        milestones: filtered,
        selectedId: null,
        timelineStartStr: bounds.startDate,
        totalDays: bounds.totalDays,
        undoStack: [...undoStack.slice(-20), milestones],
        redoStack: []
      });

      if (
        targetToDelete?.githubIssueNumber &&
        integrationSettings.github.enabled &&
        integrationSettings.github.token &&
        integrationSettings.github.repo
      ) {
        closeGitHubIssue(
          integrationSettings.github.token,
          integrationSettings.github.repo,
          targetToDelete.githubIssueNumber
        ).catch(() => {});
      }
    }
    setActiveEditingMilestone(null);
  },

  applyDragPreview: (milestones: Milestone[], cascadeInfo: Record<string, CascadeResult>) => {
    const { currentProject } = get();
    const bounds = calculateTimelineRange(milestones, currentProject?.targetLaunchDate);
    set({
      milestones,
      cascadeInfo,
      timelineStartStr: bounds.startDate,
      totalDays: bounds.totalDays
    });
  },

  commitDrag: (milestoneId: string, deltaDays: number, before: Milestone[]) => {
    const { milestones, simulationMode, cascadeInfo, undoStack } = get();
    const nowIso = new Date().toISOString();
    const stampedMilestones = milestones.map(m =>
      m.id === milestoneId || cascadeInfo[m.id] ? { ...m, updatedAt: nowIso } : m
    );
    if (!simulationMode) {
      ydoc.transact(() => {
        stampedMilestones.forEach(m => {
          yMilestonesMap.set(m.id, m);
        });
      });

      const { currentProject: cp, projects: pj } = get();
      if (cp) {
        const updatedCp = { ...cp, milestones: stampedMilestones, updatedAt: getTodayStr() };
        const updatedPj = pj.map(p => (p.id === cp.id ? updatedCp : p));
        try {
          localStorage.setItem(STORAGE_KEY_PROJECTS, JSON.stringify(updatedPj));
        } catch {}
        set({ currentProject: updatedCp, projects: updatedPj });
      }

      // `milestones` already holds the drag preview, so the undo entry must be the pre-drag state
      set({
        milestones: stampedMilestones,
        undoStack: [...undoStack.slice(-20), before],
        redoStack: []
      });
    }

    const m = milestones.find(item => item.id === milestoneId);
    const cascadedIds = Object.keys(cascadeInfo);
    if (cascadedIds.length > 0 && m) {
      const names = cascadedIds
        .map(cid => {
          const succ = milestones.find(item => item.id === cid);
          return `${succ?.title || cid}(+${cascadeInfo[cid].delta}일)`;
        })
        .join(', ');

      get().addNotification({
        type: 'cascade',
        milestoneId: cascadedIds[0],
        title: `연쇄 지연 감지 · ${cascadedIds.length}개 마일스톤 영향`,
        body: `'${m.title}' 드래그 일정 변경으로 후행 작업이 자동 조정되었습니다: ${names}`
      });
    }
  },

  toggleSimulation: (enabled: boolean) => {
    const { milestones, baselineMilestones } = get();
    if (enabled) {
      set({
        simulationMode: true,
        baselineMilestones: JSON.parse(JSON.stringify(milestones))
      });
    } else {
      if (baselineMilestones) {
        set({
          simulationMode: false,
          milestones: JSON.parse(JSON.stringify(baselineMilestones)),
          baselineMilestones: null,
          cascadeInfo: {}
        });
      } else {
        set({ simulationMode: false });
      }
    }
  },

  applySimulation: () => {
    const { milestones, currentProject, projects } = get();
    ydoc.transact(() => {
      milestones.forEach(m => {
        yMilestonesMap.set(m.id, m);
      });
    });

    if (currentProject) {
      const updatedCp = { ...currentProject, milestones, updatedAt: getTodayStr() };
      const updatedPj = projects.map(p => (p.id === currentProject.id ? updatedCp : p));
      try {
        localStorage.setItem(STORAGE_KEY_PROJECTS, JSON.stringify(updatedPj));
      } catch {}
      set({ currentProject: updatedCp, projects: updatedPj });
    }

    set({
      simulationMode: false,
      baselineMilestones: null
    });
    get().addNotification({
      type: 'info',
      title: '시뮬레이션 일정 확정',
      body: '조정된 마일스톤 일정이 프로젝트 원본 데이터에 성공적으로 반영되었습니다.'
    });
  },

  revertSimulation: () => {
    const { baselineMilestones } = get();
    if (baselineMilestones) {
      set({
        milestones: JSON.parse(JSON.stringify(baselineMilestones)),
        cascadeInfo: {}
      });
    }
  },

  addPredecessor: (targetId: string, predId: string) => {
    const { milestones } = get();
    const target = milestones.find(m => m.id === targetId);
    if (!target || target.predecessors.includes(predId)) return;

    const updatedPreds = [...target.predecessors, predId];
    get().updateMilestone(targetId, { predecessors: updatedPreds }, true);
  },

  removePredecessor: (targetId: string, predId: string) => {
    const { milestones } = get();
    const target = milestones.find(m => m.id === targetId);
    if (!target) return;

    const updatedPreds = target.predecessors.filter(p => p !== predId);
    get().updateMilestone(targetId, { predecessors: updatedPreds }, false);
  },

  addSubtask: (milestoneId: string, title: string) => {
    const { milestones } = get();
    const target = milestones.find(m => m.id === milestoneId);
    if (!target) return;

    const newSubtask: Subtask = {
      id: 't-' + Date.now(),
      title,
      done: false
    };
    get().updateMilestone(milestoneId, { subtasks: [...target.subtasks, newSubtask] });
  },

  toggleSubtask: (milestoneId: string, subtaskId: string, done: boolean) => {
    const { milestones } = get();
    const target = milestones.find(m => m.id === milestoneId);
    if (!target) return;

    const updated = target.subtasks.map(t => (t.id === subtaskId ? { ...t, done } : t));
    get().updateMilestone(milestoneId, { subtasks: updated });
  },

  deleteSubtask: (milestoneId: string, subtaskId: string) => {
    const { milestones } = get();
    const target = milestones.find(m => m.id === milestoneId);
    if (!target) return;

    const updated = target.subtasks.filter(t => t.id !== subtaskId);
    get().updateMilestone(milestoneId, { subtasks: updated });
  },

  addBlocker: (milestoneId: string, blockerData) => {
    const { milestones, activeBlockerTag, userProfile } = get();
    const target = milestones.find(m => m.id === milestoneId);
    if (!target) return;

    const now = new Date();
    const timeStr = `방금 (${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')})`;

    const newBlocker: Blocker = {
      id: 'b-' + Date.now(),
      tag: blockerData.tag,
      category: blockerData.category,
      mention: blockerData.mention,
      author: blockerData.author || userProfile?.nickname || '나',
      message: blockerData.message,
      createdAt: timeStr,
      resolved: false
    };

    const newStatus = blockerData.tag === '블로커 발생' && target.status === 'on_track' ? 'at_risk' : target.status;

    get().updateMilestone(milestoneId, {
      blockers: [newBlocker, ...target.blockers],
      status: newStatus
    });

    if (blockerData.tag === '블로커 발생') {
      get().addNotification({
        type: 'blocker',
        milestoneId,
        title: `블로커 등록 · ${target.title}`,
        body: `@${blockerData.mention} 멘션 (${blockerData.category}): ${blockerData.message}`
      });
    }
  },

  resolveBlocker: (milestoneId: string, blockerId: string) => {
    const { milestones } = get();
    const target = milestones.find(m => m.id === milestoneId);
    if (!target) return;

    const updatedBlockers = target.blockers.map(b => (b.id === blockerId ? { ...b, resolved: true } : b));
    const unresolvedCount = updatedBlockers.filter(b => b.tag === '블로커 발생' && !b.resolved).length;
    const newStatus = unresolvedCount === 0 && target.status === 'at_risk' ? 'on_track' : target.status;

    get().updateMilestone(milestoneId, {
      blockers: updatedBlockers,
      status: newStatus
    });

    get().addNotification({
      type: 'info',
      milestoneId,
      title: `블로커 해결 · ${target.title}`,
      body: '보고된 이슈/블로커가 성공적으로 해결 완료 처리되었습니다.'
    });
  },

  deleteBlocker: (milestoneId: string, blockerId: string) => {
    const target = get().milestones.find(m => m.id === milestoneId);
    if (!target || !target.blockers.some(b => b.id === blockerId && b.resolved)) return;

    get().updateMilestone(milestoneId, {
      blockers: target.blockers.filter(b => b.id !== blockerId)
    });
  },

  addNotification: (item) => {
    const now = new Date();
    const hh = String(now.getHours()).padStart(2, '0');
    const mm = String(now.getMinutes()).padStart(2, '0');
    const newNotif: NotificationItem = {
      ...item,
      id: 'n-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6),
      time: `방금 (${hh}:${mm})`,
      read: false
    };
    set(state => ({
      notifications: [newNotif, ...state.notifications]
    }));
  },

  markNotificationsAsRead: () => {
    set(state => ({
      notifications: state.notifications.map(n => ({ ...n, read: true }))
    }));
  },

  // External Integrations Actions
  openIntegrationsModal: () => set({ isIntegrationsModalOpen: true }),
  closeIntegrationsModal: () => set({ isIntegrationsModalOpen: false }),

  saveIntegrationSettings: (settings: IntegrationSettings) => {
    localStorage.setItem(STORAGE_KEY_INTEGRATIONS, JSON.stringify(settings));
    set({ integrationSettings: settings });
    void pushConfigToSyncBridge(settings, get().currentProject);
  },

  disconnectGitHub: () => {
    const { integrationSettings, currentProject } = get();
    const updated: IntegrationSettings = {
      ...integrationSettings,
      github: {
        enabled: false,
        token: '',
        repo: '',
        authenticatedUser: undefined,
        syncMode: 'issues',
        conflictPolicy: integrationSettings.github.conflictPolicy || 'latest',
        lastSyncedAt: undefined
      }
    };
    localStorage.setItem(STORAGE_KEY_INTEGRATIONS, JSON.stringify(updated));
    set({ integrationSettings: updated, githubPreviewResult: null });
    void pushConfigToSyncBridge(updated, currentProject);
  },

  disconnectNotion: () => {
    const { integrationSettings, currentProject } = get();
    const updated: IntegrationSettings = {
      ...integrationSettings,
      notion: {
        enabled: false,
        token: '',
        databaseId: '',
        lastSyncedAt: undefined
      }
    };
    localStorage.setItem(STORAGE_KEY_INTEGRATIONS, JSON.stringify(updated));
    set({ integrationSettings: updated, notionPreviewItems: [], notionPreviewResult: null });
    void pushConfigToSyncBridge(updated, currentProject);
  },

  unlinkMilestoneIntegration: (milestoneId: string, target: 'github' | 'notion') => {
    if (target === 'github') {
      get().updateMilestone(milestoneId, {
        githubIssueNumber: undefined,
        githubIssueUrl: undefined,
        githubAssignee: undefined,
        githubUpdatedAt: undefined,
        githubSyncedHash: undefined
      });
    } else {
      get().updateMilestone(milestoneId, {
        notionPageId: undefined,
        notionPageUrl: undefined,
        notionLastEditedTime: undefined,
        notionSyncedHash: undefined
      });
    }
  },

  setSyncServerUrl: (url: string, apiToken?: string) => {
    const normalized = reconnectSyncServer(url, apiToken);
    const { integrationSettings, currentProject } = get();
    const updatedSettings: IntegrationSettings = {
      ...integrationSettings,
      syncNetwork: {
        ...integrationSettings.syncNetwork,
        serverUrl: normalized,
        apiToken: apiToken !== undefined ? apiToken.trim() : integrationSettings.syncNetwork?.apiToken || '',
        autoSyncGitHub: integrationSettings.syncNetwork?.autoSyncGitHub ?? false
      }
    };
    localStorage.setItem(STORAGE_KEY_INTEGRATIONS, JSON.stringify(updatedSettings));
    set({ syncServerUrl: normalized, integrationSettings: updatedSettings });
    void pushConfigToSyncBridge(updatedSettings, currentProject);
  },

  clearGitHubPreview: () => {
    set({ githubPreviewResult: null });
  },

  clearNotionPreview: () => {
    set({ notionPreviewItems: [], notionPreviewResult: null });
  },

  previewGitHubSync: async () => {
    const { integrationSettings, milestones, userProfile } = get();
    if (!integrationSettings.github.token || !integrationSettings.github.repo) {
      return { success: false, message: 'GitHub 토큰 및 저장소를 먼저 설정해주세요.' };
    }
    set({ isSyncingExternal: true });
    try {
      const result = await previewGitHubChanges(
        integrationSettings.github.token,
        integrationSettings.github.repo,
        [...milestones],
        userProfile?.nickname || '나',
        integrationSettings.github.conflictPolicy || 'latest'
      );
      const updatedSettings: IntegrationSettings = result.authenticatedUser?.login
        ? {
            ...integrationSettings,
            github: {
              ...integrationSettings.github,
              authenticatedUser: result.authenticatedUser.login
            }
          }
        : integrationSettings;
      if (result.authenticatedUser?.login) {
        localStorage.setItem(STORAGE_KEY_INTEGRATIONS, JSON.stringify(updatedSettings));
      }
      set({ githubPreviewResult: result, integrationSettings: updatedSettings });
      const { pullCount, pushCount, conflictCount } = result.summary;
      const message =
        pullCount === 0 && pushCount === 0
          ? '변경 사항 없음 (최신 상태)'
          : `가져오기 ${pullCount}건 · 올리기 ${pushCount}건${conflictCount > 0 ? ` · 충돌 ${conflictCount}건` : ''}`;
      return { success: true, message, result };
    } catch (err: any) {
      return { success: false, message: err?.message || 'GitHub 변경 확인 실패' };
    } finally {
      set({ isSyncingExternal: false });
    }
  },

  applyGitHubPull: async (selectedIds: string[]) => {
    const { githubPreviewResult, milestones, currentProject, projects, integrationSettings } = get();
    if (!githubPreviewResult) {
      return { success: false, message: '먼저 변경 사항을 확인해주세요.' };
    }
    const selectedSet = new Set(selectedIds);
    const chosen = githubPreviewResult.pullItems.filter(item => selectedSet.has(item.id));
    if (chosen.length === 0) {
      return { success: false, message: '가져올 항목을 선택해주세요.' };
    }
    const applied = applyValidatedGitHubPull(chosen, milestones);
    ydoc.transact(() => {
      yMilestonesMap.clear();
      applied.milestones.forEach(m => yMilestonesMap.set(m.id, m));
    });
    const updatedSettings: IntegrationSettings = {
      ...integrationSettings,
      github: { ...integrationSettings.github, lastSyncedAt: new Date().toISOString() }
    };
    localStorage.setItem(STORAGE_KEY_INTEGRATIONS, JSON.stringify(updatedSettings));

    if (currentProject) {
      const bounds = calculateTimelineRange(applied.milestones, currentProject.targetLaunchDate);
      const updatedProj = { ...currentProject, milestones: applied.milestones, updatedAt: getTodayStr() };
      const updatedProjects = projects.map(p => (p.id === currentProject.id ? updatedProj : p));
      localStorage.setItem(STORAGE_KEY_PROJECTS, JSON.stringify(updatedProjects));
      set({
        milestones: applied.milestones,
        currentProject: updatedProj,
        projects: updatedProjects,
        timelineStartStr: bounds.startDate,
        totalDays: bounds.totalDays,
        integrationSettings: updatedSettings,
        githubPreviewResult: null
      });
    } else {
      set({ milestones: applied.milestones, integrationSettings: updatedSettings, githubPreviewResult: null });
    }

    return { success: true, message: `GitHub에서 ${applied.appliedCount}건 가져오기 완료` };
  },

  applyGitHubPush: async (selectedIds: string[]) => {
    const { integrationSettings, milestones, currentProject, projects } = get();
    if (!integrationSettings.github.token || !integrationSettings.github.repo) {
      return { success: false, message: 'GitHub 토큰 및 저장소를 먼저 설정해주세요.' };
    }
    if (selectedIds.length === 0) {
      return { success: false, message: '올릴 항목을 선택해주세요.' };
    }
    set({ isSyncingExternal: true });
    try {
      const res = await publishSelectedToGitHub(
        integrationSettings.github.token,
        integrationSettings.github.repo,
        [...milestones],
        selectedIds
      );
      ydoc.transact(() => {
        yMilestonesMap.clear();
        res.milestones.forEach(m => yMilestonesMap.set(m.id, m));
      });
      const updatedSettings: IntegrationSettings = {
        ...integrationSettings,
        github: {
          ...integrationSettings.github,
          authenticatedUser: res.authenticatedUser?.login || integrationSettings.github.authenticatedUser,
          lastSyncedAt: new Date().toISOString()
        }
      };
      localStorage.setItem(STORAGE_KEY_INTEGRATIONS, JSON.stringify(updatedSettings));
      if (currentProject) {
        const updatedProj = { ...currentProject, milestones: res.milestones, updatedAt: getTodayStr() };
        const updatedProjects = projects.map(p => (p.id === currentProject.id ? updatedProj : p));
        localStorage.setItem(STORAGE_KEY_PROJECTS, JSON.stringify(updatedProjects));
        set({
          milestones: res.milestones,
          currentProject: updatedProj,
          projects: updatedProjects,
          integrationSettings: updatedSettings,
          githubPreviewResult: null
        });
      } else {
        set({ milestones: res.milestones, integrationSettings: updatedSettings, githubPreviewResult: null });
      }
      return { success: true, message: `GitHub에 ${res.pushedCount}건 올리기 완료` };
    } catch (err: any) {
      return { success: false, message: err?.message || 'GitHub 올리기 실패' };
    } finally {
      set({ isSyncingExternal: false });
    }
  },

  syncGitHub: async () => {
    const { integrationSettings, milestones, userProfile, currentProject, projects } = get();
    if (!integrationSettings.github.token || !integrationSettings.github.repo) {
      return { success: false, message: 'GitHub 토큰 및 저장소(owner/repo)를 먼저 설정해주세요.' };
    }
    set({ isSyncingExternal: true });
    try {
      const res = await runGitHubBidirectionalSync(
        integrationSettings.github.token,
        integrationSettings.github.repo,
        [...milestones],
        userProfile?.nickname || '나',
        integrationSettings.github.conflictPolicy || 'latest',
        true
      );

      ydoc.transact(() => {
        yMilestonesMap.clear();
        res.mergedMilestones.forEach(m => yMilestonesMap.set(m.id, m));
      });

      const updatedSettings = {
        ...integrationSettings,
        github: {
          ...integrationSettings.github,
          lastSyncedAt: new Date().toISOString()
        }
      };
      localStorage.setItem(STORAGE_KEY_INTEGRATIONS, JSON.stringify(updatedSettings));

      if (currentProject) {
        const bounds = calculateTimelineRange(res.mergedMilestones, currentProject.targetLaunchDate);
        const updatedProj = { ...currentProject, milestones: res.mergedMilestones, updatedAt: getTodayStr() };
        const updatedProjects = projects.map(p => (p.id === currentProject.id ? updatedProj : p));
        localStorage.setItem(STORAGE_KEY_PROJECTS, JSON.stringify(updatedProjects));
        set({
          milestones: res.mergedMilestones,
          currentProject: updatedProj,
          projects: updatedProjects,
          timelineStartStr: bounds.startDate,
          totalDays: bounds.totalDays,
          integrationSettings: updatedSettings
        });
      } else {
        set({
          milestones: res.mergedMilestones,
          integrationSettings: updatedSettings
        });
      }

      get().addNotification({
        type: 'info',
        title: 'GitHub 양방향 동기화 완료',
        body: `신규 ${res.importedCount}건, 업데이트 ${res.updatedCount}건, Push ${res.pushedCount}건 (충돌 ${res.conflictsCount}건)`
      });

      return {
        success: true,
        message: `GitHub 양방향 동기화 성공: +${res.importedCount} 신규, ${res.updatedCount} 업데이트, ${res.pushedCount} Push`
      };
    } catch (err: any) {
      return {
        success: false,
        message: err?.message || 'GitHub 동기화 중 오류가 발생했습니다.'
      };
    } finally {
      set({ isSyncingExternal: false });
    }
  },

  previewNotionSync: async () => {
    const { integrationSettings, milestones, userProfile } = get();
    if (!integrationSettings.notion.token || !integrationSettings.notion.databaseId) {
      return { success: false, message: 'Notion 토큰 및 데이터베이스 ID를 먼저 설정해주세요.' };
    }
    set({ isSyncingExternal: true });
    try {
      const result = await previewNotionPull(
        integrationSettings.notion.token,
        integrationSettings.notion.databaseId,
        [...milestones],
        userProfile?.nickname || '나',
        integrationSettings.github.conflictPolicy || 'latest'
      );
      set({
        notionPreviewItems: result.items,
        notionPreviewResult: result
      });
      return {
        success: true,
        message: `Notion 검증 완료: 신규 ${result.summary.create}, 수정 ${result.summary.update}, 충돌 ${result.summary.conflict}, 오류 ${result.summary.errorCount}`,
        result
      };
    } catch (err: any) {
      return {
        success: false,
        message: err?.message || 'Notion 변경사항 조회 중 오류가 발생했습니다.'
      };
    } finally {
      set({ isSyncingExternal: false });
    }
  },

  applyNotionSync: async (selectedIds: string[]) => {
    const { notionPreviewItems, milestones, currentProject, projects, integrationSettings } = get();
    const selectedSet = new Set(selectedIds);
    const chosen = notionPreviewItems.filter(item => selectedSet.has(item.id));
    if (chosen.length === 0) {
      return { success: false, message: '적용할 항목이 선택되지 않았습니다.' };
    }

    const applied = applyValidatedNotionChanges(chosen, milestones);
    ydoc.transact(() => {
      yMilestonesMap.clear();
      applied.milestones.forEach(m => yMilestonesMap.set(m.id, m));
    });

    const updatedSettings = {
      ...integrationSettings,
      notion: {
        ...integrationSettings.notion,
        lastSyncedAt: new Date().toISOString()
      }
    };
    localStorage.setItem(STORAGE_KEY_INTEGRATIONS, JSON.stringify(updatedSettings));

    if (currentProject) {
      const bounds = calculateTimelineRange(applied.milestones, currentProject.targetLaunchDate);
      const updatedProj = { ...currentProject, milestones: applied.milestones, updatedAt: getTodayStr() };
      const updatedProjects = projects.map(p => (p.id === currentProject.id ? updatedProj : p));
      localStorage.setItem(STORAGE_KEY_PROJECTS, JSON.stringify(updatedProjects));
      set({
        milestones: applied.milestones,
        cascadeInfo: applied.cascadeInfo,
        currentProject: updatedProj,
        projects: updatedProjects,
        timelineStartStr: bounds.startDate,
        totalDays: bounds.totalDays,
        integrationSettings: updatedSettings,
        notionPreviewItems: [],
        notionPreviewResult: null
      });
    } else {
      set({
        milestones: applied.milestones,
        cascadeInfo: applied.cascadeInfo,
        integrationSettings: updatedSettings,
        notionPreviewItems: [],
        notionPreviewResult: null
      });
    }

    get().addNotification({
      type: 'info',
      title: 'Notion 검증 항목 적용 완료',
      body: `${applied.appliedCount}개 항목이 안전하게 반영되었습니다. (제외 ${applied.skippedCount}개)`
    });

    return {
      success: true,
      message: `Notion 선택 항목 ${applied.appliedCount}개 적용 완료!`
    };
  },

  pushSelectedToNotion: async (selectedIds: string[]) => {
    const { integrationSettings, milestones, currentProject, projects } = get();
    if (!integrationSettings.notion.token || !integrationSettings.notion.databaseId) {
      return { success: false, message: 'Notion 토큰 및 데이터베이스 ID를 먼저 설정해주세요.' };
    }
    if (selectedIds.length === 0) {
      return { success: false, message: '올릴 항목을 선택해주세요.' };
    }
    set({ isSyncingExternal: true });
    try {
      const res = await publishSelectedToNotion(
        integrationSettings.notion.token,
        integrationSettings.notion.databaseId,
        milestones,
        selectedIds
      );

      ydoc.transact(() => {
        yMilestonesMap.clear();
        res.updatedMilestones.forEach(m => yMilestonesMap.set(m.id, m));
      });

      const updatedSettings = {
        ...integrationSettings,
        notion: {
          ...integrationSettings.notion,
          lastSyncedAt: new Date().toISOString()
        }
      };
      localStorage.setItem(STORAGE_KEY_INTEGRATIONS, JSON.stringify(updatedSettings));

      if (currentProject) {
        const updatedProj = { ...currentProject, milestones: res.updatedMilestones, updatedAt: getTodayStr() };
        const updatedProjects = projects.map(p => (p.id === currentProject.id ? updatedProj : p));
        localStorage.setItem(STORAGE_KEY_PROJECTS, JSON.stringify(updatedProjects));
        set({
          milestones: res.updatedMilestones,
          currentProject: updatedProj,
          projects: updatedProjects,
          integrationSettings: updatedSettings,
          notionPreviewItems: [],
          notionPreviewResult: null
        });
      } else {
        set({
          milestones: res.updatedMilestones,
          integrationSettings: updatedSettings,
          notionPreviewItems: [],
          notionPreviewResult: null
        });
      }

      return { success: true, message: `Notion에 ${res.pushedCount}건 올리기 완료` };
    } catch (err: any) {
      return { success: false, message: err?.message || 'Notion 반영 중 오류가 발생했습니다.' };
    } finally {
      set({ isSyncingExternal: false });
    }
  },

  pushAllToNotion: async () => {
    const { integrationSettings, milestones, currentProject, projects } = get();
    if (!integrationSettings.notion.token || !integrationSettings.notion.databaseId) {
      return { success: false, message: 'Notion 토큰 및 데이터베이스 ID를 먼저 설정해주세요.' };
    }
    set({ isSyncingExternal: true });
    try {
      const res = await publishAppToNotion(
        integrationSettings.notion.token,
        integrationSettings.notion.databaseId,
        milestones
      );

      ydoc.transact(() => {
        yMilestonesMap.clear();
        res.updatedMilestones.forEach(m => yMilestonesMap.set(m.id, m));
      });

      const updatedSettings = {
        ...integrationSettings,
        notion: {
          ...integrationSettings.notion,
          lastSyncedAt: new Date().toISOString()
        }
      };
      localStorage.setItem(STORAGE_KEY_INTEGRATIONS, JSON.stringify(updatedSettings));

      if (currentProject) {
        const updatedProj = { ...currentProject, milestones: res.updatedMilestones, updatedAt: getTodayStr() };
        const updatedProjects = projects.map(p => (p.id === currentProject.id ? updatedProj : p));
        localStorage.setItem(STORAGE_KEY_PROJECTS, JSON.stringify(updatedProjects));
        set({
          milestones: res.updatedMilestones,
          currentProject: updatedProj,
          projects: updatedProjects,
          integrationSettings: updatedSettings
        });
      } else {
        set({
          milestones: res.updatedMilestones,
          integrationSettings: updatedSettings
        });
      }

      get().addNotification({
        type: 'info',
        title: 'Notion 일괄 반영 완료',
        body: `${res.pushedCount}개의 마일스톤을 Notion에 반영했습니다.`
      });

      return {
        success: true,
        message: `Notion에 ${res.pushedCount}개 마일스톤 반영 완료!`
      };
    } catch (err: any) {
      return {
        success: false,
        message: err?.message || 'Notion 반영 중 오류가 발생했습니다.'
      };
    } finally {
      set({ isSyncingExternal: false });
    }
  },

  syncNotion: async () => {
    const { integrationSettings, milestones, userProfile, currentProject, projects } = get();
    if (!integrationSettings.notion.token || !integrationSettings.notion.databaseId) {
      return { success: false, message: 'Notion 토큰 및 데이터베이스 ID를 먼저 설정해주세요.' };
    }
    set({ isSyncingExternal: true });
    try {
      const res = await syncFromNotion(
        integrationSettings.notion.token,
        integrationSettings.notion.databaseId,
        [...milestones],
        userProfile?.nickname || '나'
      );

      // Update Y.Doc Map
      ydoc.transact(() => {
        yMilestonesMap.clear();
        res.mergedMilestones.forEach(m => yMilestonesMap.set(m.id, m));
      });

      const updatedSettings = {
        ...integrationSettings,
        notion: {
          ...integrationSettings.notion,
          lastSyncedAt: new Date().toISOString()
        }
      };
      localStorage.setItem(STORAGE_KEY_INTEGRATIONS, JSON.stringify(updatedSettings));

      if (currentProject) {
        const bounds = calculateTimelineRange(res.mergedMilestones, currentProject.targetLaunchDate);
        const updatedProj = { ...currentProject, milestones: res.mergedMilestones };
        const updatedProjects = projects.map(p => p.id === currentProject.id ? updatedProj : p);
        localStorage.setItem(STORAGE_KEY_PROJECTS, JSON.stringify(updatedProjects));
        set({
          milestones: res.mergedMilestones,
          currentProject: updatedProj,
          projects: updatedProjects,
          timelineStartStr: bounds.startDate,
          totalDays: bounds.totalDays,
          integrationSettings: updatedSettings
        });
      } else {
        set({
          milestones: res.mergedMilestones,
          integrationSettings: updatedSettings
        });
      }

      get().addNotification({
        type: 'info',
        title: 'Notion 동기화 완료',
        body: `${res.importedCount}개의 신규 마일스톤 생성, ${res.updatedCount}개의 기존 마일스톤이 동기화되었습니다.`
      });

      return {
        success: true,
        message: `Notion 동기화 성공: +${res.importedCount}개 신규 가져옴, ${res.updatedCount}개 업데이트됨`
      };
    } catch (err: any) {
      return {
        success: false,
        message: err?.message || 'Notion 동기화 중 오류가 발생했습니다.'
      };
    } finally {
      set({ isSyncingExternal: false });
    }
  },

  pushToGitHub: async (milestoneId: string) => {
    const { integrationSettings, milestones } = get();
    const milestone = milestones.find(m => m.id === milestoneId);
    if (!milestone) return { success: false, message: '마일스톤을 찾을 수 없습니다.' };
    if (!integrationSettings.github.token || !integrationSettings.github.repo) {
      return { success: false, message: 'GitHub 연동 설정을 먼저 완료해주세요.' };
    }

    set({ isSyncingExternal: true });
    try {
      const res = await pushMilestoneToGitHub(
        integrationSettings.github.token,
        integrationSettings.github.repo,
        milestone,
        milestones
      );
      const nextSnapshot = createBaseSnapshot(milestone);
      get().updateMilestone(milestoneId, {
        githubIssueNumber: res.issueNumber,
        githubIssueUrl: res.issueUrl,
        githubAssignee: res.assigneeLogin || milestone.githubAssignee,
        githubUpdatedAt: res.updatedAt || new Date().toISOString(),
        githubSyncedHash: res.syncedHash,
        baseSnapshot: nextSnapshot,
        externalSyncSource: 'github'
      });
      get().addNotification({
        type: 'info',
        milestoneId,
        title: 'GitHub 이슈 내보내기 완료',
        body: `이슈 #${res.issueNumber}와 성공적으로 연동되었습니다.`
      });
      return { success: true, message: `GitHub 이슈 #${res.issueNumber} 연동 완료` };
    } catch (err: any) {
      return { success: false, message: err?.message || 'GitHub 내보내기 실패' };
    } finally {
      set({ isSyncingExternal: false });
    }
  },

  pushToNotion: async (milestoneId: string) => {
    const { integrationSettings, milestones } = get();
    const milestone = milestones.find(m => m.id === milestoneId);
    if (!milestone) return { success: false, message: '마일스톤을 찾을 수 없습니다.' };
    if (!integrationSettings.notion.token || !integrationSettings.notion.databaseId) {
      return { success: false, message: 'Notion 연동 설정을 먼저 완료해주세요.' };
    }

    set({ isSyncingExternal: true });
    try {
      const res = await pushMilestoneToNotion(
        integrationSettings.notion.token,
        integrationSettings.notion.databaseId,
        milestone
      );
      get().updateMilestone(milestoneId, {
        notionPageId: res.pageId,
        notionPageUrl: res.pageUrl,
        notionLastEditedTime: res.lastEditedTime || new Date().toISOString(),
        notionSyncedHash: res.syncedHash,
        baseSnapshot: createBaseSnapshot(milestone),
        externalSyncSource: 'notion'
      });
      get().addNotification({
        type: 'info',
        milestoneId,
        title: 'Notion 페이지 내보내기 완료',
        body: 'Notion 데이터베이스에 일정이 성공적으로 반영되었습니다.'
      });
      return { success: true, message: 'Notion 페이지 연동 완료' };
    } catch (err: any) {
      return { success: false, message: err?.message || 'Notion 내보내기 실패' };
    } finally {
      set({ isSyncingExternal: false });
    }
  },

  linkPlanDocs: async (milestoneId: string, relativePaths: string[]) => {
    const { currentProject, userProfile } = get();
    const repoRoot = currentProject ? getPlanRepoRoot(currentProject.id) : null;
    if (!repoRoot) return { success: false, message: '저장소 폴더를 먼저 지정하세요.' };

    const added: PlanDocLink[] = [];
    const failed: string[] = [];
    for (const relativePath of relativePaths) {
      try {
        const file = await readPlanMarkdown(repoRoot, relativePath);
        added.push({
          path: relativePath,
          shareBody: true,
          ...summarizePlanMarkdown(file.content),
          sourceModifiedMs: file.modifiedMs,
          refreshedBy: userProfile?.nickname,
          refreshedAt: new Date().toISOString()
        });
      } catch (err) {
        failed.push(`${relativePath}: ${String(err)}`);
      }
    }

    const milestone = get().milestones.find(m => m.id === milestoneId);
    if (milestone && added.length > 0) {
      const existing = getPlanDocLinks(milestone);
      const fresh = added.filter(a => !existing.some(e => e.path === a.path));
      if (fresh.length > 0) {
        get().updateMilestone(milestoneId, { planDocs: [...existing, ...fresh], planDoc: undefined });
        await get().refreshPlanDocs([milestoneId]);
      }
    }

    return failed.length > 0
      ? { success: false, message: failed.join('\n') }
      : { success: true, message: `${added.length}개 문서 연결됨` };
  },

  unlinkPlanDoc: (milestoneId: string, path: string) => {
    const milestone = get().milestones.find(m => m.id === milestoneId);
    if (!milestone) return;
    yPlanDocsMap.delete(getPlanSnapshotKey(milestoneId, path));
    get().updateMilestone(milestoneId, {
      planDocs: getPlanDocLinks(milestone).filter(l => l.path !== path),
      planDoc: undefined
    });
  },

  setPlanDocShareBody: (milestoneId: string, path: string, shareBody: boolean) => {
    const milestone = get().milestones.find(m => m.id === milestoneId);
    if (!milestone) return;
    get().updateMilestone(milestoneId, {
      planDocs: getPlanDocLinks(milestone).map(l => (l.path === path ? { ...l, shareBody } : l)),
      planDoc: undefined
    });
    if (!shareBody) yPlanDocsMap.delete(getPlanSnapshotKey(milestoneId, path));
    else void get().refreshPlanDocs([milestoneId]);
  },

  refreshPlanDocs: async (milestoneIds?: string[]) => {
    const { currentProject, userProfile, simulationMode } = get();
    if (!currentProject || simulationMode) return;
    const repoRoot = getPlanRepoRoot(currentProject.id);
    if (!repoRoot) return;
    const author = userProfile?.nickname || '나';

    const targets = get().milestones.filter(
      m => getPlanDocLinks(m).length > 0 && (!milestoneIds || milestoneIds.includes(m.id))
    );
    for (const target of targets) {
      const files = new Map<string, PlanMarkdownFile>();
      for (const link of getPlanDocLinks(target)) {
        try {
          files.set(link.path, await readPlanMarkdown(repoRoot, link.path));
        } catch {
          // Not present on this machine: other members keep the shared state.
        }
      }
      if (files.size === 0) continue;

      // Re-read after the awaits so a concurrent edit is not overwritten with a stale copy.
      const milestone = get().milestones.find(m => m.id === target.id);
      if (!milestone) continue;

      let linksChanged = false;
      const nextLinks = getPlanDocLinks(milestone).map(link => {
        const file = files.get(link.path);
        if (!file) return link;
        const key = getPlanSnapshotKey(milestone.id, link.path);
        const refresh = buildPlanRefresh(link, file, yPlanDocsMap.get(key), author);
        if (refresh.snapshot === null) yPlanDocsMap.delete(key);
        else if (refresh.snapshot) yPlanDocsMap.set(key, refresh.snapshot);
        if (!refresh.link) return link;
        linksChanged = true;
        return refresh.link;
      });
      if (linksChanged) get().updateMilestone(milestone.id, { planDocs: nextLinks, planDoc: undefined });
    }
  }
}));
