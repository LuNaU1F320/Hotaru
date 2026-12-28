import { Milestone, ProjectData } from '../types/milestone';
import { sortByGanttOrder } from './ganttOrder';

export type ConflictItemKind = 'only_in_file' | 'only_in_server' | 'modified' | 'duplicate_rename';

export interface DuplicateRenamePair {
  pairKey: string;
  fileMilestone: Milestone;
  serverMilestone: Milestone;
  reason: 'previous_id' | 'github_issue' | 'notion_page';
  reasonLabel: string;
}

export interface ConflictMilestoneItem {
  key: string;
  kind: ConflictItemKind;
  fileMilestone?: Milestone;
  serverMilestone?: Milestone;
  changedFields: string[];
  duplicatePair?: DuplicateRenamePair;
}

export interface GanttConflictAnalysis {
  hasDifference: boolean;
  fileCount: number;
  serverCount: number;
  onlyInFileCount: number;
  onlyInServerCount: number;
  modifiedCount: number;
  duplicatePairs: DuplicateRenamePair[];
  items: ConflictMilestoneItem[];
  metaChangedFields: string[];
}

export type MergeChoice = 'file' | 'server' | 'both' | 'drop';

/** Fields ignored when comparing whether two milestone snapshots differ meaningfully. */
const VOLATILE_FIELDS = new Set(['updatedAt']);

function normalizeValue(val: unknown): unknown {
  if (val === undefined) return undefined;
  if (val === null || typeof val !== 'object') return val;
  if (Array.isArray(val)) return val.map(normalizeValue);
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(val as Record<string, unknown>).sort()) {
    const v = (val as Record<string, unknown>)[key];
    if (v !== undefined) out[key] = normalizeValue(v);
  }
  return out;
}

export function diffMilestoneFields(a: Milestone, b: Milestone): string[] {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  const changed: string[] = [];
  for (const key of keys) {
    if (VOLATILE_FIELDS.has(key)) continue;
    const va = normalizeValue((a as unknown as Record<string, unknown>)[key]);
    const vb = normalizeValue((b as unknown as Record<string, unknown>)[key]);
    if (JSON.stringify(va) !== JSON.stringify(vb)) {
      changed.push(key);
    }
  }
  return changed;
}

function findDuplicateReason(
  fileM: Milestone,
  serverM: Milestone
): { reason: DuplicateRenamePair['reason']; label: string } | null {
  if (
    (fileM.previousIds && fileM.previousIds.includes(serverM.id)) ||
    (serverM.previousIds && serverM.previousIds.includes(fileM.id))
  ) {
    return { reason: 'previous_id', label: `ID 변경 이력 (${serverM.id} ↔ ${fileM.id})` };
  }
  if (
    typeof fileM.githubIssueNumber === 'number' &&
    typeof serverM.githubIssueNumber === 'number' &&
    fileM.githubIssueNumber === serverM.githubIssueNumber
  ) {
    return { reason: 'github_issue', label: `동일 GitHub 이슈 #${fileM.githubIssueNumber}` };
  }
  if (
    fileM.notionPageId &&
    serverM.notionPageId &&
    fileM.notionPageId === serverM.notionPageId
  ) {
    return { reason: 'notion_page', label: '동일 Notion 페이지' };
  }
  return null;
}

/**
 * Compares milestones (and basic project meta) between a .gantt file and the sync server room.
 * Detects added, removed, modified items, and potential ID-rename duplicates via previousIds / GitHub issue / Notion page.
 */
export function analyzeGanttServerConflict(
  fileProject: ProjectData,
  serverMilestones: Milestone[],
  serverMeta?: Partial<ProjectData> | null
): GanttConflictAnalysis {
  const fileList = sortByGanttOrder(fileProject.milestones || []);
  const serverList = sortByGanttOrder(serverMilestones || []);

  const fileById = new Map(fileList.map(m => [m.id, m]));
  const serverById = new Map(serverList.map(m => [m.id, m]));

  const onlyInFileRaw = fileList.filter(m => !serverById.has(m.id));
  const onlyInServerRaw = serverList.filter(m => !fileById.has(m.id));

  // Detect rename duplicates between unmatched file and server milestones
  const duplicatePairs: DuplicateRenamePair[] = [];
  const matchedFileIds = new Set<string>();
  const matchedServerIds = new Set<string>();

  for (const fm of onlyInFileRaw) {
    for (const sm of onlyInServerRaw) {
      if (matchedServerIds.has(sm.id)) continue;
      const match = findDuplicateReason(fm, sm);
      if (match) {
        matchedFileIds.add(fm.id);
        matchedServerIds.add(sm.id);
        duplicatePairs.push({
          pairKey: `dup:${fm.id}<->${sm.id}`,
          fileMilestone: fm,
          serverMilestone: sm,
          reason: match.reason,
          reasonLabel: match.label
        });
        break;
      }
    }
  }

  const items: ConflictMilestoneItem[] = [];

  for (const pair of duplicatePairs) {
    items.push({
      key: pair.pairKey,
      kind: 'duplicate_rename',
      fileMilestone: pair.fileMilestone,
      serverMilestone: pair.serverMilestone,
      changedFields: diffMilestoneFields(pair.fileMilestone, pair.serverMilestone),
      duplicatePair: pair
    });
  }

  for (const fm of onlyInFileRaw) {
    if (matchedFileIds.has(fm.id)) continue;
    items.push({
      key: `file:${fm.id}`,
      kind: 'only_in_file',
      fileMilestone: fm,
      changedFields: []
    });
  }

  for (const sm of onlyInServerRaw) {
    if (matchedServerIds.has(sm.id)) continue;
    items.push({
      key: `server:${sm.id}`,
      kind: 'only_in_server',
      serverMilestone: sm,
      changedFields: []
    });
  }

  let modifiedCount = 0;
  for (const fm of fileList) {
    const sm = serverById.get(fm.id);
    if (!sm) continue;
    const changed = diffMilestoneFields(fm, sm);
    if (changed.length > 0) {
      modifiedCount += 1;
      items.push({
        key: `mod:${fm.id}`,
        kind: 'modified',
        fileMilestone: fm,
        serverMilestone: sm,
        changedFields: changed
      });
    }
  }

  const metaChangedFields: string[] = [];
  if (serverMeta) {
    const keys: Array<keyof Pick<ProjectData, 'name' | 'description' | 'targetLaunchDate' | 'dividers' | 'customCategories' | 'members'>> = [
      'name',
      'description',
      'targetLaunchDate',
      'dividers',
      'customCategories',
      'members'
    ];
    for (const k of keys) {
      if (serverMeta[k] === undefined) continue;
      if (JSON.stringify(normalizeValue(fileProject[k])) !== JSON.stringify(normalizeValue(serverMeta[k]))) {
        metaChangedFields.push(k);
      }
    }
  }

  const hasDifference = items.length > 0 || metaChangedFields.length > 0;

  return {
    hasDifference,
    fileCount: fileList.length,
    serverCount: serverList.length,
    onlyInFileCount: onlyInFileRaw.length - matchedFileIds.size,
    onlyInServerCount: onlyInServerRaw.length - matchedServerIds.size,
    modifiedCount,
    duplicatePairs,
    items,
    metaChangedFields
  };
}

/**
 * Builds the default merge choices (preferring file for file-only/modified/rename items,
 * and keeping server-only items out unless user opts in — matching git-pull intuition).
 */
export function buildDefaultMergeChoices(analysis: GanttConflictAnalysis): Record<string, MergeChoice> {
  const choices: Record<string, MergeChoice> = {};
  for (const item of analysis.items) {
    if (item.kind === 'only_in_file') choices[item.key] = 'file';
    else if (item.kind === 'only_in_server') choices[item.key] = 'drop';
    else choices[item.key] = 'file';
  }
  return choices;
}

/**
 * Produces the merged milestone list from user choices per conflict item.
 * Also remaps predecessor references when a duplicate_rename pair resolves to one ID.
 */
export function buildMergedMilestones(
  fileMilestones: Milestone[],
  serverMilestones: Milestone[],
  analysis: GanttConflictAnalysis,
  choices: Record<string, MergeChoice>
): Milestone[] {
  const fileById = new Map(fileMilestones.map(m => [m.id, m]));
  const serverById = new Map(serverMilestones.map(m => [m.id, m]));
  const handledFileIds = new Set<string>();
  const handledServerIds = new Set<string>();
  const idRemap = new Map<string, string>();
  const result: Milestone[] = [];

  for (const item of analysis.items) {
    const choice = choices[item.key] ?? 'file';
    if (item.fileMilestone) handledFileIds.add(item.fileMilestone.id);
    if (item.serverMilestone) handledServerIds.add(item.serverMilestone.id);

    if (item.kind === 'duplicate_rename' && item.fileMilestone && item.serverMilestone) {
      if (choice === 'file') {
        const prevIds = Array.from(new Set([...(item.fileMilestone.previousIds || []), item.serverMilestone.id])).filter(
          id => id !== item.fileMilestone!.id
        );
        result.push(prevIds.length > 0 ? { ...item.fileMilestone, previousIds: prevIds } : item.fileMilestone);
        idRemap.set(item.serverMilestone.id, item.fileMilestone.id);
      } else if (choice === 'server') {
        const prevIds = Array.from(new Set([...(item.serverMilestone.previousIds || []), item.fileMilestone.id])).filter(
          id => id !== item.serverMilestone!.id
        );
        result.push(prevIds.length > 0 ? { ...item.serverMilestone, previousIds: prevIds } : item.serverMilestone);
        idRemap.set(item.fileMilestone.id, item.serverMilestone.id);
      } else if (choice === 'both') {
        result.push(item.fileMilestone, item.serverMilestone);
      }
      continue;
    }

    if (item.kind === 'only_in_file' && item.fileMilestone) {
      if (choice === 'file') result.push(item.fileMilestone);
      continue;
    }

    if (item.kind === 'only_in_server' && item.serverMilestone) {
      if (choice === 'server') result.push(item.serverMilestone);
      continue;
    }

    if (item.kind === 'modified' && item.fileMilestone && item.serverMilestone) {
      result.push(choice === 'server' ? item.serverMilestone : item.fileMilestone);
    }
  }

  // Keep identical milestones unchanged
  for (const fm of fileMilestones) {
    if (!handledFileIds.has(fm.id) && serverById.has(fm.id)) {
      result.push(fm);
    }
  }
  // Safety: any server-only not covered (shouldn't happen)
  for (const sm of serverMilestones) {
    if (!handledServerIds.has(sm.id) && !fileById.has(sm.id)) {
      result.push(sm);
    }
  }

  const finalIds = new Set(result.map(m => m.id));
  const remapped = result.map(m => {
    if (!Array.isArray(m.predecessors) || m.predecessors.length === 0) return m;
    const nextPreds = Array.from(
      new Set(
        m.predecessors
          .map(p => idRemap.get(p) ?? p)
          .filter(p => p !== m.id && finalIds.has(p))
      )
    );
    return JSON.stringify(nextPreds) === JSON.stringify(m.predecessors) ? m : { ...m, predecessors: nextPreds };
  });

  return sortByGanttOrder(remapped);
}
