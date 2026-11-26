import { invoke, isTauri } from '@tauri-apps/api/core';
import { deterministicHash } from '../integrations/briefingFormatter';
import { Milestone, PlanDocLink, PlanDocSnapshot } from '../types/milestone';

const STORAGE_KEY_REPO_ROOTS = 'hotaru_plan_repo_roots_v1';

/** Bodies above this size are summarized only, never shared through the sync server. */
export const PLAN_SNAPSHOT_MAX_CHARS = 200_000;

export interface PlanMarkdownFile {
  content: string;
  modifiedMs: number;
}

export interface PlanMarkdownSummary {
  title?: string;
  checkedCount: number;
  totalCount: number;
  contentHash: string;
}

export function summarizePlanMarkdown(body: string): PlanMarkdownSummary {
  const normalized = body.replace(/\r\n/g, '\n');
  const title = normalized.match(/^#\s+(.+?)\s*#*\s*$/m)?.[1];
  const checkboxes = normalized.match(/^\s*[-*+]\s+\[[ xX]\]/gm) || [];
  const checkedCount = checkboxes.filter(c => /\[[xX]\]$/.test(c)).length;
  return {
    title,
    checkedCount,
    totalCount: checkboxes.length,
    contentHash: deterministicHash(normalized)
  };
}

export function getPlanSnapshotKey(milestoneId: string, path: string): string {
  return `${milestoneId}|${path}`;
}

/** Converts an absolute file path into a repository-relative path, or null when it is outside the root. */
export function toRepoRelativePath(repoRoot: string, absolutePath: string): string | null {
  const root = repoRoot.replace(/\\/g, '/').replace(/\/+$/, '');
  const file = absolutePath.replace(/\\/g, '/');
  if (!root || file.length <= root.length + 1) return null;
  if (file.slice(0, root.length + 1).toLowerCase() !== `${root}/`.toLowerCase()) return null;
  return file.slice(root.length + 1);
}

export function buildGitHubPlanUrl(repo: string, path: string): string | null {
  const trimmed = repo.trim();
  if (!/^[\w.-]+\/[\w.-]+$/.test(trimmed)) return null;
  const encodedPath = path.split('/').map(encodeURIComponent).join('/');
  return `https://github.com/${trimmed}/blob/HEAD/${encodedPath}`;
}

function readRepoRoots(): Record<string, string> {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY_REPO_ROOTS) || '{}');
  } catch {
    return {};
  }
}

/** Repository folder is per member and per project, so it is kept in local storage and never synced. */
export function getPlanRepoRoot(projectId: string): string | null {
  return readRepoRoots()[projectId] || null;
}

export function setPlanRepoRoot(projectId: string, repoRoot: string): void {
  const roots = readRepoRoots();
  roots[projectId] = repoRoot;
  try {
    localStorage.setItem(STORAGE_KEY_REPO_ROOTS, JSON.stringify(roots));
  } catch {}
}

export async function readPlanMarkdown(repoRoot: string, relativePath: string): Promise<PlanMarkdownFile> {
  if (!isTauri()) throw new Error('웹 모드에서는 로컬 파일을 읽을 수 없습니다.');
  return invoke<PlanMarkdownFile>('read_plan_markdown', { repoRoot, relativePath });
}

/** All plan documents linked to a milestone, including the single link format written by 1.0.1. */
export function getPlanDocLinks(milestone: Milestone): PlanDocLink[] {
  if (milestone.planDocs) return milestone.planDocs;
  return milestone.planDoc ? [milestone.planDoc] : [];
}

export interface PlanRefreshResult {
  /** New link summary when the file changed and is newer than the shared state; otherwise undefined. */
  link?: PlanDocLink;
  /** Snapshot to publish; null means any existing snapshot should be removed. Undefined means leave it. */
  snapshot?: PlanDocSnapshot | null;
}

/**
 * Decides what a member holding the file should update. A file older than the shared state does not
 * overwrite it, so members on different branches do not keep replacing each other's copy.
 */
export function buildPlanRefresh(
  link: PlanDocLink,
  file: PlanMarkdownFile,
  currentSnapshot: PlanDocSnapshot | undefined,
  author: string
): PlanRefreshResult {
  const summary = summarizePlanMarkdown(file.content);
  const now = new Date().toISOString();
  const result: PlanRefreshResult = {};

  if (summary.contentHash !== link.contentHash && file.modifiedMs >= (link.sourceModifiedMs || 0)) {
    result.link = {
      ...link,
      ...summary,
      sourceModifiedMs: file.modifiedMs,
      refreshedBy: author,
      refreshedAt: now
    };
  }

  const shareable = link.shareBody && file.content.length <= PLAN_SNAPSHOT_MAX_CHARS;
  if (!shareable) {
    if (currentSnapshot) result.snapshot = null;
  } else if (
    !currentSnapshot ||
    (currentSnapshot.contentHash !== summary.contentHash &&
      file.modifiedMs >= currentSnapshot.sourceModifiedMs)
  ) {
    result.snapshot = {
      path: link.path,
      body: file.content,
      contentHash: summary.contentHash,
      sourceModifiedMs: file.modifiedMs,
      publishedBy: author,
      publishedAt: now
    };
  }

  return result;
}
