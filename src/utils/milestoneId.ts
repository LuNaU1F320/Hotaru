import type { MilestonePhase } from '../types/milestone';

const PHASE_PREFIX: Record<MilestonePhase, string> = {
  prototype: 'P',
  alpha: 'A',
  beta: 'B',
  release: 'R'
};

/** Returns the default ID prefix for a phase: P (prototype), A (alpha), B (beta), R (release), or M (unassigned). */
export function phaseIdPrefix(phase?: MilestonePhase | ''): string {
  return phase && phase in PHASE_PREFIX ? PHASE_PREFIX[phase as MilestonePhase] : 'M';
}

/** Suggests the next sequential ID for the given phase prefix (e.g. P1, A2, B1, R1, M3). */
export function suggestNextMilestoneId(milestones: ReadonlyArray<{ id: string }>, phase?: MilestonePhase | ''): string {
  const prefix = phaseIdPrefix(phase);
  const pattern = new RegExp(`^${prefix}(\\d+)$`, 'i');
  const used = new Set(milestones.map(m => m.id));
  let maxNum = 0;
  for (const m of milestones) {
    const match = pattern.exec(m.id.trim());
    if (match) {
      const n = parseInt(match[1], 10);
      if (!Number.isNaN(n) && n > maxNum) maxNum = n;
    }
  }
  let next = maxNum + 1;
  while (used.has(`${prefix}${next}`)) next += 1;
  return `${prefix}${next}`;
}

/** Validates a custom or renamed milestone ID. Returns an error message or null when valid. */
export function validateMilestoneId(
  raw: string,
  existingIds: ReadonlyArray<string>,
  ignoreId?: string
): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return 'ID를 입력하세요.';
  if (trimmed.length > 40) return 'ID는 40자 이하로 입력하세요.';
  if (/[\s|/\\]/.test(trimmed)) return 'ID에는 공백, |, /, \\ 문자를 사용할 수 없습니다.';
  if (existingIds.some(id => id !== ignoreId && id === trimmed)) {
    return `'${trimmed}' ID는 이미 사용 중입니다.`;
  }
  return null;
}
