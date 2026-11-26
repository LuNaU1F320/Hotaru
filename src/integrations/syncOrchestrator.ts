import {
  CascadeResult,
  GitHubSyncPreviewItem,
  GitHubSyncPreviewResult,
  Milestone,
  NotionSyncPreviewItem,
  NotionValidationResult,
  SyncConflictPolicy
} from '../types/milestone';
import {
  GitHubSyncResult,
  applyGitHubPullItems,
  previewGitHubSync,
  pushSelectedToGitHub,
  syncGitHubBidirectional
} from './githubClient';
import {
  previewNotionChanges,
  pushAllToNotion,
  pushSelectedToNotion
} from './notionClient';
import {
  computeMilestoneSyncHash,
  createBaseSnapshot
} from './briefingFormatter';
import { propagateCascade } from '../engine/cascadeEngine';

export async function previewGitHubChanges(
  token: string,
  repo: string,
  currentMilestones: Milestone[],
  defaultOwner: string,
  policy: SyncConflictPolicy = 'latest'
): Promise<GitHubSyncPreviewResult> {
  return previewGitHubSync(token, repo, currentMilestones, defaultOwner, policy);
}

export function applyValidatedGitHubPull(
  selectedItems: GitHubSyncPreviewItem[],
  currentMilestones: Milestone[]
): { milestones: Milestone[]; appliedCount: number } {
  return applyGitHubPullItems(selectedItems, currentMilestones);
}

export async function publishSelectedToGitHub(
  token: string,
  repo: string,
  currentMilestones: Milestone[],
  selectedIds: string[]
): Promise<{ milestones: Milestone[]; pushedCount: number; authenticatedUser?: { login: string; name?: string } | null }> {
  return pushSelectedToGitHub(token, repo, currentMilestones, selectedIds);
}

export async function runGitHubBidirectionalSync(
  token: string,
  repo: string,
  currentMilestones: Milestone[],
  defaultOwner: string,
  policy: SyncConflictPolicy = 'latest',
  pushLocalChanges = true
): Promise<GitHubSyncResult> {
  return syncGitHubBidirectional(
    token,
    repo,
    currentMilestones,
    defaultOwner,
    policy,
    pushLocalChanges
  );
}

export async function previewNotionPull(
  token: string,
  databaseId: string,
  currentMilestones: Milestone[],
  defaultOwner: string,
  policy: SyncConflictPolicy = 'latest'
): Promise<NotionValidationResult> {
  return previewNotionChanges(token, databaseId, currentMilestones, defaultOwner, policy);
}

/**
 * Applies only user-approved & validation-error-free Notion changes to the milestone list
 */
export function applyValidatedNotionChanges(
  selectedItems: NotionSyncPreviewItem[],
  currentMilestones: Milestone[]
): {
  milestones: Milestone[];
  appliedCount: number;
  skippedCount: number;
  cascadeInfo: Record<string, CascadeResult>;
} {
  const preDates: Record<string, { startDate: string; endDate: string }> = {};
  currentMilestones.forEach(m => {
    preDates[m.id] = { startDate: m.startDate, endDate: m.endDate };
  });

  const working: Milestone[] = JSON.parse(JSON.stringify(currentMilestones));
  const changedIds: string[] = [];
  let appliedCount = 0;
  let skippedCount = 0;

  for (const item of selectedItems) {
    if (item.validationErrors.length > 0 || item.action === 'unchanged') {
      skippedCount++;
      continue;
    }

    const stamped: Milestone = {
      ...item.proposedMilestone,
      notionSyncedHash: computeMilestoneSyncHash(item.proposedMilestone),
      baseSnapshot: createBaseSnapshot(item.proposedMilestone),
      updatedAt: new Date().toISOString()
    };

    const idx = working.findIndex(
      m => m.id === stamped.id || (stamped.notionPageId && m.notionPageId === stamped.notionPageId)
    );
    if (idx !== -1) {
      working[idx] = stamped;
    } else {
      working.push(stamped);
    }
    changedIds.push(stamped.id);
    appliedCount++;
  }

  let cascadeInfo: Record<string, CascadeResult> = {};
  if (changedIds.length > 0) {
    cascadeInfo = propagateCascade(working, changedIds, preDates);
  }

  return {
    milestones: working,
    appliedCount,
    skippedCount,
    cascadeInfo
  };
}

export async function publishAppToNotion(
  token: string,
  databaseId: string,
  milestones: Milestone[]
): Promise<{ updatedMilestones: Milestone[]; pushedCount: number }> {
  return pushAllToNotion(token, databaseId, milestones);
}

export async function publishSelectedToNotion(
  token: string,
  databaseId: string,
  milestones: Milestone[],
  selectedIds: string[]
): Promise<{ updatedMilestones: Milestone[]; pushedCount: number }> {
  return pushSelectedToNotion(token, databaseId, milestones, selectedIds);
}
