import React from 'react';
import { useMilestoneStore } from '../../store/useMilestoneStore';
import { shortDate } from '../../engine/dateUtils';
import { getFilteredMilestones, inferMilestoneCategory } from '../../utils/milestoneFilters';
import { getPhaseMeta } from '../../utils/milestonePhase';
import { colorProps } from '../../utils/avatarColor';
import { Milestone } from '../../types/milestone';
import { AlertTriangle, GripVertical } from 'lucide-react';
import { ROW_HEIGHT } from './GanttGrid';

interface LeftMilestoneRowsProps {
  draggingId?: string | null;
  onStartRowDrag?: (e: React.MouseEvent | React.TouchEvent, milestone: Milestone) => void;
}

export const LeftMilestoneRows: React.FC<LeftMilestoneRowsProps> = ({ draggingId, onStartRowDrag }) => {
  const {
    milestones,
    currentProject,
    selectedId,
    cascadeInfo,
    openDrawer,
    setHoveredMilestone,
    searchQuery,
    filterOwner,
    filterFeature,
    filterTask,
    filterPhase
  } = useMilestoneStore();

  const members = currentProject?.members || [];
  const visibleMilestones = getFilteredMilestones(milestones, {
    searchQuery,
    filterOwner,
    filterFeature,
    filterTask,
    filterPhase
  });

  return (
    <div
      data-gantt-sidebar="true"
      data-gantt-left="true"
      className="sticky left-0 z-20 w-[270px] sm:w-[310px] shrink-0 bg-white border-r border-slate-200 shadow-[4px_0_12px_-4px_rgba(15,23,42,0.06)] cursor-default"
    >
      {/* Header */}
      <div className="sticky top-0 z-10 h-[55px] px-4 border-b border-slate-200 bg-slate-50 flex items-center justify-between text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
        <span>마일스톤 / 담당자</span>
        <span>진행률</span>
      </div>

      {/* Rows */}
      <div className="divide-y divide-slate-100">
        {visibleMilestones.map(m => {
          const isSelected = selectedId === m.id;
          const cascade = cascadeInfo[m.id];
          const member = members.find(tm => tm.name === m.owner) || {
            name: m.owner,
            color: 'bg-slate-100 text-slate-700 border-slate-200'
          };

          const totalSub = m.subtasks.length;
          const doneSub = m.subtasks.filter(t => t.done).length;
          const progress = totalSub > 0 ? Math.round((doneSub / totalSub) * 100) : 0;
          const unresolvedBlockers = m.blockers.filter(b => b.tag === '블로커 발생' && !b.resolved).length;
          const category = inferMilestoneCategory(m);
          const phaseMeta = getPhaseMeta(m.phase);
          const isDraggingRow = draggingId === m.id;

          const dotColor =
            m.status === 'delayed' || cascade
              ? 'bg-rose-500 ring-rose-100'
              : m.status === 'at_risk'
              ? 'bg-amber-500 ring-amber-100'
              : 'bg-emerald-500 ring-emerald-100';

          return (
            <div
              key={m.id}
              style={{ height: `${ROW_HEIGHT}px` }}
              onClick={() => openDrawer(m.id)}
              onMouseDown={(e) => onStartRowDrag?.(e, m)}
              onTouchStart={(e) => onStartRowDrag?.(e, m)}
              onMouseEnter={() => setHoveredMilestone(m.id)}
              onMouseLeave={() => setHoveredMilestone(null)}
              className={`group px-3.5 flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                isDraggingRow
                  ? 'bg-indigo-50/90 ring-1 ring-inset ring-indigo-300 cursor-grabbing'
                  : isSelected
                  ? 'bg-indigo-50/75'
                  : 'hover:bg-slate-50/90'
              }`}
            >
              <div className="min-w-0 flex-1 flex items-center gap-2">
                <span
                  className="text-slate-300 group-hover:text-slate-500 shrink-0 cursor-grab active:cursor-grabbing -ml-1"
                  title="위아래로 드래그하여 순서 변경"
                >
                  <GripVertical className="w-3.5 h-3.5" />
                </span>
                <span className={`w-2.5 h-2.5 rounded-full shrink-0 ring-4 ${dotColor}`} />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="text-[10px] font-bold text-slate-400 shrink-0">{m.id}</span>
                    <span className="text-xs font-semibold text-slate-800 truncate">{m.title}</span>
                    {phaseMeta && (
                      <span className={`shrink-0 px-1.5 py-0.2 rounded text-[9px] font-bold border ${phaseMeta.badgeClass}`}>
                        {phaseMeta.label}
                      </span>
                    )}
                    {m.githubIssueNumber && (
                      <span className="shrink-0 text-[9px] font-bold px-1 rounded bg-slate-100 text-slate-600 border border-slate-200" title={`GitHub Issue #${m.githubIssueNumber}`}>
                        #{m.githubIssueNumber}
                      </span>
                    )}
                    {unresolvedBlockers > 0 && (
                      <span
                        className="shrink-0 inline-flex items-center justify-center w-4 h-4 rounded-full bg-rose-100 text-rose-600"
                        title={`미해결 블로커 ${unresolvedBlockers}건`}
                      >
                        <AlertTriangle className="w-2.5 h-2.5" />
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5 mt-1 min-w-0">
                    <span className={`inline-flex items-center px-1.5 py-0.2 rounded text-[10px] font-semibold border shrink-0 max-w-[84px] truncate ${colorProps(member.color).className}`} style={colorProps(member.color).style}>
                      {m.owner}
                    </span>
                    <span className="text-[10px] text-slate-400 truncate">{category}</span>
                    <span className="text-[10px] text-slate-400 shrink-0">
                      {shortDate(m.startDate)}–{shortDate(m.endDate)}
                    </span>
                    {cascade && (
                      <span className="text-[10px] font-bold text-rose-600 shrink-0">+{cascade.delta}일</span>
                    )}
                  </div>
                </div>
              </div>

              <div className="shrink-0 flex flex-col items-end gap-1">
                <span className={`text-[11px] font-bold ${progress === 100 ? 'text-emerald-600' : 'text-slate-600'}`}>
                  {progress}%
                </span>
                <div className="w-12 h-1.5 bg-slate-100 rounded-full overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${
                      progress === 100 ? 'bg-emerald-500' : 'bg-indigo-500'
                    }`}
                    style={{ width: `${progress}%` }}
                  />
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
