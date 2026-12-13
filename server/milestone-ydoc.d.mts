import type * as Yjs from 'yjs';
import type { Milestone } from '../src/types/milestone';

type YModule = typeof Yjs;

export declare const MILESTONE_LIST_FIELDS: readonly string[];
export declare function valuesEqual(a: unknown, b: unknown): boolean;
export declare function readMilestoneEntry(Y: YModule, entry: unknown): Milestone | null;
export declare function readMilestones(Y: YModule, milestonesMap: Yjs.Map<unknown>): Milestone[];
export declare function writeMilestones(
  Y: YModule,
  milestonesMap: Yjs.Map<unknown>,
  milestones: Milestone[],
  options?: { removeMissing?: boolean }
): void;
