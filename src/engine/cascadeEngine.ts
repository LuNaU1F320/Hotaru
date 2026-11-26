import { Milestone, CascadeResult } from '../types/milestone';
import { addDays, diffDays } from './dateUtils';
import { buildSuccessorsMap } from './cycleDetector';

export interface DateSnapshot {
  startDate: string;
  endDate: string;
}

/**
 * Propagate schedule changes downstream using BFS / Topological relaxation.
 * Enforces Finish-to-Start dependency:
 *   successor.startDate >= predecessor.endDate + 1 day
 * Preserves each successor's duration.
 *
 * @param milestones - Array of milestones to mutate/adjust
 * @param sourceIds - IDs of milestones that were directly changed
 * @param preChangeDates - Original dates snapshot before the changes
 * @returns Map of { [milestoneId]: { delta: number, fromId: string } }
 */
export function propagateCascade(
  milestones: Milestone[],
  sourceIds: string[],
  preChangeDates: Record<string, DateSnapshot>
): Record<string, CascadeResult> {
  const byId: Record<string, Milestone> = {};
  milestones.forEach(m => { byId[m.id] = m; });
  const succMap = buildSuccessorsMap(milestones);

  const queue = [...sourceIds];
  const cascadeEffects: Record<string, CascadeResult> = {};

  let iterations = 0;
  const maxIterations = milestones.length * milestones.length + 50;

  while (queue.length > 0 && iterations < maxIterations) {
    iterations++;
    const currId = queue.shift()!;
    const curr = byId[currId];
    if (!curr) continue;

    const successors = succMap[currId] || [];
    for (const succId of successors) {
      const succ = byId[succId];
      if (!succ) continue;

      // Finish-to-Start earliest allowed start date is curr.endDate + 1 day
      const requiredStart = addDays(curr.endDate, 1);
      if (diffDays(succ.startDate, requiredStart) > 0) {
        const duration = Math.max(0, diffDays(succ.startDate, succ.endDate));
        succ.startDate = requiredStart;
        succ.endDate = succ.isDiamond ? requiredStart : addDays(requiredStart, duration);

        const origStart = preChangeDates[succId] ? preChangeDates[succId].startDate : succ.startDate;
        const totalDelta = diffDays(origStart, succ.startDate);

        if (totalDelta > 0) {
          cascadeEffects[succId] = { delta: totalDelta, fromId: currId };
        }
        queue.push(succId);
      }
    }
  }

  return cascadeEffects;
}
