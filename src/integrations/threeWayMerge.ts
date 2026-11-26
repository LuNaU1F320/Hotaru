import {
  Milestone,
  MilestoneBaseSnapshot,
  SyncConflictPolicy
} from '../types/milestone';
import { computeSubtasksHash } from './briefingFormatter';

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

  const merged: Milestone = {
    ...appItem,
    subtasks: [...(appItem.subtasks || [])],
    blockers: [...(appItem.blockers || [])],
    predecessors: [...(appItem.predecessors || [])]
  };

  // Fallback baseline if no snapshot exists yet
  const baseline: MilestoneBaseSnapshot = base || {
    title: appItem.title,
    startDate: appItem.startDate,
    endDate: appItem.endDate,
    status: appItem.status,
    owner: appItem.owner,
    briefing: appItem.briefing || '',
    subtasksHash: computeSubtasksHash(appItem.subtasks || [])
  };

  const resolveConflict = (fieldName: string, appVal: any, remoteVal: any) => {
    conflicts.push(fieldName);
    if (policy === 'app') return appVal;
    if (policy === 'remote') return remoteVal;
    // 'latest': compare timestamps
    const appTime = appItem.updatedAt ? Date.parse(appItem.updatedAt) : 0;
    const remoteTime = remotePatch.updatedAt ? Date.parse(remotePatch.updatedAt) : 0;
    return remoteTime >= appTime ? remoteVal : appVal;
  };

  const scalarFields: Array<'title' | 'startDate' | 'endDate' | 'status' | 'owner' | 'briefing'> = [
    'title',
    'startDate',
    'endDate',
    'status',
    'owner',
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
