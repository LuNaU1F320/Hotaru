import { Milestone } from '../types/milestone';

/**
 * Build predecessor -> [successors] adjacency map
 */
export function buildSuccessorsMap(milestones: Milestone[]): Record<string, string[]> {
  const map: Record<string, string[]> = {};
  for (const m of milestones) {
    map[m.id] = [];
  }
  for (const m of milestones) {
    for (const pId of m.predecessors) {
      if (map[pId]) {
        map[pId].push(m.id);
      }
    }
  }
  return map;
}

/**
 * Cycle detection using DFS:
 * Checks if adding dependency (candidatePredId -> targetId) creates a cycle.
 * A cycle occurs if candidatePredId is reachable from targetId in the current graph.
 */
export function wouldCreateCycle(
  milestones: Milestone[],
  targetId: string,
  candidatePredId: string
): boolean {
  if (targetId === candidatePredId) return true;

  const succMap = buildSuccessorsMap(milestones);
  const visited = new Set<string>();
  const stack = [targetId];

  while (stack.length > 0) {
    const curr = stack.pop()!;
    if (curr === candidatePredId) return true;
    if (visited.has(curr)) continue;
    visited.add(curr);

    const nextNodes = succMap[curr] || [];
    for (const next of nextNodes) {
      stack.push(next);
    }
  }

  return false;
}
