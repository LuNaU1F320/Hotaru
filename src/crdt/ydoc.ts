import * as Y from 'yjs';
import { Milestone, PlanDocSnapshot } from '../types/milestone';
import { readMilestones, writeMilestones } from '../../server/milestone-ydoc.mjs';

/**
 * Y.Doc of the room (project) that is currently open. A new doc is created every time a project is
 * opened (see crdt/provider.ts `activateRoom`), so the exports below are live bindings: always read
 * them at call time instead of caching them.
 */
export let ydoc = new Y.Doc();

/**
 * Y.Map holding all milestones keyed by milestone.id. Each value is a Y.Map of the milestone's
 * fields (see server/milestone-ydoc.mjs); go through readYMilestones / writeYMilestones.
 */
export let yMilestonesMap = ydoc.getMap<unknown>('milestones');

/**
 * Y.Map holding shared plan markdown bodies, kept apart from milestones so
 * milestone edits never resend large documents. Keyed by `${milestoneId}|${path}`.
 */
export let yPlanDocsMap = ydoc.getMap<PlanDocSnapshot>('planDocs');

/** Project metadata shared through the room (name, description, targetLaunchDate, members as JSON). */
export let yMetaMap = ydoc.getMap<string>('meta');

/** Replaces the active doc with a fresh one and returns it. The caller destroys the old doc. */
export function replaceYDoc(): Y.Doc {
  ydoc = new Y.Doc();
  yMilestonesMap = ydoc.getMap<unknown>('milestones');
  yPlanDocsMap = ydoc.getMap<PlanDocSnapshot>('planDocs');
  yMetaMap = ydoc.getMap<string>('meta');
  return ydoc;
}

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
