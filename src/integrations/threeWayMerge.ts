import {
  Milestone,
  MilestoneBaseSnapshot,
  SyncConflictPolicy
} from '../types/milestone';
import { computeSubtasksHash } from './briefingFormatter';
import {
  applyOwnersFields,
  areOwnerListsEqual,
  buildOwnersFields,
  getMilestoneOwners,
  normalizeOwnerList
} from '../utils/milestoneOwners';

export interface ThreeWayMergeResult {
  merged: Milestone;
  conflicts: string[];
  changedFieldsFromRemote: string[];
  changedFieldsFromApp: string[];
}

/**
 * Field-level 3-Way Merge comparing appItem and remotePatch against a common baseSnapshot.
 */
export function mergeFieldsThreeWay(
  base: MilestoneBaseSnapshot | undefined,
  appItem: Milestone,
  remotePatch: Partial<Milestone> & { updatedAt?: string },
  policy: SyncConflictPolicy = 'latest'
): ThreeWayMergeResult {
  const conflicts: string[] = [];
  const changedFieldsFromRemote: string[] = [];
  const changedFieldsFromApp: string[] = [];

  let merged: Milestone = {
    ...appItem,
    subtasks: [...(appItem.subtasks || [])],
    blockers: [...(appItem.blockers || [])],
    predecessors: [...(appItem.predecessors || [])],
    ...(Array.isArray(appItem.owners) ? { owners: [...appItem.owners] } : {})
  };

  // Fallback baseline if no snapshot exists yet
  const appOwnersInit = getMilestoneOwners(appItem);
  const baseline: MilestoneBaseSnapshot = base || {
    title: appItem.title,
    startDate: appItem.startDate,
    endDate: appItem.endDate,
    status: appItem.status,
    owner: appItem.owner,
    ...(appOwnersInit.length > 1 || Array.isArray(appItem.owners) ? { owners: appOwnersInit } : {}),
    briefing: appItem.briefing || '',
    subtasksHash: computeSubtasksHash(appItem.subtasks || [])
  };

  const resolveConflict = <T>(fieldName: string, appVal: T, remoteVal: T): T => {
    conflicts.push(fieldName);
    if (policy === 'app') return appVal;
    if (policy === 'remote') return remoteVal;
    // 'latest': compare timestamps
    const appTime = appItem.updatedAt ? Date.parse(appItem.updatedAt) : 0;
    const remoteTime = remotePatch.updatedAt ? Date.parse(remotePatch.updatedAt) : 0;
    return remoteTime >= appTime ? remoteVal : appVal;
  };

  const scalarFields: Array<'title' | 'startDate' | 'endDate' | 'status' | 'briefing'> = [
    'title',
    'startDate',
    'endDate',
    'status',
    'briefing'
  ];

  for (const field of scalarFields) {
    const remoteVal = remotePatch[field];
    if (remoteVal === undefined) continue;

    const baseVal = (baseline[field] ?? '') as string;
    const appVal = ((appItem[field] ?? '') as string);
    const normRemote = (remoteVal ?? '') as string;

    const appChanged = appVal !== baseVal;
    const remoteChanged = normRemote !== baseVal;

    if (appChanged) changedFieldsFromApp.push(field);
    if (remoteChanged) changedFieldsFromRemote.push(field);

    if (remoteChanged && !appChanged) {
      (merged as any)[field] = normRemote;
    } else if (remoteChanged && appChanged && normRemote !== appVal) {
      (merged as any)[field] = resolveConflict(field, appVal, normRemote);
    }
  }

  if (remotePatch.owners !== undefined || remotePatch.owner !== undefined) {
    const baseOwners = getMilestoneOwners(baseline);
    const appOwners = getMilestoneOwners(appItem);
    const remoteOwners = remotePatch.owners !== undefined
      ? normalizeOwnerList(remotePatch.owners)
      : getMilestoneOwners({ owner: remotePatch.owner ?? '' });

    const appChanged = !areOwnerListsEqual(appOwners, baseOwners);
    const remoteChanged = !areOwnerListsEqual(remoteOwners, baseOwners);

    if (appChanged) changedFieldsFromApp.push('owner');
    if (remoteChanged) changedFieldsFromRemote.push('owner');

    let chosenOwners: string[] | null = null;
    if (remoteChanged && !appChanged) {
      chosenOwners = remoteOwners;
    } else if (remoteChanged && appChanged && !areOwnerListsEqual(remoteOwners, appOwners)) {
      chosenOwners = resolveConflict('owner', appOwners, remoteOwners);
    }

    if (chosenOwners !== null) {
      const keepArray =
        Array.isArray(appItem.owners) ||
        Array.isArray(remotePatch.owners) ||
        chosenOwners.length > 1;
      merged = applyOwnersFields(merged, buildOwnersFields(chosenOwners, keepArray));
    }
  }

  // Compare subtasks via subtasksHash
  if (remotePatch.subtasks !== undefined) {
    const appSubHash = computeSubtasksHash(appItem.subtasks || []);
    const remoteSubHash = computeSubtasksHash(remotePatch.subtasks);

    const appSubChanged = appSubHash !== baseline.subtasksHash;
    const remoteSubChanged = remoteSubHash !== baseline.subtasksHash;

    if (appSubChanged) changedFieldsFromApp.push('subtasks');
    if (remoteSubChanged) changedFieldsFromRemote.push('subtasks');

    if (remoteSubChanged && !appSubChanged) {
      merged.subtasks = remotePatch.subtasks;
    } else if (remoteSubChanged && appSubChanged && remoteSubHash !== appSubHash) {
      merged.subtasks = resolveConflict('subtasks', appItem.subtasks, remotePatch.subtasks);
    }
  }

  return {
    merged,
    conflicts,
    changedFieldsFromRemote,
    changedFieldsFromApp
  };
}
