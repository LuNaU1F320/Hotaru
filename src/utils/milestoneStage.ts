import { Milestone, MilestoneStage } from '../types/milestone';
import { getTodayStr } from '../engine/dateUtils';

export interface StageMeta {
  id: MilestoneStage;
  label: string;
  dotClass: string;
  accentClass: string;
}

export const STAGES: StageMeta[] = [
  { id: 'todo', label: '할 일', dotClass: 'bg-slate-400', accentClass: 'border-t-slate-400' },
  { id: 'in_progress', label: '진행 중', dotClass: 'bg-sky-500', accentClass: 'border-t-sky-500' },
  { id: 'review', label: '검토', dotClass: 'bg-violet-500', accentClass: 'border-t-violet-500' },
  { id: 'done', label: '완료', dotClass: 'bg-emerald-500', accentClass: 'border-t-emerald-500' }
];

export const STAGE_IDS: MilestoneStage[] = STAGES.map(s => s.id);

export function isMilestoneStage(value: unknown): value is MilestoneStage {
  return typeof value === 'string' && (STAGE_IDS as string[]).includes(value);
}

export function getStageLabel(stage: MilestoneStage): string {
  return STAGES.find(s => s.id === stage)?.label ?? stage;
}

/**
 * Stage shown on the board. An explicit stage wins; otherwise it is derived:
 * all subtasks done → done, already started → in_progress, else todo.
 * Keep in sync with deriveStage in server/horizon-core.mjs.
 */
export function getMilestoneStage(m: Milestone, today: string = getTodayStr()): MilestoneStage {
  if (isMilestoneStage(m.stage)) return m.stage;
  const subtasks = m.subtasks || [];
  if (subtasks.length > 0 && subtasks.every(s => s.done)) return 'done';
  if (m.startDate && m.startDate <= today) return 'in_progress';
  return 'todo';
}

function idNumber(m: Milestone): number {
  return parseInt(m.id.replace(/\D/g, ''), 10) || 0;
}

/** Ranked cards first (ascending), then unranked cards in milestone ID order. */
export function sortByBoardRank(list: Milestone[]): Milestone[] {
  return [...list].sort((a, b) => {
    const ra = typeof a.boardRank === 'number' ? a.boardRank : null;
    const rb = typeof b.boardRank === 'number' ? b.boardRank : null;
    if (ra !== null && rb !== null && ra !== rb) return ra - rb;
    if (ra !== null && rb === null) return -1;
    if (ra === null && rb !== null) return 1;
    return idNumber(a) - idNumber(b);
  });
}

export const RANK_STEP = 1000;
const MIN_RANK_GAP = 1e-6;

/** Rank between two neighbours, or null when the gap is too small and the column needs renumbering. */
export function computeRankBetween(prev?: number, next?: number): number | null {
  if (prev === undefined && next === undefined) return RANK_STEP;
  if (prev === undefined) return (next as number) - RANK_STEP;
  if (next === undefined) return prev + RANK_STEP;
  if (next - prev < MIN_RANK_GAP) return null;
  return (prev + next) / 2;
}

export function groupByStage(milestones: Milestone[], today: string = getTodayStr()): Record<MilestoneStage, Milestone[]> {
  const groups: Record<MilestoneStage, Milestone[]> = { todo: [], in_progress: [], review: [], done: [] };
  for (const m of milestones) groups[getMilestoneStage(m, today)].push(m);
  for (const id of STAGE_IDS) groups[id] = sortByBoardRank(groups[id]);
  return groups;
}

/**
 * Plans a Kanban move of `id` into `toStage`, placed before `beforeId` (null = end of column).
 * Returns the full updated milestone list, or null when nothing would change.
 * Only the moved card gets a new updatedAt; renumbered neighbours keep theirs.
 */
export function planBoardMove(
  milestones: Milestone[],
  id: string,
  toStage: MilestoneStage,
  beforeId: string | null,
  today: string = getTodayStr(),
  now: string = new Date().toISOString()
): Milestone[] | null {
  const target = milestones.find(m => m.id === id);
  if (!target) return null;
  if (beforeId === id) return null;

  const fromStage = getMilestoneStage(target, today);
  const originalColumn = sortByBoardRank(milestones.filter(m => getMilestoneStage(m, today) === toStage));

  if (fromStage === toStage) {
    const idx = originalColumn.findIndex(m => m.id === id);
    const currentNext = originalColumn[idx + 1]?.id ?? null;
    if (currentNext === beforeId) return null;
  }

  const column = originalColumn.filter(m => m.id !== id);
  let insertAt = beforeId ? column.findIndex(m => m.id === beforeId) : column.length;
  if (insertAt < 0) insertAt = column.length;

  const prev = column[insertAt - 1];
  const next = column[insertAt];
  const columnFullyRanked = column.every(m => typeof m.boardRank === 'number');

  const changes = new Map<string, Partial<Milestone>>();
  let rank: number | null = null;
  if (columnFullyRanked) {
    rank = computeRankBetween(prev?.boardRank, next?.boardRank);
  }

  if (rank === null) {
    const ordered = [...column.slice(0, insertAt), target, ...column.slice(insertAt)];
    ordered.forEach((m, i) => {
      const r = (i + 1) * RANK_STEP;
      if (m.id === id) {
        rank = r;
      } else if (m.boardRank !== r) {
        changes.set(m.id, { boardRank: r });
      }
    });
  }

  changes.set(id, { stage: toStage, boardRank: rank as number, updatedAt: now });

  return milestones.map(m => {
    const patch = changes.get(m.id);
    return patch ? { ...m, ...patch } : m;
  });
}
