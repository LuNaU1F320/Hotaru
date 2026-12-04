import { Milestone } from '../types/milestone';

export const GANTT_ORDER_STEP = 1000;
const MIN_ORDER_GAP = 1e-6;

function idNumber(m: Milestone): number {
  return parseInt(String(m.id || '').replace(/\D/g, ''), 10) || 0;
}

/**
 * Sorts milestones for Gantt display: explicitly ordered rows first (ascending),
 * then unranked rows in milestone ID order. Keep in sync with sortByGanttOrder in server/horizon-core.mjs.
 */
export function sortByGanttOrder(list: Milestone[]): Milestone[] {
  return [...list].sort((a, b) => {
    const oa = typeof a.ganttOrder === 'number' && Number.isFinite(a.ganttOrder) ? a.ganttOrder : null;
    const ob = typeof b.ganttOrder === 'number' && Number.isFinite(b.ganttOrder) ? b.ganttOrder : null;
    if (oa !== null && ob !== null && oa !== ob) return oa - ob;
    if (oa !== null && ob === null) return -1;
    if (oa === null && ob !== null) return 1;
    return idNumber(a) - idNumber(b) || String(a.id).localeCompare(String(b.id));
  });
}

/** Order value between two neighbours, or null when the gap is too small and rows need renumbering. */
export function computeGanttOrderBetween(prev?: number, next?: number): number | null {
  if (prev === undefined && next === undefined) return GANTT_ORDER_STEP;
  if (prev === undefined) return (next as number) - GANTT_ORDER_STEP;
  if (next === undefined) return prev + GANTT_ORDER_STEP;
  if (next - prev < MIN_ORDER_GAP) return null;
  return (prev + next) / 2;
}

/**
 * Plans a Gantt vertical move of `id` before `beforeId` (null = end of list).
 * Returns the full reordered milestone list, or null when nothing would change.
 * Only the moved milestone gets a new updatedAt; renumbered neighbours keep theirs.
 */
export function planGanttMove(
  milestones: Milestone[],
  id: string,
  beforeId: string | null,
  now: string = new Date().toISOString()
): Milestone[] | null {
  const sorted = sortByGanttOrder(milestones);
  const target = sorted.find(m => m.id === id);
  if (!target) return null;
  if (beforeId === id) return null;

  const currentIdx = sorted.findIndex(m => m.id === id);
  const currentNext = sorted[currentIdx + 1]?.id ?? null;
  if (currentNext === beforeId) return null;

  const others = sorted.filter(m => m.id !== id);
  if (beforeId !== null && !others.some(m => m.id === beforeId)) {
    return null;
  }
  const insertAt = beforeId ? others.findIndex(m => m.id === beforeId) : others.length;

  const prev = others[insertAt - 1];
  const next = others[insertAt];
  const allRanked = others.every(m => typeof m.ganttOrder === 'number' && Number.isFinite(m.ganttOrder));

  const changes = new Map<string, Partial<Milestone>>();
  let order: number | null = null;
  if (allRanked) {
    order = computeGanttOrderBetween(prev?.ganttOrder, next?.ganttOrder);
  }

  if (order === null) {
    const ordered = [...others.slice(0, insertAt), target, ...others.slice(insertAt)];
    ordered.forEach((m, i) => {
      const r = (i + 1) * GANTT_ORDER_STEP;
      if (m.id === id) {
        order = r;
      } else if (m.ganttOrder !== r) {
        changes.set(m.id, { ganttOrder: r });
      }
    });
  }

  changes.set(id, { ganttOrder: order as number, updatedAt: now });

  return sortByGanttOrder(
    milestones.map(m => {
      const patch = changes.get(m.id);
      return patch ? { ...m, ...patch } : m;
    })
  );
}

/**
 * Translates a target row index inside a (possibly filtered) visible list into the `beforeId`
 * needed by `planGanttMove` on the full milestone list.
 */
export function resolveBeforeIdForVisibleIndex(
  allMilestones: Milestone[],
  visibleIds: string[],
  movedId: string,
  targetVisibleIndex: number
): string | null {
  const remainingVisible = visibleIds.filter(vid => vid !== movedId);
  const clamped = Math.max(0, Math.min(remainingVisible.length, targetVisibleIndex));
  if (clamped < remainingVisible.length) {
    return remainingVisible[clamped];
  }
  const lastVisibleId = remainingVisible[remainingVisible.length - 1];
  if (!lastVisibleId) return null;
  const fullSorted = sortByGanttOrder(allMilestones);
  const lastIdx = fullSorted.findIndex(m => m.id === lastVisibleId);
  if (lastIdx === -1) return null;
  for (let i = lastIdx + 1; i < fullSorted.length; i++) {
    if (fullSorted[i].id !== movedId) return fullSorted[i].id;
  }
  return null;
}
