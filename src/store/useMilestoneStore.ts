import { create } from 'zustand';
import { isTauri } from '@tauri-apps/api/core';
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
  ProjectSettings,
  TeamMember,
  IntegrationSettings,
  NotionSyncPreviewItem,
  NotionValidationResult,
  GitHubSyncPreviewResult,
  PlanDocLink,
  ProjectProfileOverride,
  ProjectSyncLink,
  ServerBookmark,
  MilestoneStage,
  TimelineDivider,
  DividerPreset
} from '../types/milestone';
import {
  createDividerId,
  getDividerPresetMeta,
  normalizeDividerColor,
  sanitizeDividers,
  sortDividers
} from '../utils/timelineDivider';
import {
  GanttSyncBaseline,
  backupGanttFile,
  computeGanttContentHash,
  findProjectIdByGanttPath,
  getAllProjectGanttPaths,
  getGanttSyncBaseline,
  getProjectGanttPath,
  getStartupGanttPath,
  normalizeGanttPathKey,
  parseGanttFileContent,
  readGanttFile,
  serializeProjectForGanttFile,
  setGanttSyncBaseline,
  setProjectGanttPath,
  writeGanttFile
} from '../services/ganttFile';
import {
  GanttConflictAnalysis,
  MergeChoice,
  analyzeGanttServerConflict,
  buildMergedMilestones
} from '../utils/ganttSyncDiff';
import {
  deleteServerProject,
  replaceServerRoomSnapshot,
  reportServerRoomFileLink,
  type ServerProjectSummary
} from '../services/serverProjects';
import { planBoardMove } from '../utils/milestoneStage';
import { planGanttMove, sortByGanttOrder } from '../utils/ganttOrder';
import {
  applyOwnersFields,
  buildOwnersFields,
  renameOwnerInMilestone,
  resolveOwnersPatch
} from '../utils/milestoneOwners';
import {
  pushMilestoneToGitHub,
  closeGitHubIssue,
  cleanGitHubRepo,
  fetchLinkedGitHubIssue,
  parseGitHubIssueRef
} from '../integrations/githubClient';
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
import { fetchWithTimeout } from '../services/syncProbe';
import { computeMilestoneSyncHash, createBaseSnapshot } from '../integrations/briefingFormatter';
import { ydoc, yMilestonesMap, yPlanDocsMap, yMetaMap, readYMilestones, writeYMilestones } from '../crdt/ydoc';
import {
  LOCAL_SERVER_ID,
  NONE_SERVER_ID,
  loadServerBookmarks,
  projectIdFromRoom,
  resolveServer,
  roomForProject,
  saveServerBookmarks,
  serverKey
} from '../services/serverBookmarks';
import { getEffectiveProfile, withProjectProfileOverride } from '../utils/projectProfile';
import {
  emptyProjectIntegrations,
  extractProjectIntegrations,
  mergeProjectIntegrations,
  withProjectIntegrations
} from '../utils/projectIntegrations';
import { describeMilestoneChanges } from '../utils/discordChanges';
import { validateMilestoneId } from '../utils/milestoneId';
import { requestDiscordNotify, type DiscordNotifyRequest } from '../services/discordNotify';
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
  activateRoom,
  attachRoomPersistence,
  clearRoomCache,
  deactivateRoom,
  getActiveRoom,
  onAwarenessChange,
  onDocReplaced,
  onRoomDeleted,
  onRoomSynced,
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
  addDays,
  diffDays
} from '../engine/dateUtils';
import {
  createSoftwareDevTemplate,
  createMarketingTemplate,
  createBlankProject
} from '../templates/sampleTemplates';

export type AppView = 'profile_setup' | 'project_hub' | 'workspace';
export type WorkspaceView = 'gantt' | 'kanban';

export interface GanttSyncConflict {
  projectId: string;
  filePath: string;
  fileContent: string;
  fileHash: string;
  fileProject: ProjectData;
  serverMilestones: Milestone[];
  serverMeta: Partial<ProjectData> | null;
  baseline: GanttSyncBaseline | null;
  reason: 'startup_mismatch' | 'external_change' | 'server_sync_mismatch';
  analysis: GanttConflictAnalysis;
}

/** True only when the workspace is in Gantt mode and expanded to fill the content area. */
export function isGanttFullView(workspaceView: WorkspaceView, ganttExpanded: boolean): boolean {
  return workspaceView === 'gantt' && ganttExpanded;
}

interface MilestoneStoreState {
  currentView: AppView;
  workspaceView: WorkspaceView;
  ganttExpanded: boolean;
  userProfile: UserProfile | null;

  // Project Hub State
  projects: ProjectData[];
  currentProject: ProjectData | null;
  ganttFilePaths: Record<string, string>;
  ganttFileStatus: 'idle' | 'saving' | 'saved' | 'error' | 'conflict';
  ganttFileError: string | null;
  ganttSyncConflict: GanttSyncConflict | null;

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
  serverBookmarks: ServerBookmark[];

  // Search & Filter
  searchQuery: string;
  filterOwner: string | 'all';
  filterFeature: string | 'all';
  filterTask: string | 'all';
  filterPhase: string | 'all';
  filterStatus: string | 'all';

  // Undo / Redo history
  undoStack: Milestone[][];
  redoStack: Milestone[][];

  // Actions: User Profile
  initApp: () => void;
  saveProfile: (nickname: string, role: string, color: string, avatar?: string) => void;
  updateProfile: (partial: Partial<UserProfile>) => void;
  /** Sets the nickname, role and color shown in one project. Empty fields fall back to the global profile. */
  updateProjectProfile: (projectId: string, override: ProjectProfileOverride) => void;
  addServerBookmark: (name: string, url: string, token: string) => ServerBookmark;
  removeServerBookmark: (id: string) => void;
  /** Moves the open project to another server (same room name). */
  setProjectServer: (serverId: string, options?: { deletePreviousLocalRoom?: boolean }) => void;
  /** Resolves a detected .gantt <-> server conflict before any overwrite happens. */
  resolveGanttConflict: (
    mode: 'use_file' | 'use_server' | 'merge',
    mergeChoices?: Record<string, MergeChoice>
  ) => Promise<{ ok: boolean; message: string; backupPath?: string | null }>;
  /** Dismisses the conflict modal while keeping auto-save locked until resolved. */
  dismissGanttConflict: () => void;
  /** Explicitly replaces the connected server room with the latest linked .gantt file contents. */
  reseedServerFromGantt: () => Promise<{ ok: boolean; message: string }>;
  /** Explicitly pushes GitHub/Notion integration tokens to the project's remote (e.g. Cloudflare) server. */
  pushIntegrationsToRemoteServer: () => Promise<{ ok: boolean; message: string }>;
  /** Opens a project a server holds, creating a local copy the first time. */
  joinServerProject: (serverId: string, summary: ServerProjectSummary) => void;
  logout: () => void;

  // Actions: Project Hub
  createProject: (
    name: string,
    targetDate: string,
    description: string,
    templateType: 'software' | 'marketing' | 'blank',
    ganttFilePath?: string
  ) => void;
  selectProject: (projectId: string) => void;
  deleteProject: (projectId: string) => void;
  updateProjectMeta: (partial: Partial<ProjectData>) => void;
  returnToHub: () => void;
  exportProjectFile: () => void;
  importProjectFile: (jsonText: string) => boolean;
  openGanttFileFromPath: (filePath: string) => Promise<{ success: boolean; message: string }>;
  linkProjectGanttFile: (
    filePath: string,
    mode: 'save_current' | 'load_from_file'
  ) => Promise<{ success: boolean; message: string }>;
  unlinkProjectGanttFile: () => void;
  reloadLinkedGanttFile: (projectId?: string) => Promise<{ success: boolean; message?: string }>;
  refreshLinkedGanttIfChanged: () => Promise<void>;
  saveLinkedGanttFileNow: () => Promise<{ success: boolean; message?: string }>;

  // Team Member Management
  addTeamMember: (member: TeamMember) => void;
  updateTeamMember: (oldName: string, updated: TeamMember) => void;
  deleteTeamMember: (name: string) => void;
  addCustomCategory: (name: string) => void;
  deleteCustomCategory: (name: string) => void;

  // Timeline Vertical Dividers
  addDivider: (input: { label?: string; date: string; color?: string; preset?: DividerPreset; id?: string }) => TimelineDivider | null;
  updateDivider: (id: string, patch: Partial<Omit<TimelineDivider, 'id'>>) => void;
  deleteDivider: (id: string) => void;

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
  setGanttExpanded: (expanded: boolean) => void;
  toggleGanttExpanded: () => void;
  setActiveBlockerTag: (tag: BlockerTag) => void;
  clearCascade: () => void;
  setSearchQuery: (query: string) => void;
  setFilterOwner: (owner: string | 'all') => void;
  setFilterFeature: (feature: string | 'all') => void;
  setFilterTask: (task: string | 'all') => void;
  setFilterPhase: (phase: string | 'all') => void;
  setFilterStatus: (status: string | 'all') => void;
  resetFilters: () => void;

  // Milestone Mutations & Undo
  updateMilestone: (
    id: string,
    partial: Partial<Milestone>,
    triggerCascade?: boolean,
    options?: { touchUpdatedAt?: boolean }
  ) => void;
  renameMilestoneId: (oldId: string, newId: string) => { ok: boolean; error?: string };
  addMilestone: (m: Milestone, predId?: string) => void;
  deleteMilestone: (id: string) => void;
  /** Kanban move: set stage and place before `beforeId` (null = end of column). One undo step. */
  moveMilestoneOnBoard: (id: string, toStage: MilestoneStage, beforeId: string | null) => void;
  /** Gantt vertical row move: place `id` before `beforeId` (null = end of list). One undo step. */
  moveMilestoneRow: (id: string, beforeId: string | null) => void;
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
  linkGitHubIssue: (milestoneId: string, issueRef: string) => Promise<{ success: boolean; message: string }>;
  unlinkGitHubIssue: (milestoneId: string, repo: string, issueNumber: number) => void;
  refreshLinkedGitHubIssues: (milestoneId: string) => Promise<{ success: boolean; message: string }>;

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
const STORAGE_KEY_GANTT_EXPANDED = 'hotaru_gantt_expanded_v1';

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

function readGanttExpanded(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEY_GANTT_EXPANDED) === 'true';
  } catch {
    return false;
  }
}

type StoreGet = () => MilestoneStoreState;
type StoreSet = (partial: Partial<MilestoneStoreState>) => void;

const GANTT_AUTOSAVE_DELAY_MS = 250;

let localYjsDepth = 0;
let isApplyingGanttFile = false;
let windowListenersBound = false;
let pendingStartupGanttPath: string | null = null;
let ganttSaveTimer: ReturnType<typeof setTimeout> | null = null;
let pendingGanttSave: { projectId: string; filePath: string; content: string; milestoneCount: number } | null = null;
const lastKnownGanttState = new Map<string, { content: string; modifiedMs: number; hash: string }>();
/**
 * Projects awaiting initial server sync verification: blocks remote/Yjs-driven .gantt overwrites
 * until onRoomSynced compares the disk file against the server room, without blocking offline local edits.
 */
const ganttAwaitingServerVerify = new Set<string>();
/** Projects whose .gantt auto-save is completely locked until the user resolves a detected conflict. */
const ganttWriteLockedProjects = new Set<string>();

function isGanttWriteLocked(projectId: string | null | undefined, get?: StoreGet): boolean {
  if (!projectId) return false;
  if (ganttWriteLockedProjects.has(projectId)) return true;
  if (get && get().ganttSyncConflict?.projectId === projectId) return true;
  return false;
}

function recordGanttBaselineAndNotifyServer(
  get: StoreGet,
  project: ProjectData,
  filePath: string,
  content: string,
  modifiedMs: number
): void {
  const hash = computeGanttContentHash(content);
  const syncedAt = new Date().toISOString();
  lastKnownGanttState.set(normalizeGanttPathKey(filePath), { content, modifiedMs, hash });
  setGanttSyncBaseline(project.id, {
    filePath,
    contentHash: hash,
    syncedAt,
    milestoneCount: project.milestones.length
  });
  if (project.sync && project.sync.serverId === LOCAL_SERVER_ID) {
    const server = resolveServer(LOCAL_SERVER_ID, get().serverBookmarks, localServerToken(get));
    if (server) {
      void reportServerRoomFileLink(server.url, server.token, project.sync.room, {
        ganttPath: filePath,
        lastSyncedHash: hash,
        lastSyncedAt: syncedAt,
        appConnected: true
      });
    }
  }
}

function runLocalYjsTransaction(fn: () => void): void {
  localYjsDepth += 1;
  try {
    ydoc.transact(fn);
  } finally {
    localYjsDepth -= 1;
  }
}

function clearPendingGanttSave(projectId?: string): void {
  if (projectId && pendingGanttSave && pendingGanttSave.projectId !== projectId) return;
  if (ganttSaveTimer !== null) {
    clearTimeout(ganttSaveTimer);
    ganttSaveTimer = null;
  }
  pendingGanttSave = null;
}

async function flushPendingGanttSave(set: StoreSet, get?: StoreGet): Promise<{ success: boolean; message?: string }> {
  if (ganttSaveTimer !== null) {
    clearTimeout(ganttSaveTimer);
    ganttSaveTimer = null;
  }
  const job = pendingGanttSave;
  if (!job) return { success: true };
  pendingGanttSave = null;

  if (isGanttWriteLocked(job.projectId, get)) {
    return { success: false, message: '간트 파일 동기화 충돌을 해결하기 전에는 자동 저장이 일시 중지됩니다.' };
  }

  const key = normalizeGanttPathKey(job.filePath);
  if (lastKnownGanttState.get(key)?.content === job.content) {
    set({ ganttFileStatus: 'saved', ganttFileError: null });
    return { success: true };
  }

  try {
    const modifiedMs = await writeGanttFile(job.filePath, job.content);
    const hash = computeGanttContentHash(job.content);
    const syncedAt = new Date().toISOString();
    lastKnownGanttState.set(key, { content: job.content, modifiedMs, hash });
    setGanttSyncBaseline(job.projectId, {
      filePath: job.filePath,
      contentHash: hash,
      syncedAt,
      milestoneCount: job.milestoneCount
    });
    if (get) {
      const cp = get().currentProject;
      if (cp?.id === job.projectId && cp.sync?.serverId === LOCAL_SERVER_ID) {
        const server = resolveServer(LOCAL_SERVER_ID, get().serverBookmarks, localServerToken(get));
        if (server) {
          void reportServerRoomFileLink(server.url, server.token, cp.sync.room, {
            ganttPath: job.filePath,
            lastSyncedHash: hash,
            lastSyncedAt: syncedAt,
            appConnected: true
          });
        }
      }
    }
    set({ ganttFileStatus: 'saved', ganttFileError: null });
    return { success: true };
  } catch (err: any) {
    const message = err?.message || String(err) || '간트 파일 자동 저장에 실패했습니다.';
    set({ ganttFileStatus: 'error', ganttFileError: message });
    return { success: false, message };
  }
}

function scheduleProjectGanttSave(project: ProjectData, set: StoreSet, get?: StoreGet): void {
  if (!isTauri() || isApplyingGanttFile) return;
  if (isGanttWriteLocked(project.id, get)) return;
  const filePath = getProjectGanttPath(project.id);
  if (!filePath) return;

  const content = serializeProjectForGanttFile(project);
  const key = normalizeGanttPathKey(filePath);
  if (
    lastKnownGanttState.get(key)?.content === content &&
    (!pendingGanttSave || pendingGanttSave.projectId !== project.id)
  ) {
    return;
  }

  pendingGanttSave = { projectId: project.id, filePath, content, milestoneCount: project.milestones.length };
  set({ ganttFileStatus: 'saving', ganttFileError: null });

  if (ganttSaveTimer !== null) {
    clearTimeout(ganttSaveTimer);
  }
  ganttSaveTimer = setTimeout(() => {
    void flushPendingGanttSave(set, get);
  }, GANTT_AUTOSAVE_DELAY_MS);
}

function persistProjectState(
  get: StoreGet,
  set: StoreSet,
  updatedProject: ProjectData,
  extra: Partial<MilestoneStoreState> = {},
  options: { saveGantt?: boolean; updateCurrentProject?: boolean } = {}
): void {
  const { projects } = get();
  const exists = projects.some(p => p.id === updatedProject.id);
  const updatedProjects = exists
    ? projects.map(p => (p.id === updatedProject.id ? updatedProject : p))
    : [updatedProject, ...projects];
  try {
    localStorage.setItem(STORAGE_KEY_PROJECTS, JSON.stringify(updatedProjects));
  } catch {}

  if (get().currentProject?.id === updatedProject.id) writeProjectMeta(updatedProject);

  const shouldUpdateCurrent = options.updateCurrentProject ?? true;
  set({
    ...extra,
    ...(shouldUpdateCurrent ? { currentProject: updatedProject } : {}),
    projects: updatedProjects
  });

  if (options.saveGantt !== false) {
    scheduleProjectGanttSave(updatedProject, set, get);
  }
}

function mergePreservedProjectFields(
  parsed: ProjectData,
  targetId: string,
  existing?: ProjectData | null
): ProjectData {
  return {
    ...parsed,
    id: targetId,
    ...(existing?.sync ? { sync: existing.sync } : {}),
    settings: {
      ...parsed.settings,
      ...(parsed.settings.integrations
        ? {}
        : existing?.settings?.integrations
          ? { integrations: existing.settings.integrations }
          : {})
    }
  };
}

function isRemoteSyncServer(sync?: ProjectSyncLink | null): boolean {
  return Boolean(sync && sync.serverId !== LOCAL_SERVER_ID && sync.serverId !== NONE_SERVER_ID);
}

function ensureMemberForProfile(
  members: TeamMember[],
  profile: UserProfile | null,
  projectId: string
): TeamMember[] {
  if (!profile) return members;
  const effective = getEffectiveProfile(profile, projectId);
  const nickname = effective.nickname.trim();
  if (!nickname) return members;
  const existingIdx = members.findIndex(m => m.name === nickname);
  if (existingIdx >= 0) {
    const cur = members[existingIdx];
    const nextRole = effective.role?.trim() || cur.role;
    const nextColor = effective.color || cur.color;
    if (cur.role === nextRole && cur.color === nextColor) return members;
    return members.map((m, i) => (i === existingIdx ? { ...m, role: nextRole, color: nextColor } : m));
  }
  return [
    ...members,
    {
      name: nickname,
      role: effective.role?.trim() || '팀원',
      color: effective.color || '#4f46e5'
    }
  ];
}

function localServerToken(get: StoreGet): string {
  return get().integrationSettings.syncNetwork?.apiToken || getStoredSyncToken();
}

function generateRoomEpoch(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `ep-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function hasAuthoritativeYjs(project: ProjectData | null): boolean {
  return Boolean(
    project?.sync?.syncedOnce ||
    yMilestonesMap.size > 0 ||
    isRemoteSyncServer(project?.sync)
  );
}

function isRemoteSyncPending(project: ProjectData | null): boolean {
  return Boolean(isRemoteSyncServer(project?.sync) && !project?.sync?.syncedOnce);
}

/**
 * Writes milestone updates while refusing to re-create milestones that no longer exist in an
 * authoritative `yMilestonesMap` (except explicit `allowedNewIds`), so stale drag/simulation
 * snapshots cannot resurrect tasks deleted by teammates.
 */
function writeLiveYMilestones(
  milestones: Milestone[],
  project: ProjectData | null,
  allowedNewIds?: Set<string>
): Milestone[] {
  const toWrite = hasAuthoritativeYjs(project)
    ? milestones.filter(m => yMilestonesMap.has(m.id) || (allowedNewIds?.has(m.id) ?? false))
    : milestones;
  writeYMilestones(toWrite, 'upsert');
  return toWrite;
}

function resolveAuthoritativeMilestones(
  fallback: Milestone[],
  project: ProjectData | null
): Milestone[] {
  if (hasAuthoritativeYjs(project) && !isRemoteSyncPending(project)) {
    return sortByGanttOrder(readYMilestones());
  }
  return fallback;
}

/**
 * Reconciles in-progress simulation milestones with incoming remote Yjs changes:
 * removes tasks deleted remotely, appends tasks added remotely, and preserves simulated edits
 * on tasks that still exist.
 */
function reconcileSimulatedMilestones(
  simulated: Milestone[],
  prevBaseline: Milestone[] | null,
  nextBaseline: Milestone[]
): Milestone[] {
  const nextIds = new Set(nextBaseline.map(m => m.id));
  const prevIds = new Set((prevBaseline ?? []).map(m => m.id));
  const kept = simulated.filter(m => nextIds.has(m.id) || !prevIds.has(m.id));
  const keptIds = new Set(kept.map(m => m.id));
  const added = nextBaseline.filter(m => !prevIds.has(m.id) && !keptIds.has(m.id));
  return sortByGanttOrder([...kept, ...added]);
}

/** Opens the project's room on its server and shows the profile the user chose for this project. */
function connectProjectRoom(get: StoreGet, project: ProjectData): void {
  const link = project.sync;
  if (!link) return;
  if (link.serverId === NONE_SERVER_ID) {
    activateRoom({ room: link.room, serverUrl: undefined, persist: true });
    applyProfileForProject(get().userProfile, project.id);
    return;
  }
  const server = resolveServer(link.serverId, get().serverBookmarks, localServerToken(get));
  const hasLinkedGantt = Boolean(isTauri() && getProjectGanttPath(project.id));
  activateRoom({
    room: link.room,
    serverUrl: server?.url,
    token: server?.token,
    persist: true,
    deferPersistUntilSync: isRemoteSyncServer(link) || hasLinkedGantt
  });
  applyProfileForProject(get().userProfile, project.id);
}

/**
 * Tells the server about a change this user just made. The server decides whether anything is sent
 * (master switch, project defaults, task setting). Nothing is requested while offline, in simulation,
 * or for changes merged in from other people, so each change is announced once, by the person who made it.
 */
function notifyDiscord(get: StoreGet, payload: Omit<DiscordNotifyRequest, 'actor'>): void {
  const { currentProject, simulationMode, isSyncConnected, serverBookmarks, userProfile } = get();
  const link = currentProject?.sync;
  if (!link || simulationMode || !isSyncConnected || !userProfile) return;
  const server = resolveServer(link.serverId, serverBookmarks, localServerToken(get));
  if (!server) return;
  const target = { serverUrl: server.url, token: server.token, room: link.room };
  const request = { ...payload, actor: getEffectiveProfile(userProfile, currentProject.id).nickname };
  // The change travels over the WebSocket; give it a moment to reach the server before the server looks the task up.
  setTimeout(() => requestDiscordNotify(target, request), 500);
}

const DISCORD_EDIT_QUIET_MS = 2500;
const pendingDiscordEdits = new Map<string, { projectId: string | undefined; before: Milestone; timer: ReturnType<typeof setTimeout> }>();

/**
 * Collects edits of one task (typing a title fires an update per keystroke) and announces them once
 * the edits pause, as the difference between the task before the first edit and after the last.
 */
function queueDiscordUpdate(get: StoreGet, id: string, before: Milestone): void {
  const existing = pendingDiscordEdits.get(id);
  if (existing) clearTimeout(existing.timer);
  const projectId = get().currentProject?.id;
  const entryBefore = existing?.before ?? before;
  const timer = setTimeout(() => {
    pendingDiscordEdits.delete(id);
    if (get().currentProject?.id !== projectId) return;
    const current = get().milestones.find(m => m.id === id);
    if (!current) return;
    const changes = describeMilestoneChanges(entryBefore, current);
    if (changes.length > 0) notifyDiscord(get, { event: 'update', milestoneId: id, changes });
  }, DISCORD_EDIT_QUIET_MS);
  pendingDiscordEdits.set(id, { projectId, before: entryBefore, timer });
}

function applyProfileForProject(profile: UserProfile | null, projectId: string | null): void {
  if (!profile) return;
  setCurrentUserProfile(getEffectiveProfile(profile, projectId));
  initAwareness();
}

const PROJECT_META_KEYS = [
  'name',
  'description',
  'targetLaunchDate',
  'dividers',
  'customCategories',
  'members',
  'createdAt',
  'sharePlanDocBodyByDefault'
] as const;

function projectMetaEntries(project: ProjectData): Record<(typeof PROJECT_META_KEYS)[number], string> {
  return {
    name: project.name,
    description: project.description,
    targetLaunchDate: project.targetLaunchDate,
    dividers: JSON.stringify(project.dividers || []),
    customCategories: JSON.stringify(project.customCategories || []),
    members: JSON.stringify(project.members),
    createdAt: project.createdAt,
    sharePlanDocBodyByDefault: project.settings?.sharePlanDocBodyByDefault ? 'true' : 'false'
  };
}

function computeProjectBounds(
  milestones: Milestone[],
  project?: Pick<ProjectData, 'targetLaunchDate' | 'dividers'> | null
) {
  const dividerDates = (project?.dividers || []).map(d => d.date);
  return calculateTimelineRange(milestones, project?.targetLaunchDate, 60, dividerDates);
}

/** Shares the project's name, dates and members through the room. Only changed values are written. */
function writeProjectMeta(project: ProjectData): void {
  // Before the first sync the room may already hold the real meta; the sync handler decides then.
  if (!project.sync?.syncedOnce || getActiveRoom() !== project.sync.room) return;
  const entries = projectMetaEntries(project);
  const changed = PROJECT_META_KEYS.filter(key => yMetaMap.get(key) !== entries[key]);
  if (changed.length === 0) return;
  ydoc.transact(() => {
    changed.forEach(key => yMetaMap.set(key, entries[key]));
  });
}

/** Project fields found in the room's meta, validated; null when the room has none yet. */
function readRemoteProjectMeta(baseSettings?: ProjectSettings): Partial<ProjectData> | null {
  const name = yMetaMap.get('name');
  if (typeof name !== 'string' || !name.trim()) return null;
  const meta: Partial<ProjectData> = { name: name.trim().slice(0, 200) };
  const description = yMetaMap.get('description');
  if (typeof description === 'string') meta.description = description.slice(0, 5000);
  const target = yMetaMap.get('targetLaunchDate');
  if (typeof target === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(target)) meta.targetLaunchDate = target;
  const createdAt = yMetaMap.get('createdAt');
  if (typeof createdAt === 'string') meta.createdAt = createdAt.slice(0, 40);
  const sharePlanDocBody = yMetaMap.get('sharePlanDocBodyByDefault');
  if (sharePlanDocBody === 'true' || sharePlanDocBody === 'false') {
    meta.settings = {
      ...(baseSettings ?? { calendarMode: 'calendar', autoCascade: true }),
      sharePlanDocBodyByDefault: sharePlanDocBody === 'true'
    };
  }
  try {
    const rawDividers = yMetaMap.get('dividers');
    if (typeof rawDividers === 'string') {
      meta.dividers = sanitizeDividers(JSON.parse(rawDividers));
    }
  } catch {}
  try {
    const rawCategories = yMetaMap.get('customCategories');
    if (typeof rawCategories === 'string') {
      const parsed = JSON.parse(rawCategories);
      if (Array.isArray(parsed)) {
        meta.customCategories = Array.from(
          new Set(parsed.filter((c): c is string => typeof c === 'string' && Boolean(c.trim())).map(c => c.trim().slice(0, 60)))
        ).slice(0, 100);
      }
    }
  } catch {}
  try {
    const members = JSON.parse(yMetaMap.get('members') || '[]');
    if (Array.isArray(members)) {
      meta.members = members
        .filter(m => m && typeof m.name === 'string' && m.name.trim())
        .slice(0, 200)
        .map(m => ({
          name: String(m.name).slice(0, 80),
          role: typeof m.role === 'string' ? m.role.slice(0, 80) : '',
          color: typeof m.color === 'string' ? m.color.slice(0, 200) : '#4f46e5'
        }));
    }
  } catch {}
  return meta;
}

function remoteMetaDiffers(project: ProjectData, meta: Partial<ProjectData>): boolean {
  return (Object.keys(meta) as (keyof ProjectData)[]).some(
    key => JSON.stringify(project[key]) !== JSON.stringify(meta[key])
  );
}

function applyProjectToWorkspace(
  get: StoreGet,
  set: StoreSet,
  project: ProjectData,
  extra: Partial<MilestoneStoreState> = {}
): void {
  // A project reloaded from a .gantt file carries no server link; keep the one this PC already had.
  const link: ProjectSyncLink =
    project.sync ??
    get().projects.find(p => p.id === project.id)?.sync ?? {
      serverId: LOCAL_SERVER_ID,
      room: roomForProject(project.id)
    };
  const linked: ProjectData = project.sync === link ? project : { ...project, sync: link };
  const hasLinkedFile = Boolean(getProjectGanttPath(linked.id));
  const needsServerGanttVerification = Boolean(
    isTauri() && hasLinkedFile && linked.sync && linked.sync.serverId !== NONE_SERVER_ID
  );
  if (needsServerGanttVerification) {
    // Block remote/Yjs-driven overwrites until onRoomSynced compares disk .gantt against the server room.
    ganttAwaitingServerVerify.add(linked.id);
    clearPendingGanttSave(linked.id);
  } else {
    ganttAwaitingServerVerify.delete(linked.id);
  }
  ganttWriteLockedProjects.delete(linked.id);
  connectProjectRoom(get, linked);

  // A project saved before integrations became per-project keeps what the global settings had.
  const globalIntegrations = readGlobalIntegrations();
  const ownedLinked: ProjectData = linked.settings.integrations
    ? linked
    : { ...linked, settings: { ...linked.settings, integrations: extractProjectIntegrations(globalIntegrations) } };
  const integrationSettings = mergeProjectIntegrations(globalIntegrations, ownedLinked);
  void pushConfigToSyncBridge(integrationSettings, ownedLinked);

  // Local/offline projects seed their Yjs doc immediately when not yet synced.
  // Remote team projects never pre-seed before connecting so stale localStorage milestones
  // cannot collide with server tombstones and resurrect deleted tasks; onRoomSynced decides instead.
  if (!isRemoteSyncServer(linked.sync) && !linked.sync?.syncedOnce && linked.milestones.length > 0) {
    isApplyingGanttFile = true;
    try {
      runLocalYjsTransaction(() => {
        writeYMilestones(linked.milestones, 'replace');
      });
    } finally {
      isApplyingGanttFile = false;
    }
  }

  const bounds = computeProjectBounds(linked.milestones, linked);

  set({
    currentProject: ownedLinked,
    integrationSettings,
    githubPreviewResult: null,
    notionPreviewItems: [],
    notionPreviewResult: null,
    milestones: linked.milestones,
    timelineStartStr: bounds.startDate,
    totalDays: bounds.totalDays,
    currentView: 'workspace',
    simulationMode: false,
    baselineMilestones: null,
    selectedId: null,
    cascadeInfo: {},
    undoStack: [],
    redoStack: [],
    ganttFileStatus: hasLinkedFile ? 'saved' : 'idle',
    ganttFileError: null,
    ganttSyncConflict: null,
    ...extra
  });

  if (!needsServerGanttVerification) {
    void get().refreshPlanDocs();
  }
}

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
  const bounds = computeProjectBounds(newMilestones, currentProject);

  if (simulationMode) {
    set({
      ...extra,
      milestones: newMilestones,
      timelineStartStr: bounds.startDate,
      totalDays: bounds.totalDays
    });
    return;
  }

  runLocalYjsTransaction(() => {
    writeLiveYMilestones(newMilestones, currentProject);
  });

  const finalMilestones = resolveAuthoritativeMilestones(newMilestones, currentProject);
  const finalBounds = computeProjectBounds(finalMilestones, currentProject);
  const selectedStillExists = finalMilestones.some(m => m.id === get().selectedId);
  const selectionPatch: Partial<MilestoneStoreState> = selectedStillExists ? {} : { selectedId: null };

  if (currentProject) {
    const updatedCp = { ...currentProject, milestones: finalMilestones, updatedAt: getTodayStr() };
    persistProjectState(get, set, updatedCp, {
      ...extra,
      ...selectionPatch,
      milestones: finalMilestones,
      timelineStartStr: finalBounds.startDate,
      totalDays: finalBounds.totalDays,
      undoStack: [...undoStack.slice(-20), milestones],
      redoStack: []
    });
    return;
  }

  set({
    ...extra,
    ...selectionPatch,
    milestones: finalMilestones,
    timelineStartStr: finalBounds.startDate,
    totalDays: finalBounds.totalDays,
    undoStack: [...undoStack.slice(-20), milestones],
    redoStack: []
  });
}

function syncMilestonesFromIntegration(
  get: StoreGet,
  set: StoreSet,
  nextMilestones: Milestone[],
  updatedSettings: IntegrationSettings,
  extra: Partial<MilestoneStoreState> = {},
  updateBounds = false
): void {
  runLocalYjsTransaction(() => {
    writeYMilestones(nextMilestones, 'replace');
  });
  const { currentProject } = get();
  writeGlobalIntegrations(updatedSettings, currentProject !== null);
  if (currentProject) {
    const updatedProj = withProjectIntegrations(
      { ...currentProject, milestones: nextMilestones, updatedAt: getTodayStr() },
      updatedSettings
    );
    const boundsExtra = updateBounds
      ? (() => {
          const bounds = computeProjectBounds(nextMilestones, currentProject);
          return { timelineStartStr: bounds.startDate, totalDays: bounds.totalDays };
        })()
      : {};
    persistProjectState(get, set, updatedProj, {
      milestones: nextMilestones,
      integrationSettings: updatedSettings,
      ...boundsExtra,
      ...extra
    });
  } else {
    set({
      milestones: nextMilestones,
      integrationSettings: updatedSettings,
      ...extra
    });
  }
}

async function pushConfigToSyncBridge(
  settings: IntegrationSettings,
  project?: ProjectData | null
): Promise<void> {
  try {
    // Tokens only go to the bundled server of this PC, never to a teammate's server.
    if (project?.sync && project.sync.serverId !== LOCAL_SERVER_ID) return;
    const serverUrl = settings.syncNetwork?.serverUrl || getCurrentSyncUrl();
    const baseUrl = getSyncHttpBaseUrl(serverUrl);
    const token = settings.syncNetwork?.apiToken || getStoredSyncToken();
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (token) headers.Authorization = `Bearer ${token}`;
    if (project?.sync?.room) headers['X-Hotaru-Room'] = project.sync.room;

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

function readGlobalIntegrations(): IntegrationSettings {
  try {
    const raw = readStorageWithLegacyFallback(STORAGE_KEY_INTEGRATIONS, 'horizon_integrations_v1');
    if (raw) return { ...defaultIntegrationSettings, ...JSON.parse(raw) };
  } catch {}
  return defaultIntegrationSettings;
}

/**
 * Tokens and server settings are global. While a project is open its repository and Notion database
 * belong to the project, so the global copy keeps its older values (what projects without their own
 * settings start from) and only takes the tokens.
 */
function writeGlobalIntegrations(settings: IntegrationSettings, projectScoped: boolean): void {
  let toStore = settings;
  if (projectScoped) {
    const stored = readGlobalIntegrations();
    toStore = {
      ...settings,
      github: { ...stored.github, token: settings.github.token },
      notion: { ...stored.notion, token: settings.notion.token }
    };
  }
  localStorage.setItem(STORAGE_KEY_INTEGRATIONS, JSON.stringify(toStore));
}

function persistIntegrations(
  get: StoreGet,
  set: StoreSet,
  settings: IntegrationSettings,
  extra: Partial<MilestoneStoreState> = {}
): void {
  const { currentProject } = get();
  writeGlobalIntegrations(settings, currentProject !== null);
  if (currentProject) {
    persistProjectState(get, set, withProjectIntegrations(currentProject, settings), {
      integrationSettings: settings,
      ...extra
    });
  } else {
    set({ integrationSettings: settings, ...extra });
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
  ganttExpanded: readGanttExpanded(),
  userProfile: null,
  projects: [],
  currentProject: null,
  ganttFilePaths: getAllProjectGanttPaths(),
  ganttFileStatus: 'idle',
  ganttFileError: null,
  ganttSyncConflict: null,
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
  serverBookmarks: loadServerBookmarks(),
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
  filterPhase: 'all',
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

    const linkedGanttPaths = getAllProjectGanttPaths();

    if (savedProfile) {
      setCurrentUserProfile(savedProfile);
      initAwareness();

      set({
        userProfile: savedProfile,
        projects: savedProjects,
        ganttFilePaths: linkedGanttPaths,
        integrationSettings: savedIntegrations,
        currentView: 'project_hub'
      });
    } else {
      set({
        currentView: 'profile_setup',
        projects: savedProjects,
        ganttFilePaths: linkedGanttPaths,
        integrationSettings: savedIntegrations
      });
    }

    if (!windowListenersBound) {
      windowListenersBound = true;

      // Subscribe to Yjs changes
      const handleMilestonesChanged = () => {
        const { currentProject, simulationMode, baselineMilestones, milestones, selectedId } = get();
        if (!currentProject) return;

        const arr = sortByGanttOrder(readYMilestones());
        if (simulationMode) {
          const reconciled = reconcileSimulatedMilestones(milestones, baselineMilestones, arr);
          const simBounds = computeProjectBounds(reconciled, currentProject);
          set({
            milestones: reconciled,
            baselineMilestones: arr,
            timelineStartStr: simBounds.startDate,
            totalDays: simBounds.totalDays
          });
          return;
        }

        const bounds = computeProjectBounds(arr, currentProject);
        const selectionPatch: Partial<MilestoneStoreState> = arr.some(m => m.id === selectedId)
          ? {}
          : { selectedId: null };
        if (localYjsDepth === 0 && !isApplyingGanttFile) {
          const updatedCp = { ...currentProject, milestones: arr, updatedAt: getTodayStr() };
          const allowGanttSave = !ganttAwaitingServerVerify.has(currentProject.id);
          persistProjectState(
            get,
            set,
            updatedCp,
            {
              ...selectionPatch,
              milestones: arr,
              timelineStartStr: bounds.startDate,
              totalDays: bounds.totalDays
            },
            { saveGantt: allowGanttSave }
          );
        } else {
          set({
            ...selectionPatch,
            milestones: arr,
            timelineStartStr: bounds.startDate,
            totalDays: bounds.totalDays
          });
        }
      };

      // Project name, dates and members sent by teammates through the room.
      const handleMetaChanged = (_event: unknown, transaction: { local: boolean }) => {
        if (transaction.local) return;
        const { currentProject, milestones } = get();
        if (!currentProject) return;
        const remote = readRemoteProjectMeta(currentProject.settings);
        const rawEpoch = yMetaMap.get('roomEpoch');
        const remoteEpoch = typeof rawEpoch === 'string' && rawEpoch.trim() ? rawEpoch.trim() : undefined;
        const epochDiffers = Boolean(
          remoteEpoch && currentProject.sync && currentProject.sync.roomEpoch !== remoteEpoch
        );
        const metaDiffers = Boolean(remote && remoteMetaDiffers(currentProject, remote));
        if (!metaDiffers && !epochDiffers) return;
        const nextProject: ProjectData = {
          ...currentProject,
          ...(remote ?? {}),
          ...(epochDiffers && currentProject.sync
            ? { sync: { ...currentProject.sync, roomEpoch: remoteEpoch } }
            : {}),
          updatedAt: getTodayStr()
        };
        const bounds = computeProjectBounds(milestones, nextProject);
        const allowGanttSave = !ganttAwaitingServerVerify.has(currentProject.id);
        persistProjectState(
          get,
          set,
          nextProject,
          {
            timelineStartStr: bounds.startDate,
            totalDays: bounds.totalDays
          },
          { saveGantt: allowGanttSave }
        );
      };

      // Each project room has its own doc, so observers are attached again whenever the doc is replaced.
      const bindDocObservers = () => {
        yMilestonesMap.observeDeep(handleMilestonesChanged);
        yMetaMap.observe(handleMetaChanged);
      };
      bindDocObservers();
      onDocReplaced(bindDocObservers);

      // Sync completion: verify room epoch (wiping stale IndexedDB if the room was recreated),
      // verify linked .gantt against server before ever overwriting disk,
      // seed only genuinely uninitialized empty rooms, and adopt authoritative server milestones.
      onRoomSynced((room) => {
        const { currentProject, milestones, userProfile, simulationMode, baselineMilestones, selectedId } = get();
        if (!currentProject?.sync || currentProject.sync.room !== room) return;

        const rawServerEpoch = yMetaMap.get('roomEpoch');
        const serverEpoch =
          typeof rawServerEpoch === 'string' && rawServerEpoch.trim() ? rawServerEpoch.trim() : undefined;
        const localEpoch = currentProject.sync.roomEpoch;
        const epochMismatch = Boolean(localEpoch && serverEpoch !== localEpoch);

        const roomInitializedOnServer =
          yMilestonesMap.size > 0 || yMetaMap.size > 0 || yPlanDocsMap.size > 0;
        const linkedFilePath = isTauri() ? getProjectGanttPath(currentProject.id) : null;

        const finishSyncedAdoption = (
          adoptedMilestones: Milestone[],
          resolvedEpoch: string,
          options?: { skipGanttSave?: boolean; syncFileInfo?: { path: string; content: string; modifiedMs: number } }
        ) => {
          const latest = get().currentProject;
          if (!latest?.sync || latest.sync.room !== room) return;
          attachRoomPersistence(room, { reset: epochMismatch });

          const remote = readRemoteProjectMeta(latest.settings);
          const baseMembers = remote?.members ?? latest.members;
          const nextMembers = ensureMemberForProfile(baseMembers, userProfile, latest.id);
          const nextProject: ProjectData = {
            ...latest,
            ...(remote ?? {}),
            members: nextMembers,
            milestones: adoptedMilestones,
            sync: { ...latest.sync, syncedOnce: true, roomEpoch: resolvedEpoch }
          };

          ganttAwaitingServerVerify.delete(latest.id);
          ganttWriteLockedProjects.delete(latest.id);
          if (options?.syncFileInfo) {
            recordGanttBaselineAndNotifyServer(
              get,
              nextProject,
              options.syncFileInfo.path,
              options.syncFileInfo.content,
              options.syncFileInfo.modifiedMs
            );
          }

          if (simulationMode) {
            const reconciled = reconcileSimulatedMilestones(milestones, baselineMilestones, adoptedMilestones);
            const simBounds = computeProjectBounds(reconciled, nextProject);
            persistProjectState(
              get,
              set,
              nextProject,
              {
                milestones: reconciled,
                baselineMilestones: adoptedMilestones,
                timelineStartStr: simBounds.startDate,
                totalDays: simBounds.totalDays,
                ganttSyncConflict: null
              },
              { saveGantt: !options?.skipGanttSave }
            );
            return;
          }

          const bounds = computeProjectBounds(adoptedMilestones, nextProject);
          const selectionPatch: Partial<MilestoneStoreState> = adoptedMilestones.some(m => m.id === selectedId)
            ? {}
            : { selectedId: null };
          persistProjectState(
            get,
            set,
            nextProject,
            {
              ...selectionPatch,
              milestones: adoptedMilestones,
              timelineStartStr: bounds.startDate,
              totalDays: bounds.totalDays,
              ganttSyncConflict: null,
              ...(linkedFilePath ? { ganttFileStatus: 'saved', ganttFileError: null } : {})
            },
            { saveGantt: !options?.skipGanttSave }
          );
          void get().refreshPlanDocs();
        };

        // When a .gantt file is linked, always inspect disk before allowing server state to overwrite it.
        if (linkedFilePath) {
          const projectIdAtSync = currentProject.id;
          void (async () => {
            try {
              const file = await readGanttFile(linkedFilePath);
              const parsed = parseGanttFileContent(file.content);
              const latest = get().currentProject;
              if (!latest?.sync || latest.id !== projectIdAtSync || latest.sync.room !== room) return;

              if (!parsed) {
                // Corrupt or unparseable file: keep write lock and notify error rather than overwriting blindly.
                set({
                  ganttFileStatus: 'error',
                  ganttFileError: '연결된 .gantt 파일을 파싱할 수 없습니다. 자동 저장이 보호를 위해 중지되었습니다.'
                });
                return;
              }

              // Empty room on server: seed from the .gantt file safely.
              if (!roomInitializedOnServer) {
                const fileMilestones = sortByGanttOrder(parsed.milestones);
                let resolvedEpoch = serverEpoch;
                runLocalYjsTransaction(() => {
                  writeYMilestones(fileMilestones, 'replace');
                  if (!resolvedEpoch) {
                    resolvedEpoch = generateRoomEpoch();
                    yMetaMap.set('roomEpoch', resolvedEpoch);
                  }
                });
                const fileProject = mergePreservedProjectFields(parsed, latest.id, latest);
                const entries = projectMetaEntries(fileProject);
                ydoc.transact(() => {
                  for (const key of PROJECT_META_KEYS) yMetaMap.set(key, entries[key]);
                });
                finishSyncedAdoption(fileMilestones, resolvedEpoch!, {
                  skipGanttSave: true,
                  syncFileInfo: { path: file.path, content: file.content, modifiedMs: file.modifiedMs }
                });
                return;
              }

              // Both disk file and server room have data: compare before adopting.
              let resolvedEpoch = serverEpoch;
              if (!resolvedEpoch) {
                resolvedEpoch = generateRoomEpoch();
                ydoc.transact(() => {
                  yMetaMap.set('roomEpoch', resolvedEpoch!);
                });
              }

              const serverMilestones = sortByGanttOrder(readYMilestones());
              const serverMeta = readRemoteProjectMeta(latest.settings);
              const fileProject = mergePreservedProjectFields(parsed, latest.id, latest);
              const analysis = analyzeGanttServerConflict(fileProject, serverMilestones, serverMeta);

              if (analysis.hasDifference) {
                // Keep write lock active so .gantt is NEVER overwritten before the user chooses.
                ganttAwaitingServerVerify.delete(latest.id);
                ganttWriteLockedProjects.add(latest.id);
                clearPendingGanttSave(latest.id);
                set({
                  ganttFileStatus: 'conflict',
                  ganttFileError: '연결된 .gantt 파일과 서버 방의 내용이 다릅니다. 사용할 버전을 선택해주세요.',
                  ganttSyncConflict: {
                    projectId: latest.id,
                    filePath: file.path,
                    fileContent: file.content,
                    fileHash: computeGanttContentHash(file.content),
                    fileProject,
                    serverMilestones,
                    serverMeta,
                    baseline: getGanttSyncBaseline(latest.id),
                    reason: 'startup_mismatch',
                    analysis
                  }
                });
                return;
              }

              // Content matches: unlock and record baseline.
              finishSyncedAdoption(serverMilestones, resolvedEpoch, {
                skipGanttSave: true,
                syncFileInfo: { path: file.path, content: file.content, modifiedMs: file.modifiedMs }
              });
            } catch (err: any) {
              // File unreadable (e.g. missing): keep write lock to avoid accidental overwrite.
              set({
                ganttFileStatus: 'error',
                ganttFileError: err?.message || '연결된 .gantt 파일을 읽을 수 없어 자동 저장을 중지했습니다.'
              });
            }
          })();
          return;
        }

        const shouldSeedEmptyRoom =
          !currentProject.sync.syncedOnce && !roomInitializedOnServer && milestones.length > 0;

        if (shouldSeedEmptyRoom) {
          runLocalYjsTransaction(() => {
            writeYMilestones(milestones, 'replace');
          });
        }

        let resolvedEpoch = serverEpoch;
        if (!resolvedEpoch) {
          resolvedEpoch = generateRoomEpoch();
          ydoc.transact(() => {
            yMetaMap.set('roomEpoch', resolvedEpoch!);
          });
        }

        const syncedMilestones = sortByGanttOrder(readYMilestones());
        finishSyncedAdoption(syncedMilestones, resolvedEpoch);
      });

      // Server explicitly deleted the open room: keep the user's local copy without recreating the room on the server.
      onRoomDeleted((room) => {
        const { currentProject, milestones } = get();
        if (!currentProject?.sync || currentProject.sync.room !== room) return;
        void clearRoomCache(room);
        const detached: ProjectData = {
          ...currentProject,
          milestones,
          sync: { serverId: NONE_SERVER_ID, room, syncedOnce: false }
        };
        persistProjectState(get, set, detached, { isSyncConnected: false });
        connectProjectRoom(get, detached);
        if (milestones.length > 0) {
          isApplyingGanttFile = true;
          try {
            runLocalYjsTransaction(() => {
              writeYMilestones(milestones, 'replace');
            });
          } finally {
            isApplyingGanttFile = false;
          }
        }
        get().addNotification({
          type: 'info',
          title: '서버 프로젝트 삭제됨',
          body: '서버에서 프로젝트가 삭제되어 이 PC 전용(로컬) 모드로 전환되었습니다.'
        });
      });

      // Subscribe to Awareness presence
      onAwarenessChange(() => {
        set({ activeEditors: getActiveEditors() });
      });

      // Reload linked .gantt / plan files if changed externally (e.g. git pull / branch switch)
      window.addEventListener('focus', () => {
        void get().refreshPlanDocs();
        void get().refreshLinkedGanttIfChanged();
      });

      window.addEventListener('beforeunload', () => {
        void flushPendingGanttSave(set, get);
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
    }

    if (isTauri()) {
      void getStartupGanttPath().then((startupPath) => {
        if (!startupPath) return;
        if (get().userProfile) {
          void get().openGanttFileFromPath(startupPath);
        } else {
          pendingStartupGanttPath = startupPath;
        }
      });
    }
  },

  saveProfile: (nickname: string, role: string, color: string, avatar?: string) => {
    const newProfile: UserProfile = {
      id: 'u-' + Date.now(),
      nickname: nickname.trim(),
      role: role.trim(),
      color,
      avatar,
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

    if (pendingStartupGanttPath) {
      const targetPath = pendingStartupGanttPath;
      pendingStartupGanttPath = null;
      void get().openGanttFileFromPath(targetPath);
    }
  },

  updateProfile: (partial: Partial<UserProfile>) => {
    const { userProfile } = get();
    if (!userProfile) return;

    const updated = { ...userProfile, ...partial };
    localStorage.setItem(STORAGE_KEY_PROFILE, JSON.stringify(updated));
    setCurrentUserProfile(getEffectiveProfile(updated, get().currentProject?.id));
    set({ userProfile: updated });
  },

  updateProjectProfile: (projectId: string, override: ProjectProfileOverride) => {
    const { userProfile, currentProject } = get();
    if (!userProfile) return;
    const before = getEffectiveProfile(userProfile, projectId);
    const updated = withProjectProfileOverride(userProfile, projectId, override);
    localStorage.setItem(STORAGE_KEY_PROFILE, JSON.stringify(updated));
    set({ userProfile: updated });
    if (currentProject?.id !== projectId) return;

    applyProfileForProject(updated, projectId);
    const after = getEffectiveProfile(updated, projectId);
    // The user's own member entry follows the name, role and color chosen for this project.
    const member = currentProject.members.find(m => m.name === before.nickname);
    const nameFree = after.nickname === before.nickname || !currentProject.members.some(m => m.name === after.nickname);
    if (member && nameFree && (after.nickname !== before.nickname || after.role !== member.role || after.color !== member.color)) {
      get().updateTeamMember(before.nickname, {
        ...member,
        name: after.nickname,
        role: after.role || member.role,
        color: after.color
      });
    } else if (!member && after.nickname.trim() && !currentProject.members.some(m => m.name === after.nickname.trim())) {
      get().addTeamMember({
        name: after.nickname.trim(),
        role: after.role?.trim() || '팀원',
        color: after.color || '#4f46e5'
      });
    }
  },

  addServerBookmark: (name: string, url: string, token: string) => {
    const { serverBookmarks } = get();
    const existing = serverBookmarks.find(b => serverKey(b.url) === serverKey(url));
    const bookmark: ServerBookmark = existing
      ? { ...existing, name: name.trim() || existing.name, token: token.trim() }
      : {
          id: 'srv-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
          name: name.trim() || url.trim(),
          url: url.trim(),
          token: token.trim()
        };
    const next = existing
      ? serverBookmarks.map(b => (b.id === existing.id ? bookmark : b))
      : [...serverBookmarks, bookmark];
    saveServerBookmarks(next);
    set({ serverBookmarks: next });
    return bookmark;
  },

  removeServerBookmark: (id: string) => {
    const { serverBookmarks, projects, currentProject } = get();
    const nextBookmarks = serverBookmarks.filter(b => b.id !== id);
    saveServerBookmarks(nextBookmarks);
    const affected = projects.some(p => p.sync?.serverId === id);
    if (!affected) {
      set({ serverBookmarks: nextBookmarks });
      return;
    }
    const nextProjects = projects.map(p =>
      p.sync?.serverId === id
        ? { ...p, sync: { serverId: NONE_SERVER_ID, room: p.sync.room, syncedOnce: false } }
        : p
    );
    try {
      localStorage.setItem(STORAGE_KEY_PROJECTS, JSON.stringify(nextProjects));
    } catch {}
    const nextCurrent =
      currentProject?.sync?.serverId === id
        ? nextProjects.find(p => p.id === currentProject.id) || currentProject
        : currentProject;
    set({ serverBookmarks: nextBookmarks, projects: nextProjects, currentProject: nextCurrent });
    if (nextCurrent && currentProject?.sync?.serverId === id) {
      set({ isSyncConnected: false });
      connectProjectRoom(get, nextCurrent);
      if (nextCurrent.milestones.length > 0) {
        isApplyingGanttFile = true;
        try {
          runLocalYjsTransaction(() => {
            writeYMilestones(nextCurrent.milestones, 'replace');
          });
        } finally {
          isApplyingGanttFile = false;
        }
      }
    }
  },

  setProjectServer: (serverId: string, options?: { deletePreviousLocalRoom?: boolean }) => {
    const { currentProject, milestones, serverBookmarks } = get();
    if (!currentProject?.sync || currentProject.sync.serverId === serverId) return;
    const prevServerId = currentProject.sync.serverId;
    const room = currentProject.sync.room;

    // Notify local server when disconnecting so MCP can warn about stale room data, or delete room if requested.
    if (prevServerId === LOCAL_SERVER_ID && serverId !== LOCAL_SERVER_ID) {
      const localSrv = resolveServer(LOCAL_SERVER_ID, serverBookmarks, localServerToken(get));
      if (localSrv) {
        if (options?.deletePreviousLocalRoom) {
          void deleteServerProject(localSrv.url, localSrv.token, room).catch(() => {});
        } else {
          const linkedPath = getProjectGanttPath(currentProject.id);
          if (linkedPath) {
            void reportServerRoomFileLink(localSrv.url, localSrv.token, room, {
              ganttPath: linkedPath,
              appConnected: false
            });
          }
        }
      }
    }

    // Clear the previous server's IndexedDB updates so old Y.Doc lineage cannot pollute the target room.
    deactivateRoom();
    void clearRoomCache(room);
    const hasLinkedFile = Boolean(isTauri() && getProjectGanttPath(currentProject.id));
    if (serverId !== NONE_SERVER_ID && hasLinkedFile) {
      ganttAwaitingServerVerify.add(currentProject.id);
      clearPendingGanttSave(currentProject.id);
    } else {
      ganttAwaitingServerVerify.delete(currentProject.id);
    }
    ganttWriteLockedProjects.delete(currentProject.id);
    const updated: ProjectData = {
      ...currentProject,
      milestones,
      sync: { serverId, room, syncedOnce: false }
    };
    persistProjectState(get, set, updated, { ganttSyncConflict: null }, { saveGantt: serverId === NONE_SERVER_ID });
    if (serverId === NONE_SERVER_ID) set({ isSyncConnected: false });
    connectProjectRoom(get, updated);
    if (serverId === NONE_SERVER_ID && milestones.length > 0) {
      isApplyingGanttFile = true;
      try {
        runLocalYjsTransaction(() => {
          writeYMilestones(milestones, 'replace');
        });
      } finally {
        isApplyingGanttFile = false;
      }
    }
  },

  dismissGanttConflict: () => {
    set({ ganttSyncConflict: null });
  },

  resolveGanttConflict: async (mode, mergeChoices) => {
    const conflict = get().ganttSyncConflict;
    const { currentProject, serverBookmarks, userProfile } = get();
    if (!conflict || !currentProject || currentProject.id !== conflict.projectId) {
      return { ok: false, message: '해결할 동기화 충돌이 없습니다.' };
    }

    const link = currentProject.sync;
    const server = link && link.serverId !== NONE_SERVER_ID
      ? resolveServer(link.serverId, serverBookmarks, localServerToken(get))
      : null;

    let backupPath: string | null = null;
    try {
      if (mode === 'use_file') {
        const fileProject = conflict.fileProject;
        const nextMilestones = sortByGanttOrder(fileProject.milestones);
        let newEpoch = generateRoomEpoch();

        if (server && link) {
          try {
            const replaced = await replaceServerRoomSnapshot(server.url, server.token, link.room, {
              milestones: nextMilestones,
              meta: projectMetaEntries(fileProject),
              ganttFileLink: {
                ganttPath: conflict.filePath,
                contentHash: conflict.fileHash,
                syncedAt: new Date().toISOString()
              }
            });
            newEpoch = replaced.roomEpoch;
          } catch {
            // Fallback for servers that do not yet expose /api/room/replace (e.g. older remote servers)
            runLocalYjsTransaction(() => {
              writeYMilestones(nextMilestones, 'replace');
              const entries = projectMetaEntries(fileProject);
              for (const key of PROJECT_META_KEYS) yMetaMap.set(key, entries[key]);
              yMetaMap.set('roomEpoch', newEpoch);
            });
          }
          await clearRoomCache(link.room);
        } else {
          runLocalYjsTransaction(() => {
            writeYMilestones(nextMilestones, 'replace');
          });
        }

        const nextMembers = ensureMemberForProfile(fileProject.members, userProfile, fileProject.id);
        const nextProject: ProjectData = {
          ...fileProject,
          members: nextMembers,
          milestones: nextMilestones,
          ...(link ? { sync: { ...link, syncedOnce: true, roomEpoch: newEpoch } } : {})
        };
        ganttWriteLockedProjects.delete(nextProject.id);
        const fileStat = await readGanttFile(conflict.filePath).catch(() => null);
        recordGanttBaselineAndNotifyServer(
          get,
          nextProject,
          conflict.filePath,
          fileStat?.content ?? conflict.fileContent,
          fileStat?.modifiedMs ?? Date.now()
        );
        const bounds = computeProjectBounds(nextMilestones, nextProject);
        persistProjectState(
          get,
          set,
          nextProject,
          {
            milestones: nextMilestones,
            timelineStartStr: bounds.startDate,
            totalDays: bounds.totalDays,
            ganttSyncConflict: null,
            ganttFileStatus: 'saved',
            ganttFileError: null
          },
          { saveGantt: false }
        );
        if (server && link) connectProjectRoom(get, nextProject);
        void get().refreshPlanDocs();
        return { ok: true, message: '.gantt 파일 내용으로 서버 방을 교체했습니다.' };
      }

      if (mode === 'use_server') {
        backupPath = await backupGanttFile(conflict.projectId, conflict.filePath, 'before-server-overwrite');
        const nextMilestones = sortByGanttOrder(conflict.serverMilestones);
        const baseMembers = conflict.serverMeta?.members ?? currentProject.members;
        const nextMembers = ensureMemberForProfile(baseMembers, userProfile, currentProject.id);
        const nextProject: ProjectData = {
          ...currentProject,
          ...(conflict.serverMeta ?? {}),
          members: nextMembers,
          milestones: nextMilestones,
          ...(link ? { sync: { ...link, syncedOnce: true } } : {}),
          updatedAt: getTodayStr()
        };
        const content = serializeProjectForGanttFile(nextProject);
        const modifiedMs = await writeGanttFile(conflict.filePath, content);
        ganttWriteLockedProjects.delete(nextProject.id);
        recordGanttBaselineAndNotifyServer(get, nextProject, conflict.filePath, content, modifiedMs);
        const bounds = computeProjectBounds(nextMilestones, nextProject);
        persistProjectState(
          get,
          set,
          nextProject,
          {
            milestones: nextMilestones,
            timelineStartStr: bounds.startDate,
            totalDays: bounds.totalDays,
            ganttSyncConflict: null,
            ganttFileStatus: 'saved',
            ganttFileError: null
          },
          { saveGantt: false }
        );
        void get().refreshPlanDocs();
        return {
          ok: true,
          message: backupPath
            ? `기존 .gantt를 자동 백업한 뒤 서버 내용으로 저장했습니다.`
            : '서버 내용으로 .gantt 파일을 저장했습니다.',
          backupPath
        };
      }

      // mode === 'merge'
      backupPath = await backupGanttFile(conflict.projectId, conflict.filePath, 'before-merge');
      const mergedMilestones = buildMergedMilestones(
        conflict.fileProject.milestones,
        conflict.serverMilestones,
        conflict.analysis,
        mergeChoices || {}
      );
      const nextMembers = ensureMemberForProfile(conflict.fileProject.members, userProfile, conflict.fileProject.id);
      const mergedProjectBase: ProjectData = {
        ...conflict.fileProject,
        members: nextMembers,
        milestones: mergedMilestones,
        updatedAt: getTodayStr()
      };
      const content = serializeProjectForGanttFile(mergedProjectBase);
      const contentHash = computeGanttContentHash(content);
      let newEpoch = generateRoomEpoch();

      if (server && link) {
        try {
          const replaced = await replaceServerRoomSnapshot(server.url, server.token, link.room, {
            milestones: mergedMilestones,
            meta: projectMetaEntries(mergedProjectBase),
            ganttFileLink: {
              ganttPath: conflict.filePath,
              contentHash,
              syncedAt: new Date().toISOString()
            }
          });
          newEpoch = replaced.roomEpoch;
        } catch {
          runLocalYjsTransaction(() => {
            writeYMilestones(mergedMilestones, 'replace');
            const entries = projectMetaEntries(mergedProjectBase);
            for (const key of PROJECT_META_KEYS) yMetaMap.set(key, entries[key]);
            yMetaMap.set('roomEpoch', newEpoch);
          });
        }
        await clearRoomCache(link.room);
      } else {
        runLocalYjsTransaction(() => {
          writeYMilestones(mergedMilestones, 'replace');
        });
      }

      const modifiedMs = await writeGanttFile(conflict.filePath, content);
      const nextProject: ProjectData = {
        ...mergedProjectBase,
        ...(link ? { sync: { ...link, syncedOnce: true, roomEpoch: newEpoch } } : {})
      };
      ganttWriteLockedProjects.delete(nextProject.id);
      recordGanttBaselineAndNotifyServer(get, nextProject, conflict.filePath, content, modifiedMs);
      const bounds = computeProjectBounds(mergedMilestones, nextProject);
      persistProjectState(
        get,
        set,
        nextProject,
        {
          milestones: mergedMilestones,
          timelineStartStr: bounds.startDate,
          totalDays: bounds.totalDays,
          ganttSyncConflict: null,
          ganttFileStatus: 'saved',
          ganttFileError: null
        },
        { saveGantt: false }
      );
      if (server && link) connectProjectRoom(get, nextProject);
      void get().refreshPlanDocs();
      return {
        ok: true,
        message: `병합 결과(${mergedMilestones.length}개)를 .gantt 파일과 서버 방에 모두 반영했습니다.`,
        backupPath
      };
    } catch (err: any) {
      return { ok: false, message: err?.message || '동기화 충돌 해결 중 오류가 발생했습니다.', backupPath };
    }
  },

  reseedServerFromGantt: async () => {
    const { currentProject, serverBookmarks, userProfile } = get();
    if (!currentProject) return { ok: false, message: '열려 있는 프로젝트가 없습니다.' };
    const link = currentProject.sync;
    if (!link || link.serverId === NONE_SERVER_ID) {
      return { ok: false, message: '연결된 서버가 없습니다.' };
    }
    const filePath = getProjectGanttPath(currentProject.id);
    if (!filePath || !isTauri()) {
      return { ok: false, message: '연결된 .gantt 파일이 없습니다.' };
    }
    const server = resolveServer(link.serverId, serverBookmarks, localServerToken(get));
    if (!server) return { ok: false, message: '서버 연결 정보를 찾을 수 없습니다.' };

    try {
      const file = await readGanttFile(filePath);
      const parsed = parseGanttFileContent(file.content);
      if (!parsed) return { ok: false, message: '.gantt 파일 형식이 올바르지 않습니다.' };
      const fileProject = mergePreservedProjectFields(parsed, currentProject.id, currentProject);
      const nextMilestones = sortByGanttOrder(fileProject.milestones);
      const contentHash = computeGanttContentHash(file.content);
      const replaced = await replaceServerRoomSnapshot(server.url, server.token, link.room, {
        milestones: nextMilestones,
        meta: projectMetaEntries(fileProject),
        ganttFileLink: {
          ganttPath: file.path,
          contentHash,
          syncedAt: new Date().toISOString()
        }
      });
      await clearRoomCache(link.room);
      const nextMembers = ensureMemberForProfile(fileProject.members, userProfile, fileProject.id);
      const nextProject: ProjectData = {
        ...fileProject,
        members: nextMembers,
        milestones: nextMilestones,
        sync: { ...link, syncedOnce: true, roomEpoch: replaced.roomEpoch }
      };
      ganttWriteLockedProjects.delete(nextProject.id);
      recordGanttBaselineAndNotifyServer(get, nextProject, file.path, file.content, file.modifiedMs);
      const bounds = computeProjectBounds(nextMilestones, nextProject);
      persistProjectState(
        get,
        set,
        nextProject,
        {
          milestones: nextMilestones,
          timelineStartStr: bounds.startDate,
          totalDays: bounds.totalDays,
          ganttSyncConflict: null,
          ganttFileStatus: 'saved',
          ganttFileError: null
        },
        { saveGantt: false }
      );
      connectProjectRoom(get, nextProject);
      return { ok: true, message: `서버 방('${link.room}')을 .gantt 파일(${nextMilestones.length}개)로 다시 채웠습니다.` };
    } catch (err: any) {
      return { ok: false, message: err?.message || '서버 방 재동기화에 실패했습니다.' };
    }
  },

  pushIntegrationsToRemoteServer: async () => {
    const { currentProject, serverBookmarks, integrationSettings, userProfile } = get();
    const link = currentProject?.sync;
    if (!currentProject || !link || link.serverId === NONE_SERVER_ID) {
      return { ok: false, message: '연결된 원격 서버가 없습니다.' };
    }
    const server = resolveServer(link.serverId, serverBookmarks, localServerToken(get));
    if (!server) return { ok: false, message: '서버 정보를 찾을 수 없습니다.' };
    try {
      const baseUrl = getSyncHttpBaseUrl(server.url);
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        'X-Hotaru-Room': link.room
      };
      if (server.token) headers.Authorization = `Bearer ${server.token}`;
      const res = await fetchWithTimeout(
        `${baseUrl}/api/integrations/config`,
        {
          method: 'POST',
          headers,
          body: JSON.stringify({
            github: { token: integrationSettings.github.token, repo: integrationSettings.github.repo },
            notion: { token: integrationSettings.notion.token, databaseId: integrationSettings.notion.databaseId },
            ...(userProfile?.nickname ? { currentUserName: userProfile.nickname } : {}),
            projectName: currentProject.name,
            targetLaunchDate: currentProject.targetLaunchDate
          })
        },
        10000
      );
      if (!res.ok) {
        if (res.status === 401) return { ok: false, message: 'API Token이 서버와 일치하지 않습니다. (HTTP 401)' };
        if (res.status === 403) return { ok: false, message: '서버가 이 앱의 접속을 허용하지 않습니다. (HTTP 403)' };
        let detail = '';
        try {
          const errBody = await res.json();
          if (typeof errBody?.error === 'string' && errBody.error.trim()) detail = `: ${errBody.error.trim()}`;
        } catch {}
        return { ok: false, message: `서버 저장 실패 (HTTP ${res.status})${detail}` };
      }
      return { ok: true, message: `'${server.name}' 서버에 GitHub/Notion 연동 설정을 저장했습니다.` };
    } catch (err: any) {
      return { ok: false, message: err?.message || '원격 서버에 연동 설정을 저장하지 못했습니다.' };
    }
  },

  joinServerProject: (serverId: string, summary: ServerProjectSummary) => {
    const { projects, serverBookmarks } = get();
    if (serverId !== LOCAL_SERVER_ID) {
      const next = serverBookmarks.map(b => (b.id === serverId ? { ...b, lastRoom: summary.room } : b));
      saveServerBookmarks(next);
      set({ serverBookmarks: next });
    }

    const existing = projects.find(p => p.sync?.room === summary.room && p.sync.serverId === serverId);
    if (existing) {
      get().selectProject(existing.id);
      return;
    }

    const today = getTodayStr();
    const baseId = projectIdFromRoom(summary.room);
    const stub: ProjectData = {
      id: projects.some(p => p.id === baseId) ? `${baseId}-${Date.now().toString(36)}` : baseId,
      name: summary.name || summary.room,
      description: summary.description || '',
      targetLaunchDate: summary.targetLaunchDate || addDays(today, 30),
      members: [],
      milestones: [],
      settings: { calendarMode: 'calendar', autoCascade: true, integrations: emptyProjectIntegrations() },
      sync: { serverId, room: summary.room },
      createdAt: today,
      updatedAt: today
    };
    persistProjectState(get, set, stub, {}, { updateCurrentProject: false, saveGantt: false });
    applyProjectToWorkspace(get, set, stub);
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

  createProject: (name, targetDate, description, templateType, ganttFilePath) => {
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

    newProj.settings = { ...newProj.settings, integrations: emptyProjectIntegrations() };

    const updatedProjects = [newProj, ...projects];
    try {
      localStorage.setItem(STORAGE_KEY_PROJECTS, JSON.stringify(updatedProjects));
    } catch {}

    let updatedPaths = get().ganttFilePaths;
    if (ganttFilePath && ganttFilePath.trim()) {
      updatedPaths = setProjectGanttPath(newProj.id, ganttFilePath.trim());
    }

    set({ projects: updatedProjects, ganttFilePaths: updatedPaths });
    applyProjectToWorkspace(get, set, newProj);

    if (ganttFilePath && ganttFilePath.trim()) {
      void get().saveLinkedGanttFileNow();
    }
  },

  selectProject: (projectId: string) => {
    const { projects } = get();
    const target = projects.find(p => p.id === projectId);
    if (!target) return;

    applyProjectToWorkspace(get, set, target);

    // Reload the linked .gantt file from disk for non-remote projects so offline/local sessions
    // immediately see the latest git-pulled file; if a sync server connects, onRoomSynced still verifies both.
    if (isTauri() && !isRemoteSyncServer(target.sync) && getProjectGanttPath(projectId)) {
      void get().reloadLinkedGanttFile(projectId);
    }
  },

  deleteProject: (projectId: string) => {
    const { projects, currentProject } = get();
    const targetProject = projects.find(p => p.id === projectId);
    clearPendingGanttSave(projectId);
    const updatedPaths = setProjectGanttPath(projectId, null);
    const filtered = projects.filter(p => p.id !== projectId);
    try {
      localStorage.setItem(STORAGE_KEY_PROJECTS, JSON.stringify(filtered));
    } catch {}

    if (currentProject?.id === projectId) {
      setActiveEditingMilestone(null);
      deactivateRoom();
      set({
        projects: filtered,
        ganttFilePaths: updatedPaths,
        currentProject: null,
        currentView: 'project_hub',
        selectedId: null,
        simulationMode: false,
        cascadeInfo: {},
        ganttFileStatus: 'idle',
        ganttFileError: null
      });
    } else {
      set({ projects: filtered, ganttFilePaths: updatedPaths });
    }

    const room = targetProject?.sync?.room;
    if (room && !filtered.some(p => p.sync?.room === room)) {
      void clearRoomCache(room);
    }
  },

  updateProjectMeta: (partial: Partial<ProjectData>) => {
    const { currentProject, milestones } = get();
    if (!currentProject) return;

    const nextMilestones = partial.milestones ?? milestones;
    const updated = {
      ...currentProject,
      ...partial,
      milestones: nextMilestones,
      updatedAt: getTodayStr()
    };

    if (partial.milestones) {
      runLocalYjsTransaction(() => {
        writeYMilestones(nextMilestones, 'replace');
      });
    }

    const bounds = computeProjectBounds(nextMilestones, updated);

    persistProjectState(get, set, updated, {
      milestones: nextMilestones,
      timelineStartStr: bounds.startDate,
      totalDays: bounds.totalDays
    });
  },

  returnToHub: () => {
    // Save current workspace state into projects list before returning
    const { currentProject, milestones } = get();
    if (currentProject) {
      const updated = {
        ...currentProject,
        milestones,
        updatedAt: getTodayStr()
      };
      persistProjectState(get, set, updated, {}, { updateCurrentProject: false });
      void flushPendingGanttSave(set, get);
    }

    setActiveEditingMilestone(null);
    deactivateRoom();
    set({
      currentView: 'project_hub',
      currentProject: null,
      selectedId: null,
      simulationMode: false,
      cascadeInfo: {},
      ganttFileStatus: 'idle',
      ganttFileError: null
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

    const jsonStr = serializeProjectForGanttFile(dataToExport);
    const linkedPath = getProjectGanttPath(currentProject.id);
    const defaultFilename = `${currentProject.name.replace(/\s+/g, '_')}_${getTodayStr()}.gantt`;

    if (typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window) {
      try {
        const { save } = await import('@tauri-apps/plugin-dialog');
        const filePath = await save({
          defaultPath: linkedPath || defaultFilename,
          filters: [
            { name: 'Hotaru Gantt Project', extensions: ['gantt', 'json'] }
          ]
        });
        if (filePath) {
          const modifiedMs = await writeGanttFile(filePath, jsonStr);
          lastKnownGanttState.set(normalizeGanttPathKey(filePath), {
            content: jsonStr,
            modifiedMs,
            hash: computeGanttContentHash(jsonStr)
          });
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
    const parsed = parseGanttFileContent(jsonText);
    if (!parsed) return false;

    const { projects } = get();
    const existingById = projects.find(p => p.id === parsed.id);
    const projectToOpen: ProjectData = existingById
      ? { ...parsed, id: `proj-${Date.now()}` }
      : parsed;

    const updatedProjects = [projectToOpen, ...projects];
    try {
      localStorage.setItem(STORAGE_KEY_PROJECTS, JSON.stringify(updatedProjects));
    } catch {}

    set({ projects: updatedProjects });
    get().selectProject(projectToOpen.id);
    return true;
  },

  openGanttFileFromPath: async (filePath: string) => {
    try {
      const file = await readGanttFile(filePath);
      const parsed = parseGanttFileContent(file.content);
      if (!parsed) {
        return { success: false, message: '올바른 .gantt 또는 .json 프로젝트 파일이 아닙니다.' };
      }

      const { projects } = get();
      const validIds = new Set(projects.map(p => p.id));
      const linkedExistingId = findProjectIdByGanttPath(file.path, validIds);

      let targetId = linkedExistingId || parsed.id;
      if (!linkedExistingId) {
        const colliding = projects.find(p => p.id === targetId);
        if (colliding) {
          const collidingPath = getProjectGanttPath(colliding.id);
          if (collidingPath && normalizeGanttPathKey(collidingPath) !== normalizeGanttPathKey(file.path)) {
            targetId = `proj-${Date.now()}`;
          }
        }
      }

      const existingProject = projects.find(p => p.id === targetId);
      const projectData = mergePreservedProjectFields(parsed, targetId, existingProject);

      const updatedPaths = setProjectGanttPath(projectData.id, file.path);
      lastKnownGanttState.set(normalizeGanttPathKey(file.path), {
        content: file.content,
        modifiedMs: file.modifiedMs,
        hash: computeGanttContentHash(file.content)
      });

      const exists = projects.some(p => p.id === projectData.id);
      const updatedProjects = exists
        ? projects.map(p => (p.id === projectData.id ? projectData : p))
        : [projectData, ...projects];
      try {
        localStorage.setItem(STORAGE_KEY_PROJECTS, JSON.stringify(updatedProjects));
      } catch {}

      set({ projects: updatedProjects, ganttFilePaths: updatedPaths });
      applyProjectToWorkspace(get, set, projectData);
      return { success: true, message: '프로젝트 간트 파일을 열었습니다.' };
    } catch (err: any) {
      return { success: false, message: err?.message || '간트 파일을 여는 중 오류가 발생했습니다.' };
    }
  },

  linkProjectGanttFile: async (filePath: string, mode: 'save_current' | 'load_from_file') => {
    const { currentProject, milestones } = get();
    if (!currentProject) {
      return { success: false, message: '열려 있는 프로젝트가 없습니다.' };
    }

    clearPendingGanttSave(currentProject.id);

    if (mode === 'load_from_file') {
      try {
        const file = await readGanttFile(filePath);
        const parsed = parseGanttFileContent(file.content);
        if (!parsed) {
          return { success: false, message: '올바른 .gantt 또는 .json 프로젝트 파일이 아닙니다.' };
        }
        const updatedPaths = setProjectGanttPath(currentProject.id, file.path);
        const updatedProject = mergePreservedProjectFields(parsed, currentProject.id, currentProject);
        lastKnownGanttState.set(normalizeGanttPathKey(file.path), {
          content: file.content,
          modifiedMs: file.modifiedMs,
          hash: computeGanttContentHash(file.content)
        });
        persistProjectState(get, set, updatedProject, { ganttFilePaths: updatedPaths }, { saveGantt: false });
        applyProjectToWorkspace(get, set, updatedProject);
        return { success: true, message: '연결된 간트 파일에서 프로젝트를 불러왔습니다.' };
      } catch (err: any) {
        const message = err?.message || '간트 파일을 불러오지 못했습니다.';
        set({ ganttFileStatus: 'error', ganttFileError: message });
        return { success: false, message };
      }
    }

    const updatedPaths = setProjectGanttPath(currentProject.id, filePath);
    const snapshot: ProjectData = {
      ...currentProject,
      milestones,
      updatedAt: getTodayStr()
    };
    const content = serializeProjectForGanttFile(snapshot);
    set({ ganttFilePaths: updatedPaths, ganttFileStatus: 'saving', ganttFileError: null });
    try {
      const modifiedMs = await writeGanttFile(filePath, content);
      recordGanttBaselineAndNotifyServer(get, snapshot, filePath, content, modifiedMs);
      persistProjectState(
        get,
        set,
        snapshot,
        { ganttFilePaths: updatedPaths, ganttFileStatus: 'saved', ganttFileError: null },
        { saveGantt: false }
      );
      return { success: true, message: '간트 파일을 연결하고 현재 일정을 저장했습니다.' };
    } catch (err: any) {
      const message = err?.message || '간트 파일 저장에 실패했습니다.';
      set({ ganttFileStatus: 'error', ganttFileError: message });
      return { success: false, message };
    }
  },

  unlinkProjectGanttFile: () => {
    const { currentProject, serverBookmarks } = get();
    if (!currentProject) return;
    clearPendingGanttSave(currentProject.id);
    ganttWriteLockedProjects.delete(currentProject.id);
    setGanttSyncBaseline(currentProject.id, null);
    if (currentProject.sync?.serverId === LOCAL_SERVER_ID) {
      const localSrv = resolveServer(LOCAL_SERVER_ID, serverBookmarks, localServerToken(get));
      if (localSrv) {
        void reportServerRoomFileLink(localSrv.url, localSrv.token, currentProject.sync.room, { clear: true });
      }
    }
    const updatedPaths = setProjectGanttPath(currentProject.id, null);
    set({
      ganttFilePaths: updatedPaths,
      ganttFileStatus: 'idle',
      ganttFileError: null,
      ganttSyncConflict: null
    });
  },

  reloadLinkedGanttFile: async (projectId?: string) => {
    const targetId = projectId || get().currentProject?.id;
    if (!targetId || !isTauri()) return { success: false, message: '연결된 프로젝트가 없습니다.' };
    const filePath = getProjectGanttPath(targetId);
    if (!filePath) return { success: false, message: '연결된 간트 파일이 없습니다.' };

    try {
      const file = await readGanttFile(filePath);
      const parsed = parseGanttFileContent(file.content);
      if (!parsed) {
        const message = '연결된 간트 파일 형식이 올바르지 않습니다.';
        set({ ganttFileStatus: 'error', ganttFileError: message });
        return { success: false, message };
      }

      const key = normalizeGanttPathKey(file.path);
      lastKnownGanttState.set(key, {
        content: file.content,
        modifiedMs: file.modifiedMs,
        hash: computeGanttContentHash(file.content)
      });

      const existingProject =
        get().projects.find(p => p.id === targetId) ??
        (get().currentProject?.id === targetId ? get().currentProject : null);
      const updatedProject = mergePreservedProjectFields(parsed, targetId, existingProject);

      const isActiveProject = get().currentProject?.id === targetId;
      persistProjectState(
        get,
        set,
        updatedProject,
        {},
        { saveGantt: false, updateCurrentProject: isActiveProject }
      );

      if (isActiveProject) {
        applyProjectToWorkspace(get, set, updatedProject);
      }
      return { success: true };
    } catch (err: any) {
      const message = err?.message || '연결된 간트 파일을 읽을 수 없습니다.';
      if (get().currentProject?.id === targetId) {
        set({ ganttFileStatus: 'error', ganttFileError: message });
      }
      return { success: false, message };
    }
  },

  refreshLinkedGanttIfChanged: async () => {
    const { currentProject, simulationMode, ganttSyncConflict } = get();
    if (!currentProject || simulationMode || !isTauri()) return;
    if (ganttSyncConflict?.projectId === currentProject.id) return;
    if (pendingGanttSave && pendingGanttSave.projectId === currentProject.id) return;

    const filePath = getProjectGanttPath(currentProject.id);
    if (!filePath) return;

    try {
      const file = await readGanttFile(filePath);
      const key = normalizeGanttPathKey(file.path);
      const fileHash = computeGanttContentHash(file.content);
      const lastKnown = lastKnownGanttState.get(key);
      const baseline = getGanttSyncBaseline(currentProject.id);

      if (lastKnown && file.modifiedMs <= lastKnown.modifiedMs && lastKnown.hash === fileHash) {
        return;
      }
      if (lastKnown && lastKnown.hash === fileHash) {
        lastKnownGanttState.set(key, { content: file.content, modifiedMs: file.modifiedMs, hash: fileHash });
        return;
      }
      if (!lastKnown && baseline && baseline.contentHash === fileHash) {
        lastKnownGanttState.set(key, { content: file.content, modifiedMs: file.modifiedMs, hash: fileHash });
        return;
      }

      const parsed = parseGanttFileContent(file.content);
      if (!parsed) return;

      const fileProject = mergePreservedProjectFields(parsed, currentProject.id, currentProject);
      const isActivelySyncedWithServer = Boolean(
        currentProject.sync &&
        currentProject.sync.serverId !== NONE_SERVER_ID &&
        (get().isSyncConnected || currentProject.sync.syncedOnce)
      );

      if (isActivelySyncedWithServer) {
        const currentMilestones = sortByGanttOrder(get().milestones);
        const analysis = analyzeGanttServerConflict(fileProject, currentMilestones, currentProject);
        if (analysis.hasDifference) {
          ganttWriteLockedProjects.add(currentProject.id);
          clearPendingGanttSave(currentProject.id);
          set({
            ganttFileStatus: 'conflict',
            ganttFileError: '외부에서 .gantt 파일이 변경되었습니다. 사용할 버전을 선택해주세요.',
            ganttSyncConflict: {
              projectId: currentProject.id,
              filePath: file.path,
              fileContent: file.content,
              fileHash,
              fileProject,
              serverMilestones: currentMilestones,
              serverMeta: readRemoteProjectMeta(currentProject.settings),
              baseline,
              reason: 'external_change',
              analysis
            }
          });
          return;
        }
        recordGanttBaselineAndNotifyServer(get, currentProject, file.path, file.content, file.modifiedMs);
        return;
      }

      // Offline-only (NONE_SERVER_ID) project: reload cleanly from disk.
      lastKnownGanttState.set(key, { content: file.content, modifiedMs: file.modifiedMs, hash: fileHash });
      setGanttSyncBaseline(currentProject.id, {
        filePath: file.path,
        contentHash: fileHash,
        syncedAt: new Date().toISOString(),
        milestoneCount: fileProject.milestones.length
      });
      persistProjectState(get, set, fileProject, {}, { saveGantt: false });
      applyProjectToWorkspace(get, set, fileProject);
    } catch {
      // Ignore transient focus read errors
    }
  },

  saveLinkedGanttFileNow: async () => {
    const { currentProject, milestones } = get();
    if (!currentProject || !isTauri()) return { success: false, message: '연결된 프로젝트가 없습니다.' };
    if (isGanttWriteLocked(currentProject.id, get)) {
      return { success: false, message: '동기화 충돌을 먼저 해결해야 간트 파일을 저장할 수 있습니다.' };
    }
    const filePath = getProjectGanttPath(currentProject.id);
    if (!filePath) return { success: false, message: '연결된 간트 파일이 없습니다.' };

    const snapshot: ProjectData = {
      ...currentProject,
      milestones,
      updatedAt: getTodayStr()
    };
    const content = serializeProjectForGanttFile(snapshot);
    clearPendingGanttSave(currentProject.id);
    pendingGanttSave = { projectId: currentProject.id, filePath, content, milestoneCount: milestones.length };
    lastKnownGanttState.delete(normalizeGanttPathKey(filePath));
    set({ ganttFileStatus: 'saving', ganttFileError: null });
    return flushPendingGanttSave(set, get);
  },

  addTeamMember: (member: TeamMember) => {
    const { currentProject } = get();
    if (!currentProject) return;

    if (currentProject.members.some(m => m.name === member.name)) return;
    const newMembers = [...currentProject.members, member];
    get().updateProjectMeta({ members: newMembers });
  },

  addCustomCategory: (name: string) => {
    const { currentProject } = get();
    const trimmed = name.trim();
    if (!currentProject || !trimmed) return;
    const current = currentProject.customCategories || [];
    if (current.includes(trimmed)) return;
    get().updateProjectMeta({ customCategories: [...current, trimmed] });
  },

  deleteCustomCategory: (name: string) => {
    const { currentProject, milestones, filterFeature } = get();
    if (!currentProject) return;
    const nextCustom = (currentProject.customCategories || []).filter(c => c !== name);
    const hasAffectedMilestone = milestones.some(m => m.category?.trim() === name);
    const nextMilestones = hasAffectedMilestone
      ? milestones.map(m => {
          if (m.category?.trim() !== name) return m;
          const copy = { ...m, updatedAt: new Date().toISOString() };
          delete copy.category;
          return copy;
        })
      : undefined;

    get().updateProjectMeta({
      customCategories: nextCustom,
      ...(nextMilestones ? { milestones: nextMilestones } : {})
    });
    if (filterFeature === name) {
      set({ filterFeature: 'all' });
    }
  },

  updateTeamMember: (oldName: string, updated: TeamMember) => {
    const { currentProject, milestones } = get();
    if (!currentProject) return;

    const newMembers = currentProject.members.map(m => (m.name === oldName ? updated : m));
    // also update milestones assigned to oldName if name changed
    const newMilestones =
      oldName === updated.name
        ? milestones
        : milestones.map(m => renameOwnerInMilestone(m, oldName, updated.name));

    get().updateProjectMeta({ members: newMembers, milestones: newMilestones });
  },

  deleteTeamMember: (name: string) => {
    const { currentProject } = get();
    if (!currentProject) return;

    const newMembers = currentProject.members.filter(m => m.name !== name);
    get().updateProjectMeta({ members: newMembers });
  },

  addDivider: (input) => {
    const { currentProject } = get();
    if (!currentProject) return null;
    const date = (input.date || '').trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;

    const presetMeta = getDividerPresetMeta(input.preset);
    const label = ((input.label || '').trim() || presetMeta?.label || '').slice(0, 60);
    if (!label) return null;

    const existing = currentProject.dividers || [];
    const requestedId = typeof input.id === 'string' ? input.id.trim().slice(0, 60) : '';
    const id = requestedId && !existing.some(d => d.id === requestedId)
      ? requestedId
      : createDividerId(existing, presetMeta?.id);
    const color = normalizeDividerColor(input.color, presetMeta?.color ?? '#4f46e5');

    const created: TimelineDivider = {
      id,
      label,
      date,
      color,
      ...(presetMeta ? { preset: presetMeta.id } : {})
    };
    const nextDividers = sortDividers([...existing, created]);
    get().updateProjectMeta({ dividers: nextDividers });
    return created;
  },

  updateDivider: (id, patch) => {
    const { currentProject } = get();
    if (!currentProject) return;
    const existing = currentProject.dividers || [];
    const target = existing.find(d => d.id === id);
    if (!target) return;

    const nextDate = patch.date !== undefined ? patch.date.trim() : target.date;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(nextDate)) return;

    const nextLabel = patch.label !== undefined ? patch.label.trim().slice(0, 60) : target.label;
    if (!nextLabel) return;

    const nextColor = patch.color !== undefined ? normalizeDividerColor(patch.color, target.color) : target.color;
    const nextPreset = patch.preset !== undefined ? getDividerPresetMeta(patch.preset)?.id : target.preset;

    const updated: TimelineDivider = {
      id: target.id,
      label: nextLabel,
      date: nextDate,
      color: nextColor,
      ...(nextPreset ? { preset: nextPreset } : {})
    };
    const nextDividers = sortDividers(existing.map(d => (d.id === id ? updated : d)));
    get().updateProjectMeta({ dividers: nextDividers });
  },

  deleteDivider: (id: string) => {
    const { currentProject } = get();
    if (!currentProject) return;
    const existing = currentProject.dividers || [];
    const nextDividers = existing.filter(d => d.id !== id);
    if (nextDividers.length === existing.length) return;
    get().updateProjectMeta({ dividers: nextDividers });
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

  setGanttExpanded: (expanded: boolean) => {
    try {
      localStorage.setItem(STORAGE_KEY_GANTT_EXPANDED, String(expanded));
    } catch {}
    set({ ganttExpanded: expanded });
  },

  toggleGanttExpanded: () => {
    get().setGanttExpanded(!get().ganttExpanded);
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

  setFilterPhase: (phase: string | 'all') => {
    set({ filterPhase: phase });
  },

  setFilterStatus: (status: string | 'all') => {
    set({ filterStatus: status });
  },

  resetFilters: () => {
    set({ searchQuery: '', filterOwner: 'all', filterFeature: 'all', filterTask: 'all', filterPhase: 'all', filterStatus: 'all' });
  },

  undo: () => {
    const { undoStack, milestones, redoStack, currentProject } = get();
    if (undoStack.length === 0) return;

    const prevMilestones = undoStack[undoStack.length - 1];
    const newUndo = undoStack.slice(0, -1);
    const newRedo = [milestones, ...redoStack];

    runLocalYjsTransaction(() => {
      writeYMilestones(prevMilestones, 'replace');
    });

    const bounds = computeProjectBounds(prevMilestones, currentProject);
    const nextState: Partial<MilestoneStoreState> = {
      milestones: prevMilestones,
      undoStack: newUndo,
      redoStack: newRedo,
      cascadeInfo: {},
      timelineStartStr: bounds.startDate,
      totalDays: bounds.totalDays
    };

    if (currentProject) {
      persistProjectState(
        get,
        set,
        { ...currentProject, milestones: prevMilestones, updatedAt: getTodayStr() },
        nextState
      );
    } else {
      set(nextState);
    }
  },

  redo: () => {
    const { redoStack, milestones, undoStack, currentProject } = get();
    if (redoStack.length === 0) return;

    const nextMilestones = redoStack[0];
    const newRedo = redoStack.slice(1);
    const newUndo = [...undoStack, milestones];

    runLocalYjsTransaction(() => {
      writeYMilestones(nextMilestones, 'replace');
    });

    const bounds = computeProjectBounds(nextMilestones, currentProject);
    const nextState: Partial<MilestoneStoreState> = {
      milestones: nextMilestones,
      undoStack: newUndo,
      redoStack: newRedo,
      cascadeInfo: {},
      timelineStartStr: bounds.startDate,
      totalDays: bounds.totalDays
    };

    if (currentProject) {
      persistProjectState(
        get,
        set,
        { ...currentProject, milestones: nextMilestones, updatedAt: getTodayStr() },
        nextState
      );
    } else {
      set(nextState);
    }
  },

  updateMilestone: (
    id: string,
    partial: Partial<Milestone>,
    triggerCascade = false,
    options?: { touchUpdatedAt?: boolean }
  ) => {
    const { milestones } = get();
    const target = milestones.find(m => m.id === id);
    if (!target) return;

    const preDates: Record<string, { startDate: string; endDate: string }> = {};
    milestones.forEach(m => {
      preDates[m.id] = { startDate: m.startDate, endDate: m.endDate };
    });

    const resolvedOwners = resolveOwnersPatch(target, partial);
    const normalizedPartial = resolvedOwners ? { ...partial, ...resolvedOwners } : partial;
    const touchUpdatedAt = options?.touchUpdatedAt !== false;
    const rawUpdated = touchUpdatedAt
      ? { ...target, ...partial, updatedAt: new Date().toISOString() }
      : { ...target, ...partial };
    const updated = resolvedOwners ? applyOwnersFields(rawUpdated, resolvedOwners) : rawUpdated;
    const newMilestones = milestones.map(m => (m.id === id ? updated : m));

    let cascadeResult: Record<string, CascadeResult> = {};
    if (triggerCascade) {
      cascadeResult = propagateCascade(newMilestones, [id], preDates);
    }

    commitMilestones(get, set, newMilestones, {
      cascadeInfo: { ...get().cascadeInfo, ...cascadeResult }
    });

    if (describeMilestoneChanges(target, normalizedPartial).length > 0) queueDiscordUpdate(get, id, target);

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

  renameMilestoneId: (oldId: string, newId: string) => {
    const { milestones, simulationMode, currentProject, undoStack, selectedId, cascadeInfo } = get();
    const trimmed = newId.trim();
    const error = validateMilestoneId(
      trimmed,
      milestones.map(m => m.id),
      oldId
    );
    if (error) return { ok: false, error };
    if (trimmed === oldId) return { ok: true };
    if (!milestones.some(m => m.id === oldId)) return { ok: false, error: '마일스톤을 찾을 수 없습니다.' };

    const now = new Date().toISOString();
    const nextMilestones = milestones.map(m => {
      const nextPreds = m.predecessors.includes(oldId)
        ? m.predecessors.map(p => (p === oldId ? trimmed : p))
        : m.predecessors;
      if (m.id === oldId) {
        const prevIds = Array.from(new Set([...(m.previousIds || []), oldId])).filter(pid => pid !== trimmed);
        return { ...m, id: trimmed, ...(prevIds.length > 0 ? { previousIds: prevIds } : {}), predecessors: nextPreds, updatedAt: now };
      }
      return nextPreds !== m.predecessors ? { ...m, predecessors: nextPreds, updatedAt: now } : m;
    });

    const nextCascade = { ...cascadeInfo };
    if (oldId in nextCascade) {
      nextCascade[trimmed] = nextCascade[oldId];
      delete nextCascade[oldId];
    }

    const nextSelectedId = selectedId === oldId ? trimmed : selectedId;

    if (simulationMode) {
      set({ milestones: nextMilestones, selectedId: nextSelectedId, cascadeInfo: nextCascade });
      return { ok: true };
    }

    if (hasAuthoritativeYjs(currentProject) && !yMilestonesMap.has(oldId)) {
      return { ok: false, error: '이미 삭제된 마일스톤입니다.' };
    }

    runLocalYjsTransaction(() => {
      yMilestonesMap.delete(oldId);
      writeLiveYMilestones(nextMilestones, currentProject, new Set([trimmed]));
      // Move any cached plan-doc snapshots keyed by `${oldId}|...` to `${trimmed}|...`.
      const oldPrefix = `${oldId}|`;
      const moves: Array<[string, any]> = [];
      yPlanDocsMap.forEach((value, key) => {
        if (key.startsWith(oldPrefix)) {
          moves.push([key, value]);
        }
      });
      for (const [key, value] of moves) {
        yPlanDocsMap.delete(key);
        yPlanDocsMap.set(`${trimmed}|${key.slice(oldPrefix.length)}`, value);
      }
    });

    const finalMilestones = resolveAuthoritativeMilestones(nextMilestones, currentProject);
    const nextState: Partial<MilestoneStoreState> = {
      milestones: finalMilestones,
      selectedId: nextSelectedId,
      cascadeInfo: nextCascade,
      undoStack: [...undoStack.slice(-20), milestones],
      redoStack: []
    };

    if (currentProject) {
      persistProjectState(
        get,
        set,
        { ...currentProject, milestones: finalMilestones, updatedAt: getTodayStr() },
        nextState
      );
    } else {
      set(nextState);
    }
    return { ok: true };
  },

  addMilestone: (m: Milestone, predId?: string) => {
    const { milestones, simulationMode, currentProject, undoStack } = get();
    const normalizedMilestone = Array.isArray(m.owners)
      ? applyOwnersFields(m, buildOwnersFields(m.owners, m.owners.length > 1))
      : m;
    const newMilestones = [...milestones, normalizedMilestone];

    const preDates: Record<string, { startDate: string; endDate: string }> = {};
    milestones.forEach(item => {
      preDates[item.id] = { startDate: item.startDate, endDate: item.endDate };
    });

    if (predId) {
      propagateCascade(newMilestones, [predId], preDates);
    }

    const bounds = computeProjectBounds(newMilestones, currentProject);

    if (simulationMode) {
      set({
        milestones: newMilestones,
        timelineStartStr: bounds.startDate,
        totalDays: bounds.totalDays
      });
    } else {
      runLocalYjsTransaction(() => {
        writeLiveYMilestones(newMilestones, currentProject, new Set([normalizedMilestone.id]));
      });

      const finalMilestones = resolveAuthoritativeMilestones(newMilestones, currentProject);
      const finalBounds = computeProjectBounds(finalMilestones, currentProject);
      const nextState: Partial<MilestoneStoreState> = {
        milestones: finalMilestones,
        timelineStartStr: finalBounds.startDate,
        totalDays: finalBounds.totalDays,
        undoStack: [...undoStack.slice(-20), milestones],
        redoStack: []
      };

      if (currentProject) {
        persistProjectState(
          get,
          set,
          { ...currentProject, milestones: finalMilestones, updatedAt: getTodayStr() },
          nextState
        );
      } else {
        set(nextState);
      }
      notifyDiscord(get, { event: 'create', milestoneId: normalizedMilestone.id });
    }
  },

  moveMilestoneOnBoard: (id: string, toStage: MilestoneStage, beforeId: string | null) => {
    const next = planBoardMove(get().milestones, id, toStage, beforeId);
    if (!next) return;
    commitMilestones(get, set, next);
  },

  moveMilestoneRow: (id: string, beforeId: string | null) => {
    const next = planGanttMove(get().milestones, id, beforeId);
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

    const bounds = computeProjectBounds(filtered, currentProject);

    if (simulationMode) {
      set({
        milestones: filtered,
        selectedId: null,
        timelineStartStr: bounds.startDate,
        totalDays: bounds.totalDays
      });
    } else {
      runLocalYjsTransaction(() => {
        yMilestonesMap.delete(id);
        writeLiveYMilestones(filtered, currentProject);
      });

      const finalMilestones = resolveAuthoritativeMilestones(filtered, currentProject);
      const finalBounds = computeProjectBounds(finalMilestones, currentProject);
      const nextState: Partial<MilestoneStoreState> = {
        milestones: finalMilestones,
        selectedId: null,
        timelineStartStr: finalBounds.startDate,
        totalDays: finalBounds.totalDays,
        undoStack: [...undoStack.slice(-20), milestones],
        redoStack: []
      };

      if (currentProject) {
        persistProjectState(
          get,
          set,
          { ...currentProject, milestones: finalMilestones, updatedAt: getTodayStr() },
          nextState
        );
      } else {
        set(nextState);
      }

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
    const bounds = computeProjectBounds(milestones, currentProject);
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
      const { currentProject: cp } = get();
      runLocalYjsTransaction(() => {
        writeLiveYMilestones(stampedMilestones, cp);
      });

      const finalMilestones = resolveAuthoritativeMilestones(stampedMilestones, cp);
      const finalBounds = computeProjectBounds(finalMilestones, cp);
      // `milestones` already holds the drag preview, so the undo entry must be the pre-drag state
      const nextState: Partial<MilestoneStoreState> = {
        milestones: finalMilestones,
        timelineStartStr: finalBounds.startDate,
        totalDays: finalBounds.totalDays,
        undoStack: [...undoStack.slice(-20), before],
        redoStack: []
      };

      if (cp) {
        persistProjectState(
          get,
          set,
          { ...cp, milestones: finalMilestones, updatedAt: getTodayStr() },
          nextState
        );
      } else {
        set(nextState);
      }
    }

    const m = milestones.find(item => item.id === milestoneId);
    const dragged = stampedMilestones.find(item => item.id === milestoneId);
    const original = before.find(item => item.id === milestoneId);
    if (dragged && original && !simulationMode) {
      if (describeMilestoneChanges(original, { startDate: dragged.startDate, endDate: dragged.endDate }).length > 0) {
        queueDiscordUpdate(get, milestoneId, original);
      }
    }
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
    const { milestones, baselineMilestones, currentProject } = get();
    if (enabled) {
      set({
        simulationMode: true,
        baselineMilestones: JSON.parse(JSON.stringify(milestones))
      });
    } else {
      if (baselineMilestones) {
        const restored =
          hasAuthoritativeYjs(currentProject) && !isRemoteSyncPending(currentProject)
            ? sortByGanttOrder(readYMilestones())
            : JSON.parse(JSON.stringify(baselineMilestones));
        const bounds = computeProjectBounds(restored, currentProject);
        set({
          simulationMode: false,
          milestones: restored,
          baselineMilestones: null,
          cascadeInfo: {},
          timelineStartStr: bounds.startDate,
          totalDays: bounds.totalDays
        });
      } else {
        set({ simulationMode: false });
      }
    }
  },

  applySimulation: () => {
    const { milestones, baselineMilestones, currentProject } = get();
    const baseIds = new Set((baselineMilestones ?? []).map(m => m.id));
    const currentIds = new Set(milestones.map(m => m.id));
    const allowedNewIds = new Set(milestones.filter(m => !baseIds.has(m.id)).map(m => m.id));

    runLocalYjsTransaction(() => {
      for (const id of baseIds) {
        if (!currentIds.has(id)) yMilestonesMap.delete(id);
      }
      writeLiveYMilestones(milestones, currentProject, allowedNewIds);
    });

    const finalMilestones = resolveAuthoritativeMilestones(milestones, currentProject);
    const bounds = computeProjectBounds(finalMilestones, currentProject);
    if (currentProject) {
      persistProjectState(
        get,
        set,
        { ...currentProject, milestones: finalMilestones, updatedAt: getTodayStr() },
        {
          milestones: finalMilestones,
          timelineStartStr: bounds.startDate,
          totalDays: bounds.totalDays,
          simulationMode: false,
          baselineMilestones: null
        }
      );
    } else {
      set({
        milestones: finalMilestones,
        timelineStartStr: bounds.startDate,
        totalDays: bounds.totalDays,
        simulationMode: false,
        baselineMilestones: null
      });
    }
    get().addNotification({
      type: 'info',
      title: '시뮬레이션 일정 확정',
      body: '조정된 마일스톤 일정이 프로젝트 원본 데이터에 성공적으로 반영되었습니다.'
    });
  },

  revertSimulation: () => {
    const { baselineMilestones, currentProject } = get();
    if (baselineMilestones) {
      const restored =
        hasAuthoritativeYjs(currentProject) && !isRemoteSyncPending(currentProject)
          ? sortByGanttOrder(readYMilestones())
          : JSON.parse(JSON.stringify(baselineMilestones));
      const bounds = computeProjectBounds(restored, currentProject);
      set({
        milestones: restored,
        cascadeInfo: {},
        timelineStartStr: bounds.startDate,
        totalDays: bounds.totalDays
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
    const { milestones, activeBlockerTag, userProfile, currentProject } = get();
    const target = milestones.find(m => m.id === milestoneId);
    if (!target) return;

    const now = new Date();
    const timeStr = `방금 (${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')})`;
    const effectiveNickname = userProfile
      ? getEffectiveProfile(userProfile, currentProject?.id).nickname.trim()
      : '';

    const newBlocker: Blocker = {
      id: 'b-' + Date.now(),
      tag: blockerData.tag,
      category: blockerData.category,
      mention: blockerData.mention,
      author: blockerData.author || effectiveNickname || '미지정',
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
      notifyDiscord(get, { event: 'blocker', milestoneId, blockerId: newBlocker.id });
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
    persistIntegrations(get, set, settings);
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
    persistIntegrations(get, set, updated, { githubPreviewResult: null });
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
    persistIntegrations(get, set, updated, { notionPreviewItems: [], notionPreviewResult: null });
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
    const reconnectProject = currentProject?.sync?.serverId === LOCAL_SERVER_ID ? currentProject : null;
    const updatedSettings: IntegrationSettings = {
      ...integrationSettings,
      syncNetwork: {
        ...integrationSettings.syncNetwork,
        serverUrl: normalized,
        apiToken: apiToken !== undefined ? apiToken.trim() : integrationSettings.syncNetwork?.apiToken || '',
        autoSyncGitHub: integrationSettings.syncNetwork?.autoSyncGitHub ?? false
      }
    };
    persistIntegrations(get, set, updatedSettings, { syncServerUrl: normalized });
    // The bundled server's address or token changed: reopen the open project's room with the new values.
    if (reconnectProject) connectProjectRoom(get, reconnectProject);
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
        persistIntegrations(get, set, updatedSettings, { githubPreviewResult: result });
      } else {
        set({ githubPreviewResult: result });
      }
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
    const { githubPreviewResult, milestones, integrationSettings } = get();
    if (!githubPreviewResult) {
      return { success: false, message: '먼저 변경 사항을 확인해주세요.' };
    }
    const selectedSet = new Set(selectedIds);
    const chosen = githubPreviewResult.pullItems.filter(item => selectedSet.has(item.id));
    if (chosen.length === 0) {
      return { success: false, message: '가져올 항목을 선택해주세요.' };
    }
    const applied = applyValidatedGitHubPull(chosen, milestones);
    const updatedSettings: IntegrationSettings = {
      ...integrationSettings,
      github: { ...integrationSettings.github, lastSyncedAt: new Date().toISOString() }
    };
    syncMilestonesFromIntegration(
      get,
      set,
      applied.milestones,
      updatedSettings,
      { githubPreviewResult: null },
      true
    );

    return { success: true, message: `GitHub에서 ${applied.appliedCount}건 가져오기 완료` };
  },

  applyGitHubPush: async (selectedIds: string[]) => {
    const { integrationSettings, milestones } = get();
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
      const updatedSettings: IntegrationSettings = {
        ...integrationSettings,
        github: {
          ...integrationSettings.github,
          authenticatedUser: res.authenticatedUser?.login || integrationSettings.github.authenticatedUser,
          lastSyncedAt: new Date().toISOString()
        }
      };
      syncMilestonesFromIntegration(get, set, res.milestones, updatedSettings, { githubPreviewResult: null });
      return { success: true, message: `GitHub에 ${res.pushedCount}건 올리기 완료` };
    } catch (err: any) {
      return { success: false, message: err?.message || 'GitHub 올리기 실패' };
    } finally {
      set({ isSyncingExternal: false });
    }
  },

  syncGitHub: async () => {
    const { integrationSettings, milestones, userProfile } = get();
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

      const updatedSettings = {
        ...integrationSettings,
        github: {
          ...integrationSettings.github,
          lastSyncedAt: new Date().toISOString()
        }
      };
      syncMilestonesFromIntegration(get, set, res.mergedMilestones, updatedSettings, {}, true);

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
    const { notionPreviewItems, milestones, integrationSettings } = get();
    const selectedSet = new Set(selectedIds);
    const chosen = notionPreviewItems.filter(item => selectedSet.has(item.id));
    if (chosen.length === 0) {
      return { success: false, message: '적용할 항목이 선택되지 않았습니다.' };
    }

    const applied = applyValidatedNotionChanges(chosen, milestones);
    const updatedSettings = {
      ...integrationSettings,
      notion: {
        ...integrationSettings.notion,
        lastSyncedAt: new Date().toISOString()
      }
    };
    syncMilestonesFromIntegration(
      get,
      set,
      applied.milestones,
      updatedSettings,
      {
        cascadeInfo: applied.cascadeInfo,
        notionPreviewItems: [],
        notionPreviewResult: null
      },
      true
    );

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
    const { integrationSettings, milestones } = get();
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

      const updatedSettings = {
        ...integrationSettings,
        notion: {
          ...integrationSettings.notion,
          lastSyncedAt: new Date().toISOString()
        }
      };
      syncMilestonesFromIntegration(get, set, res.updatedMilestones, updatedSettings, {
        notionPreviewItems: [],
        notionPreviewResult: null
      });

      return { success: true, message: `Notion에 ${res.pushedCount}건 올리기 완료` };
    } catch (err: any) {
      return { success: false, message: err?.message || 'Notion 반영 중 오류가 발생했습니다.' };
    } finally {
      set({ isSyncingExternal: false });
    }
  },

  pushAllToNotion: async () => {
    const { integrationSettings, milestones } = get();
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

      const updatedSettings = {
        ...integrationSettings,
        notion: {
          ...integrationSettings.notion,
          lastSyncedAt: new Date().toISOString()
        }
      };
      syncMilestonesFromIntegration(get, set, res.updatedMilestones, updatedSettings);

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
    const { integrationSettings, milestones, userProfile } = get();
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

      const updatedSettings = {
        ...integrationSettings,
        notion: {
          ...integrationSettings.notion,
          lastSyncedAt: new Date().toISOString()
        }
      };
      syncMilestonesFromIntegration(get, set, res.mergedMilestones, updatedSettings, {}, true);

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

  linkGitHubIssue: async (milestoneId: string, issueRef: string) => {
    const { integrationSettings, userProfile } = get();
    const milestone = get().milestones.find(m => m.id === milestoneId);
    if (!milestone) return { success: false, message: '마일스톤을 찾을 수 없습니다.' };
    const ref = parseGitHubIssueRef(issueRef, integrationSettings.github.repo);
    if (!ref) {
      return {
        success: false,
        message: '이슈 번호(#12), owner/repo#12 또는 이슈 URL을 입력해주세요. 번호만 입력하려면 GitHub 저장소 설정이 필요합니다.'
      };
    }
    const syncedRepo = cleanGitHubRepo(integrationSettings.github.repo || '').toLowerCase();
    if (milestone.githubIssueNumber === ref.number && syncedRepo === ref.repo.toLowerCase()) {
      return { success: false, message: `#${ref.number}은 이미 이 태스크와 동기화 중인 대표 이슈입니다.` };
    }
    const isSameIssue = (i: { repo: string; number: number }) =>
      i.number === ref.number && i.repo.toLowerCase() === ref.repo.toLowerCase();
    if ((milestone.linkedGitHubIssues || []).some(isSameIssue)) {
      return { success: false, message: `${ref.repo}#${ref.number}은 이미 연결되어 있습니다.` };
    }

    try {
      const issue = await fetchLinkedGitHubIssue(integrationSettings.github.token || '', ref.repo, ref.number);
      // Read again after the request: the milestone may have changed while it was in flight.
      const latest = get().milestones.find(m => m.id === milestoneId);
      if (!latest) return { success: false, message: '마일스톤을 찾을 수 없습니다.' };
      if ((latest.linkedGitHubIssues || []).some(isSameIssue)) {
        return { success: false, message: `${ref.repo}#${ref.number}은 이미 연결되어 있습니다.` };
      }
      get().updateMilestone(milestoneId, {
        linkedGitHubIssues: [
          ...(latest.linkedGitHubIssues || []),
          { ...issue, linkedBy: userProfile?.nickname, linkedAt: new Date().toISOString() }
        ]
      });
      return { success: true, message: `${issue.repo}#${issue.number} 이슈를 연결했습니다.` };
    } catch (err: any) {
      return { success: false, message: err?.message || 'GitHub 이슈 조회에 실패했습니다.' };
    }
  },

  unlinkGitHubIssue: (milestoneId: string, repo: string, issueNumber: number) => {
    const milestone = get().milestones.find(m => m.id === milestoneId);
    if (!milestone?.linkedGitHubIssues) return;
    get().updateMilestone(milestoneId, {
      linkedGitHubIssues: milestone.linkedGitHubIssues.filter(
        i => !(i.number === issueNumber && i.repo.toLowerCase() === repo.toLowerCase())
      )
    });
  },

  refreshLinkedGitHubIssues: async (milestoneId: string) => {
    const { integrationSettings } = get();
    const milestone = get().milestones.find(m => m.id === milestoneId);
    const linked = milestone?.linkedGitHubIssues || [];
    if (linked.length === 0) return { success: true, message: '연결된 이슈가 없습니다.' };

    const results = await Promise.allSettled(
      linked.map(i => fetchLinkedGitHubIssue(integrationSettings.github.token || '', i.repo, i.number))
    );
    const fresh = new Map<string, Awaited<ReturnType<typeof fetchLinkedGitHubIssue>>>();
    results.forEach(r => {
      if (r.status === 'fulfilled') fresh.set(`${r.value.repo.toLowerCase()}#${r.value.number}`, r.value);
    });
    const latest = get().milestones.find(m => m.id === milestoneId);
    if (!latest) return { success: false, message: '마일스톤을 찾을 수 없습니다.' };
    get().updateMilestone(milestoneId, {
      linkedGitHubIssues: (latest.linkedGitHubIssues || []).map(i => {
        const next = fresh.get(`${i.repo.toLowerCase()}#${i.number}`);
        return next ? { ...i, title: next.title, state: next.state, url: next.url, refreshedAt: next.refreshedAt } : i;
      })
    });
    const failed = results.length - fresh.size;
    return failed > 0
      ? { success: false, message: `${fresh.size}개 갱신, ${failed}개 조회 실패` }
      : { success: true, message: `${fresh.size}개 이슈 상태를 갱신했습니다.` };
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

    const shareBodyByDefault = currentProject?.settings?.sharePlanDocBodyByDefault ?? false;
    const added: PlanDocLink[] = [];
    const failed: string[] = [];
    for (const relativePath of relativePaths) {
      try {
        const file = await readPlanMarkdown(repoRoot, relativePath);
        added.push({
          path: relativePath,
          shareBody: shareBodyByDefault,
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
    if (isGanttWriteLocked(currentProject.id, get) || ganttAwaitingServerVerify.has(currentProject.id)) return;
    const repoRoot = getPlanRepoRoot(currentProject.id);
    if (!repoRoot) return;
    const author = userProfile
      ? getEffectiveProfile(userProfile, currentProject.id).nickname.trim() || '미지정'
      : '미지정';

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
      if (linksChanged) {
        get().updateMilestone(
          milestone.id,
          { planDocs: nextLinks, planDoc: undefined },
          false,
          { touchUpdatedAt: false }
        );
      }
    }
  }
}));
