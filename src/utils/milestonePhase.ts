import { MilestonePhase } from '../types/milestone';

export interface PhaseMeta {
  id: MilestonePhase;
  label: string;
  badgeClass: string;
}

export const PHASES: PhaseMeta[] = [
  { id: 'prototype', label: '프로토타입', badgeClass: 'bg-purple-50 text-purple-700 border-purple-200' },
  { id: 'alpha', label: '알파', badgeClass: 'bg-sky-50 text-sky-700 border-sky-200' },
  { id: 'beta', label: '베타', badgeClass: 'bg-amber-50 text-amber-700 border-amber-200' },
  { id: 'release', label: '릴리즈', badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200' }
];

export const PHASE_IDS: MilestonePhase[] = PHASES.map(p => p.id);

export function isMilestonePhase(value: unknown): value is MilestonePhase {
  return typeof value === 'string' && (PHASE_IDS as string[]).includes(value);
}

export function getPhaseMeta(phase: unknown): PhaseMeta | undefined {
  return isMilestonePhase(phase) ? PHASES.find(p => p.id === phase) : undefined;
}

export function getPhaseLabel(phase: MilestonePhase): string {
  return PHASES.find(p => p.id === phase)?.label ?? phase;
}
