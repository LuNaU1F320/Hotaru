import type { Milestone } from '../types/milestone';
import { areOwnerListsEqual, getMilestoneOwners } from './milestoneOwners';

const STATUS_LABELS: Record<string, string> = { on_track: '정상', at_risk: '주의', delayed: '지연' };
const STAGE_LABELS: Record<string, string> = { todo: '할 일', in_progress: '진행 중', review: '검토', done: '완료' };
const PHASE_LABELS: Record<string, string> = { prototype: '프로토타입', alpha: '알파', beta: '베타', release: '릴리즈' };

const TRACKED_FIELDS: { key: keyof Milestone; label: string; format?: (value: unknown) => string }[] = [
  { key: 'title', label: '제목' },
  { key: 'startDate', label: '시작일' },
  { key: 'endDate', label: '종료일' },
  { key: 'status', label: '상태', format: v => STATUS_LABELS[String(v)] ?? String(v) },
  { key: 'stage', label: '단계', format: v => STAGE_LABELS[String(v)] ?? String(v) },
  { key: 'phase', label: '개발 단계', format: v => PHASE_LABELS[String(v)] ?? String(v) }
];

/** Human-readable list of what a patch changes on a milestone; empty when nothing notification-worthy changed. */
export function describeMilestoneChanges(before: Milestone, patch: Partial<Milestone>): string[] {
  const changes: string[] = [];
  const show = (value: unknown, format?: (value: unknown) => string) =>
    value === undefined || value === null || value === '' ? '없음' : format ? format(value) : String(value);

  const pushField = (key: keyof Milestone, label: string, format?: (value: unknown) => string) => {
    if (!(key in patch) || patch[key] === before[key]) return;
    changes.push(`${label}: ${show(before[key], format)} → ${show(patch[key], format)}`);
  };

  pushField('title', '제목');
  if ('owner' in patch || 'owners' in patch) {
    const beforeOwners = getMilestoneOwners(before);
    const afterOwners = getMilestoneOwners({
      owner: 'owner' in patch ? (patch.owner ?? '') : before.owner,
      owners: 'owners' in patch ? patch.owners : before.owners
    });
    if (!areOwnerListsEqual(beforeOwners, afterOwners)) {
      changes.push(`담당자: ${show(beforeOwners.join(', '))} → ${show(afterOwners.join(', '))}`);
    }
  }
  for (const { key, label, format } of TRACKED_FIELDS) {
    if (key === 'title') continue;
    pushField(key, label, format);
  }
  return changes;
}
