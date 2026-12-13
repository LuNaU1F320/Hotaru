import * as Y from 'yjs';
import { Milestone, PlanDocSnapshot } from '../types/milestone';
import { readMilestones, writeMilestones } from '../../server/milestone-ydoc.mjs';

/**
 * Singleton Y.Doc instance for CRDT collaborative state
 */
export const ydoc = new Y.Doc();

/**
 * Y.Map holding all milestones keyed by milestone.id. Each value is a Y.Map of the milestone's
 * fields (see server/milestone-ydoc.mjs); go through readYMilestones / writeYMilestones.
 */
export const yMilestonesMap = ydoc.getMap<unknown>('milestones');

/**
 * Y.Map holding shared plan markdown bodies, kept apart from milestones so
 * milestone edits never resend large documents. Keyed by `${milestoneId}|${path}`.
 */
export const yPlanDocsMap = ydoc.getMap<PlanDocSnapshot>('planDocs');

export function readYMilestones(): Milestone[] {
  return readMilestones(Y, yMilestonesMap);
}

/**
 * Records only the fields that differ from the shared state. `replace` also deletes milestones
 * missing from the list; without it the list is an upsert. Call inside a transaction.
 */
export function writeYMilestones(milestones: Milestone[], mode: 'replace' | 'upsert'): void {
  writeMilestones(Y, yMilestonesMap, milestones, { removeMissing: mode === 'replace' });
}
