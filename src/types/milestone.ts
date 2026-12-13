export type MilestoneStatus = 'on_track' | 'at_risk' | 'delayed';

/** Workflow stage shown as Kanban columns. Independent from MilestoneStatus (health). */
export type MilestoneStage = 'todo' | 'in_progress' | 'review' | 'done';

/** Development / release phase used for categorizing and filtering tasks. */
export type MilestonePhase = 'prototype' | 'alpha' | 'beta' | 'release';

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
  title: string;
  owner: string;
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

export interface SyncNetworkConfig {
  serverUrl: string;
  apiToken?: string;
  autoSyncGitHub: boolean;
  /** Bind the bundled server to all interfaces (Tailscale/LAN). Defaults to loopback only. */
  exposeToNetwork?: boolean;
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

export interface UserProfile {
  id: string;
  nickname: string;
  role: string;
  color: string;
  createdAt: string;
}

export interface ProjectSettings {
  calendarMode: 'calendar' | 'working_days';
  autoCascade: boolean;
  integrations?: IntegrationSettings;
}

export interface ProjectData {
  id: string;
  name: string;
  description: string;
  targetLaunchDate: string; // YYYY-MM-DD
  members: TeamMember[];
  milestones: Milestone[];
  settings: ProjectSettings;
  createdAt: string;
  updatedAt: string;
}

export interface ActiveEditor {
  clientId: number;
  user: {
    name: string;
    role: string;
    color: string;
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
  'bg-indigo-600 text-white border-indigo-700',
  'bg-sky-600 text-white border-sky-700',
  'bg-emerald-600 text-white border-emerald-700',
  'bg-violet-600 text-white border-violet-700',
  'bg-amber-600 text-white border-amber-700',
  'bg-rose-600 text-white border-rose-700',
  'bg-teal-600 text-white border-teal-700',
  'bg-slate-700 text-white border-slate-800'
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
