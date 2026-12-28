import { extractProjectIntegrations } from '../utils/projectIntegrations';
import { sanitizeDividers } from '../utils/timelineDivider';
import { invoke, isTauri } from '@tauri-apps/api/core';
import { getTodayStr } from '../engine/dateUtils';
import { Milestone, ProjectData } from '../types/milestone';

const STORAGE_KEY_GANTT_PATHS = 'hotaru_project_gantt_paths_v1';
const STORAGE_KEY_GANTT_BASELINES = 'hotaru_gantt_sync_baselines_v1';

export interface GanttFilePayload {
  path: string;
  content: string;
  modifiedMs: number;
}

export interface GanttSyncBaseline {
  filePath: string;
  contentHash: string;
  syncedAt: string;
  milestoneCount: number;
}

/**
 * Deterministic 64-bit hex hash (dual FNV-1a) for .gantt file contents.
 * Keep in sync with server/hotaru-core.mjs so app and local sync server produce identical hashes.
 */
export function computeGanttContentHash(content: string): string {
  const normalized = String(content ?? '').replace(/\r\n/g, '\n');
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < normalized.length; i++) {
    const ch = normalized.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193) >>> 0;
    h2 ^= ch + (i & 0xff);
    h2 = Math.imul(h2, 0x85ebca6b) >>> 0;
  }
  return `${h1.toString(16).padStart(8, '0')}${h2.toString(16).padStart(8, '0')}`;
}

export function getAllGanttSyncBaselines(): Record<string, GanttSyncBaseline> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_GANTT_BASELINES);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return {};
    return parsed as Record<string, GanttSyncBaseline>;
  } catch {
    return {};
  }
}

export function getGanttSyncBaseline(projectId: string): GanttSyncBaseline | null {
  return getAllGanttSyncBaselines()[projectId] || null;
}

export function setGanttSyncBaseline(
  projectId: string,
  baseline: GanttSyncBaseline | null
): Record<string, GanttSyncBaseline> {
  const all = getAllGanttSyncBaselines();
  if (baseline) {
    all[projectId] = baseline;
  } else {
    delete all[projectId];
  }
  try {
    localStorage.setItem(STORAGE_KEY_GANTT_BASELINES, JSON.stringify(all));
  } catch {}
  return all;
}

/** Normalizes a file path for cross-check comparisons (case-insensitive on Windows). */
export function normalizeGanttPathKey(filePath: string): string {
  const normalized = filePath.trim().replace(/\\/g, '/').replace(/\/+$/, '');
  if (/^[a-z]:\//i.test(normalized) || normalized.startsWith('//')) {
    return normalized.toLowerCase();
  }
  return normalized;
}

export function getAllProjectGanttPaths(): Record<string, string> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_GANTT_PATHS);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return {};
    const result: Record<string, string> = {};
    for (const [key, value] of Object.entries(parsed)) {
      if (typeof value === 'string' && value.trim()) {
        result[key] = value.trim();
      }
    }
    return result;
  } catch {
    return {};
  }
}

export function getProjectGanttPath(projectId: string): string | null {
  return getAllProjectGanttPaths()[projectId] || null;
}

export function setProjectGanttPath(projectId: string, filePath: string | null): Record<string, string> {
  const paths = getAllProjectGanttPaths();
  if (filePath && filePath.trim()) {
    paths[projectId] = filePath.trim();
  } else {
    delete paths[projectId];
  }
  try {
    localStorage.setItem(STORAGE_KEY_GANTT_PATHS, JSON.stringify(paths));
  } catch {}
  return paths;
}

export function findProjectIdByGanttPath(
  filePath: string,
  validProjectIds?: Set<string>
): string | null {
  const targetKey = normalizeGanttPathKey(filePath);
  if (!targetKey) return null;
  const entries = Object.entries(getAllProjectGanttPaths());
  for (const [projectId, linkedPath] of entries) {
    if (validProjectIds && !validProjectIds.has(projectId)) continue;
    if (normalizeGanttPathKey(linkedPath) === targetKey) {
      return projectId;
    }
  }
  return null;
}

export function getGanttFileDisplayName(filePath: string | null | undefined): string {
  if (!filePath) return '';
  const parts = filePath.replace(/\\/g, '/').split('/');
  return parts[parts.length - 1] || filePath;
}

/** Deterministic, Git-friendly 2-space indented JSON serialization with a trailing newline. */
export function serializeProjectForGanttFile(project: ProjectData, milestones?: Milestone[]): string {
  // The server link is specific to this PC's bookmarks, so it is never written to a shared file.
  const { sync: _sync, ...rest } = project;
  const payload: ProjectData = {
    ...rest,
    milestones: milestones ?? project.milestones
  };
  return JSON.stringify(payload, null, 2) + '\n';
}

export function parseGanttFileContent(jsonText: string): ProjectData | null {
  try {
    const parsed = JSON.parse(jsonText) as Partial<ProjectData>;
    if (!parsed || typeof parsed.name !== 'string' || !parsed.name.trim() || !Array.isArray(parsed.milestones)) {
      return null;
    }
    const today = getTodayStr();
    return {
      ...parsed,
      sync: undefined,
      id: typeof parsed.id === 'string' && parsed.id.trim() ? parsed.id.trim() : `proj-${Date.now()}`,
      name: parsed.name.trim(),
      description: typeof parsed.description === 'string' ? parsed.description : '',
      targetLaunchDate: typeof parsed.targetLaunchDate === 'string' ? parsed.targetLaunchDate : today,
      ...(Array.isArray(parsed.dividers) ? { dividers: sanitizeDividers(parsed.dividers) } : {}),
      members: Array.isArray(parsed.members) ? parsed.members : [],
      milestones: parsed.milestones,
      settings: {
        calendarMode: parsed.settings?.calendarMode === 'working_days' ? 'working_days' : 'calendar',
        autoCascade: parsed.settings?.autoCascade ?? true,
        ...(typeof parsed.settings?.sharePlanDocBodyByDefault === 'boolean'
          ? { sharePlanDocBodyByDefault: parsed.settings.sharePlanDocBodyByDefault }
          : {}),
        ...(parsed.settings?.integrations?.github && parsed.settings.integrations.notion
          ? { integrations: extractProjectIntegrations(parsed.settings.integrations) }
          : {})
      },
      createdAt: typeof parsed.createdAt === 'string' && parsed.createdAt ? parsed.createdAt : today,
      updatedAt: typeof parsed.updatedAt === 'string' && parsed.updatedAt ? parsed.updatedAt : today
    };
  } catch {
    return null;
  }
}

export async function readGanttFile(filePath: string): Promise<GanttFilePayload> {
  if (!isTauri()) {
    throw new Error('웹 모드에서는 로컬 간트 파일을 직접 읽을 수 없습니다.');
  }
  return invoke<GanttFilePayload>('read_gantt_file', { filePath });
}

export async function writeGanttFile(filePath: string, content: string): Promise<number> {
  if (!isTauri()) {
    throw new Error('웹 모드에서는 로컬 간트 파일을 직접 저장할 수 없습니다.');
  }
  return invoke<number>('write_gantt_file', { filePath, content });
}

export async function backupGanttFile(
  projectId: string,
  filePath: string,
  reason = 'before-overwrite'
): Promise<string | null> {
  if (!isTauri()) return null;
  try {
    return await invoke<string>('backup_gantt_file', { projectId, filePath, reason });
  } catch {
    return null;
  }
}

export async function getStartupGanttPath(): Promise<string | null> {
  if (!isTauri()) return null;
  try {
    return await invoke<string | null>('get_startup_gantt_path');
  } catch {
    return null;
  }
}
