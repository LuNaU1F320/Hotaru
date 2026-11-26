import * as Y from 'yjs';
import { Milestone, PlanDocSnapshot } from '../types/milestone';

/**
 * Singleton Y.Doc instance for CRDT collaborative state
 */
export const ydoc = new Y.Doc();

/**
 * Y.Map holding all milestones keyed by milestone.id
 */
export const yMilestonesMap = ydoc.getMap<Milestone>('milestones');

/**
 * Y.Map holding shared plan markdown bodies, kept apart from milestones so
 * milestone edits never resend large documents. Keyed by `${milestoneId}|${path}`.
 */
export const yPlanDocsMap = ydoc.getMap<PlanDocSnapshot>('planDocs');
