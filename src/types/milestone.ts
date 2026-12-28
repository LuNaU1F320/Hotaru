export type MilestoneStatus = 'on_track' | 'at_risk' | 'delayed';

/** Workflow stage shown as Kanban columns. Independent from MilestoneStatus (health). */
export type MilestoneStage = 'todo' | 'in_progress' | 'review' | 'done';

/** Development / release phase used for categorizing and filtering tasks. */
export type MilestonePhase = 'prototype' | 'alpha' | 'beta' | 'release';

/** Built-in preset keys for timeline vertical date dividers. */
export type DividerPreset = 'prototype' | 'alpha' | 'beta' | 'release';

/** Vertical date checkpoint line displayed on the Gantt timeline. */
export interface TimelineDivider {
  id: string;
  label: string;
  date: string; // YYYY-MM-DD
  color: string;
  preset?: DividerPreset;
}

export interface Subtask {
  id: string;
  title: string;
  done: boolean;
}

export type BlockerTag = '진행 중' | '블로커 발생' | '검토 대기';

export interface Blocker {
  id: string;
  tag: BlockerTag;
  category: string;
  mention: string;
  author: string;
  message: string;
  createdAt: string;
  resolved: boolean;
}

export interface MilestoneBaseSnapshot {
  title: string;
  startDate: string;
  endDate: string;
  status: MilestoneStatus;
  owner: string;
  owners?: string[];
  briefing: string;
  subtasksHash: string;
}

/**
 * Reference to a markdown plan file inside the project's repository.
 * Only the small summary lives on the milestone; the body is shared separately (see PlanDocSnapshot).
 */
export interface PlanDocLink {
  path: string; // repository-relative, forward slashes
  shareBody: boolean;
  title?: string;
  checkedCount: number;
  totalCount: number;
  contentHash: string;
  sourceModifiedMs?: number;
  refreshedBy?: string;
  refreshedAt?: string;
}

/**
 * Read-only copy of a plan file body, published by a member who has the file locally.
 */
export interface PlanDocSnapshot {
  path: string;
  body: string;
  contentHash: string;
  sourceModifiedMs: number;
  publishedBy: string;
  publishedAt: string;
}

/**
 * An existing GitHub issue attached to a milestone for reference.
 * Separate from githubIssueNumber, which is the one issue kept in two-way sync.
 */
export interface LinkedGitHubIssue {
  repo: string; // owner/repo
  number: number;
  url: string;
  title: string;
  state: 'open' | 'closed';
  linkedBy?: string;
  linkedAt: string;
  refreshedAt?: string;
}

export interface Milestone {
  id: string;
  /** Previous IDs recorded when this milestone was renamed, used to detect rename duplicates during merges. */
  previousIds?: string[];
  title: string;
  /** Primary / legacy single assignee name. Kept in sync with `owners[0]` for backward compatibility. */
  owner: string;
  /** Multi-assignee list when assigned to multiple people (or edited via multi-owner picker). */
  owners?: string[];
  status: MilestoneStatus;
  startDate: string; // YYYY-MM-DD
  endDate: string;   // YYYY-MM-DD
  isDiamond: boolean;
  predecessors: string[]; // List of predecessor milestone IDs
  subtasks: Subtask[];
  blockers: Blocker[];
  briefing?: string;
  planDocs?: PlanDocLink[];
  /** Single link written by 1.0.1; read through getPlanDocLinks and replaced by planDocs on the next write. */
  planDoc?: PlanDocLink;
  category?: string;
  /** Workflow stage. When missing, getMilestoneStage derives it from subtasks and dates. */
  stage?: MilestoneStage;
  /** Development / release phase (prototype / alpha / beta / release). */
  phase?: MilestonePhase;
  /** Sort key inside a Kanban column (ascending). */
  boardRank?: number;
  /** Sort key for Gantt row ordering (ascending). */
  ganttOrder?: number;
  /** Discord notification override for this task. Missing keys follow the project's defaults. */
  discordNotify?: { update?: boolean; blocker?: boolean };
  // External Integration links & Sync metadata
  githubIssueNumber?: number;
  githubIssueUrl?: string;
  githubAssignee?: string;
  linkedGitHubIssues?: LinkedGitHubIssue[];
  notionPageId?: string;
  notionPageUrl?: string;
  externalSyncSource?: 'github' | 'notion' | 'local';
  updatedAt?: string;
  githubUpdatedAt?: string;
  notionLastEditedTime?: string;
  githubSyncedHash?: string;
  notionSyncedHash?: string;
  baseSnapshot?: MilestoneBaseSnapshot;
}

export type SyncConflictPolicy = 'latest' | 'app' | 'remote';

export interface NotionSyncPreviewItem {
  id: string; // Target milestone ID (existing or new m-notion-...)
  notionPageId: string;
  notionPageUrl?: string;
  notionLastEditedTime?: string;
  action: 'create' | 'update' | 'unchanged' | 'conflict';
  validationErrors: string[];
  validationWarnings: string[];
  changedFields: string[];
  conflicts?: string[];
  cascadeImpact?: Record<string, CascadeResult>;
  proposedMilestone: Milestone;
  currentMilestone?: Milestone;
}

export interface NotionPushPreviewItem {
  id: string;
  title: string;
  action: 'create' | 'update' | 'unchanged';
  notionPageId?: string;
  notionPageUrl?: string;
  changedFields: string[];
}

export interface NotionValidationResult {
  items: NotionSyncPreviewItem[];
  pushItems?: NotionPushPreviewItem[];
  summary: {
    total: number;
    create: number;
    update: number;
    conflict: number;
    unchanged: number;
    pushCount?: number;
    errorCount: number;
    warningCount: number;
  };
  fetchedAt: string;
}

export interface GitHubSyncPreviewItem {
  id: string;
  title: string;
  direction: 'pull' | 'push';
  action: 'create' | 'update' | 'conflict' | 'unchanged';
  issueNumber?: number;
  issueUrl?: string;
  changedFields: string[];
  conflicts?: string[];
  proposedMilestone?: Milestone;
  currentMilestone?: Milestone;
}

export interface GitHubSyncPreviewResult {
  pullItems: GitHubSyncPreviewItem[];
  pushItems: GitHubSyncPreviewItem[];
  authenticatedUser?: { login: string; name?: string } | null;
  summary: {
    pullCount: number;
    pushCount: number;
    conflictCount: number;
    unchangedCount: number;
  };
  fetchedAt: string;
}

export interface GitHubIntegrationConfig {
  enabled: boolean;
  token: string;
  repo: string; // "owner/repo"
  authenticatedUser?: string;
  syncMode: 'issues' | 'milestones';
  conflictPolicy?: SyncConflictPolicy;
  lastSyncedAt?: string;
}

export interface NotionIntegrationConfig {
  enabled: boolean;
  token: string; // secret_...
  databaseId: string;
  lastSyncedAt?: string;
}

/** Per-project part of the integrations: no tokens, those stay in this PC's global settings. */
export interface ProjectIntegrationSettings {
  github: Omit<GitHubIntegrationConfig, 'token'>;
  notion: Omit<NotionIntegrationConfig, 'token'>;
}

export interface SyncNetworkConfig {
  serverUrl: string;
  apiToken?: string;
  autoSyncGitHub: boolean;
  /** Bind the bundled server to all interfaces (Tailscale/LAN). Defaults to loopback only. */
  exposeToNetwork?: boolean;
  /** Address teammates use to reach this PC's server (tunnel URL, Tailscale or LAN address). Used in invite links. */
  publicUrl?: string;
}

export interface IntegrationSettings {
  github: GitHubIntegrationConfig;
  notion: NotionIntegrationConfig;
  syncNetwork?: SyncNetworkConfig;
}

export interface TeamMember {
  name: string;
  role: string;
  color: string;
}

/** Per-project overrides of the global profile. Missing fields fall back to the global profile. */
export interface ProjectProfileOverride {
  nickname?: string;
  role?: string;
  color?: string;
}

/** A Sync server the user connects to. The server bundled with this app is implicit (id 'local'). */
export interface ServerBookmark {
  id: string;
  name: string;
  url: string;
  token: string;
  /** Room opened last on this server; reopened automatically on the next connect. */
  lastRoom?: string;
}

/** Where a project lives on a Sync server. */
export interface ProjectSyncLink {
  serverId: string;
  room: string;
  /** True once the room finished its first sync. Before that, local milestones may seed the room. */
  syncedOnce?: boolean;
  /** Identifies the server room instance so a deleted & recreated room discards stale IndexedDB caches. */
  roomEpoch?: string;
}

export interface UserProfile {
  id: string;
  nickname: string;
  role: string;
  color: string;
  /** Small data URL. Kept on this PC only and shared through awareness while connected. */
  avatar?: string;
  projectProfiles?: Record<string, ProjectProfileOverride>;
  createdAt: string;
}

export interface ProjectSettings {
  calendarMode: 'calendar' | 'working_days';
  autoCascade: boolean;
  /** Default for sharing linked markdown plan document bodies to the sync server. Defaults to false (local only). */
  sharePlanDocBodyByDefault?: boolean;
  integrations?: ProjectIntegrationSettings;
}

export interface ProjectData {
  id: string;
  name: string;
  description: string;
  targetLaunchDate: string; // YYYY-MM-DD
  /** Vertical date checkpoint lines shown on the Gantt timeline. */
  dividers?: TimelineDivider[];
  /** Custom feature categories added by the user for this project. */
  customCategories?: string[];
  members: TeamMember[];
  milestones: Milestone[];
  settings: ProjectSettings;
  /** Server and room of this project. Unset means the bundled server with the default room. */
  sync?: ProjectSyncLink;
  createdAt: string;
  updatedAt: string;
}

export interface ActiveEditor {
  clientId: number;
  user: {
    name: string;
    role: string;
    color: string;
    avatar?: string;
  };
  milestoneId: string | null;
}

export interface CascadeResult {
  delta: number;
  fromId: string;
}

export interface NotificationItem {
  id: string;
  type: 'cascade' | 'blocker' | 'info';
  milestoneId?: string;
  title: string;
  body: string;
  time: string;
  read: boolean;
}

export const AVATAR_COLORS = [
  '#4f46e5',
  '#0284c7',
  '#059669',
  '#7c3aed',
  '#d97706',
  '#e11d48',
  '#0d9488',
  '#334155'
];

export const ROLE_PRESETS = [
  '프로젝트 매니저 (PM)',
  '프로덕트 오너 (PO)',
  '프론트엔드 개발자',
  '백엔드 개발자',
  '풀스택 개발자',
  'UI/UX 디자이너',
  'QA 엔지니어',
  '데브옵스/인프라',
  '마케터 / 그로스',
  '서비스 기획자'
];
