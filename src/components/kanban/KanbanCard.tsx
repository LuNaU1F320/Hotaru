import React from 'react';
import { AlertOctagon, CalendarDays, Diamond, Link2 } from 'lucide-react';
import { Milestone, MilestoneStage, MilestoneStatus, TeamMember } from '../../types/milestone';
import { diffDays, shortDate } from '../../engine/dateUtils';
import { inferMilestoneCategory } from '../../utils/milestoneFilters';
import { getPhaseMeta } from '../../utils/milestonePhase';
import { colorProps } from '../../utils/avatarColor';

const STATUS_BADGE: Record<MilestoneStatus, { label: string; className: string }> = {
  on_track: { label: '정상', className: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  at_risk: { label: '주의', className: 'bg-amber-50 text-amber-700 border-amber-200' },
  delayed: { label: '지연', className: 'bg-rose-50 text-rose-700 border-rose-200' }
};

interface KanbanCardProps {
  milestone: Milestone;
  stage: MilestoneStage;
  member?: TeamMember;
  today: string;
  waitingPredecessors: number;
  isSelected: boolean;
  isCascaded: boolean;
  isDragSource: boolean;
  isGhost?: boolean;
  onPointerDown?: (e: React.PointerEvent<HTMLElement>) => void;
  onClick?: () => void;
}

function dueLabel(today: string, endDate: string, stage: MilestoneStage): { text: string; className: string } {
  if (stage === 'done') return { text: '완료', className: 'text-emerald-600' };
  const days = diffDays(today, endDate);
  if (days < 0) return { text: `${-days}일 지남`, className: 'text-rose-600 font-bold' };
  if (days === 0) return { text: 'D-day', className: 'text-amber-600 font-bold' };
  return { text: `D-${days}`, className: days <= 3 ? 'text-amber-600 font-semibold' : 'text-slate-500' };
}

export const KanbanCard: React.FC<KanbanCardProps> = ({
  milestone: m,
  stage,
  member,
  today,
  waitingPredecessors,
  isSelected,
  isCascaded,
  isDragSource,
  isGhost = false,
  onPointerDown,
  onClick
}) => {
  const totalSub = m.subtasks.length;
  const doneSub = m.subtasks.filter(t => t.done).length;
  const progress = totalSub > 0 ? Math.round((doneSub / totalSub) * 100) : 0;
  const unresolvedBlockers = m.blockers.filter(b => b.tag === '블로커 발생' && !b.resolved).length;
  const status = STATUS_BADGE[m.status] ?? STATUS_BADGE.on_track;
  const due = dueLabel(today, m.endDate, stage);
  const ownerColorProps = colorProps(member?.color, 'bg-slate-100 text-slate-700 border-slate-200');
  const ownerColor = ownerColorProps.className;
  const phaseMeta = getPhaseMeta(m.phase);

  return (
    <div
      data-kanban-card={isGhost ? undefined : m.id}
      onPointerDown={onPointerDown}
      onClick={onClick}
      className={`group rounded-xl border bg-white p-3 space-y-2 text-left select-none transition-shadow ${
        isGhost ? 'shadow-xl ring-2 ring-indigo-400/60 rotate-1 cursor-grabbing' : 'shadow-2xs hover:shadow-md cursor-grab'
      } ${isSelected ? 'border-indigo-500 ring-2 ring-indigo-500/20' : 'border-slate-200'} ${
        isDragSource ? 'opacity-40' : ''
      } ${isCascaded ? 'cascade-highlight' : ''}`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-start gap-1.5 min-w-0">
          {m.isDiamond && <Diamond className="w-3.5 h-3.5 mt-0.5 shrink-0 text-indigo-600 fill-indigo-600" />}
          <p className="text-[13px] font-semibold text-slate-900 leading-snug break-words">{m.title}</p>
        </div>
        <span className={`shrink-0 px-1.5 py-0.5 rounded-md border text-[10px] font-bold ${status.className}`}>
          {status.label}
        </span>
      </div>

      <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
        <span className="font-mono text-slate-400">{m.id}</span>
        <span className={`inline-flex items-center px-1.5 rounded border font-semibold max-w-[110px] truncate ${ownerColor}`} style={ownerColorProps.style}>
          {m.owner}
        </span>
        <span className="px-1.5 rounded bg-slate-100 text-slate-600">{inferMilestoneCategory(m)}</span>
        {phaseMeta && (
          <span className={`px-1.5 rounded border font-semibold ${phaseMeta.badgeClass}`}>
            {phaseMeta.label}
          </span>
        )}
      </div>

      {totalSub > 0 && (
        <div className="flex items-center gap-2">
          <div className="flex-1 h-1.5 rounded-full bg-slate-100 overflow-hidden">
            <div
              className={`h-full rounded-full ${progress === 100 ? 'bg-emerald-500' : 'bg-indigo-500'}`}
              style={{ width: `${progress}%` }}
            />
          </div>
          <span className="text-[10px] font-semibold text-slate-500 tabular-nums">
            {doneSub}/{totalSub}
          </span>
        </div>
      )}

      <div className="flex items-center justify-between gap-2 text-[10px]">
        <span className="inline-flex items-center gap-1 text-slate-500">
          <CalendarDays className="w-3 h-3" />
          {m.isDiamond ? shortDate(m.startDate) : `${shortDate(m.startDate)} ~ ${shortDate(m.endDate)}`}
        </span>
        <span className={due.className}>{due.text}</span>
      </div>

      {(unresolvedBlockers > 0 || waitingPredecessors > 0) && (
        <div className="flex flex-wrap gap-1.5 text-[10px] font-semibold">
          {unresolvedBlockers > 0 && (
            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-rose-50 text-rose-700 border border-rose-200">
              <AlertOctagon className="w-3 h-3" />
              블로커 {unresolvedBlockers}
            </span>
          )}
          {waitingPredecessors > 0 && stage !== 'done' && (
            <span
              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 border border-slate-200"
              title="완료되지 않은 선행 마일스톤이 있습니다"
            >
              <Link2 className="w-3 h-3" />
              선행 대기 {waitingPredecessors}
            </span>
          )}
        </div>
      )}
    </div>
  );
};
