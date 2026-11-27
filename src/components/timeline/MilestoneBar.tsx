import React from 'react';
import { Milestone } from '../../types/milestone';
import { useMilestoneStore } from '../../store/useMilestoneStore';
import { diffDays } from '../../engine/dateUtils';
import { GanttItemLabel } from './GanttItemLabel';

/** Even a one-day task stays wide enough to see and grab at the smallest zoom. */
const MIN_BAR_PX = 24;

interface MilestoneBarProps {
  milestone: Milestone;
  onStartDrag: (e: React.MouseEvent | React.TouchEvent, mode: 'move' | 'resize') => void;
}

export const MilestoneBar: React.FC<MilestoneBarProps> = ({ milestone, onStartDrag }) => {
  const {
    selectedId,
    cascadeInfo,
    dayWidth,
    timelineStartStr,
    activeEditors,
    userProfile,
    openDrawer,
    setHoveredMilestone
  } = useMilestoneStore();

  const startOffset = diffDays(timelineStartStr, milestone.startDate);
  const durationDays = Math.max(1, diffDays(milestone.startDate, milestone.endDate) + 1);
  const leftPx = startOffset * dayWidth;
  const widthPx = Math.max(MIN_BAR_PX, durationDays * dayWidth);

  const totalSub = milestone.subtasks.length;
  const doneSub = milestone.subtasks.filter(t => t.done).length;
  const progress = totalSub > 0 ? Math.round((doneSub / totalSub) * 100) : 0;

  const isSelected = selectedId === milestone.id;
  const cascade = cascadeInfo[milestone.id];
  const unresolvedBlockers = milestone.blockers.filter(b => b.tag === '블로커 발생' && !b.resolved).length;

  const otherEditors = activeEditors.filter(
    e => e.milestoneId === milestone.id && e.user.name !== userProfile?.nickname
  );

  let barBg = 'bg-indigo-50 border-indigo-400';
  let fillBg = 'bg-indigo-500/30';
  if (cascade || milestone.status === 'delayed') {
    barBg = 'bg-rose-50 border-rose-500';
    fillBg = 'bg-rose-500/30';
  } else if (milestone.status === 'at_risk') {
    barBg = 'bg-amber-50 border-amber-500';
    fillBg = 'bg-amber-400/40';
  } else if (progress === 100) {
    barBg = 'bg-emerald-50 border-emerald-500';
    fillBg = 'bg-emerald-500/35';
  }

  return (
    <div
      data-gantt-item="true"
      style={{
        left: `${leftPx}px`,
        width: `${widthPx}px`
      }}
      title={`${milestone.id} ${milestone.title} (${progress}%)`}
      onClick={() => openDrawer(milestone.id)}
      onMouseDown={(e) => onStartDrag(e, 'move')}
      onTouchStart={(e) => onStartDrag(e, 'move')}
      onMouseEnter={() => setHoveredMilestone(milestone.id)}
      onMouseLeave={() => setHoveredMilestone(null)}
      className={`absolute top-1/2 -translate-y-1/2 h-5 rounded-md border-[1.5px] shadow-2xs cursor-grab active:cursor-grabbing select-none transition-shadow group ${barBg} ${
        cascade ? 'cascade-highlight border-2' : ''
      } ${isSelected ? 'ring-2 ring-indigo-500 ring-offset-1' : 'hover:shadow-md'}`}
    >
      <GanttItemLabel title={milestone.title} />

      {/* Progress is shown by the fill only; the exact number is in the tooltip and the left list */}
      <div
        className={`absolute inset-y-0 left-0 rounded-l-[4px] ${
          progress === 100 ? 'rounded-r-[4px]' : ''
        } ${fillBg} pointer-events-none transition-all duration-300`}
        style={{ width: `${progress}%` }}
      />

      {/* Right Resize Handle */}
      <div
        onMouseDown={(e) => {
          e.stopPropagation();
          onStartDrag(e, 'resize');
        }}
        onTouchStart={(e) => {
          e.stopPropagation();
          onStartDrag(e, 'resize');
        }}
        className="absolute top-0 right-0 bottom-0 w-3 cursor-ew-resize rounded-r-md flex items-center justify-center opacity-0 group-hover:opacity-100 hover:bg-slate-900/15 transition-opacity"
        title="드래그하여 기간 조절"
      >
        <div className="w-0.5 h-2.5 bg-slate-500/70 rounded-full" />
      </div>

      {/* Status badges to the right of the bar; the title stays above it */}
      {(cascade || unresolvedBlockers > 0 || otherEditors.length > 0) && (
        <div
          style={{ left: `${widthPx + 8}px` }}
          className="absolute top-1/2 -translate-y-1/2 flex items-center gap-1.5 pointer-events-none z-20 whitespace-nowrap"
        >
          {cascade && (
            <span className="px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-rose-600 text-white shadow-2xs">
              연쇄 영향 (+{cascade.delta}일)
            </span>
          )}
          {unresolvedBlockers > 0 && (
            <span className="px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-amber-100 text-amber-800 border border-amber-300">
              블로커 {unresolvedBlockers}
            </span>
          )}
          {otherEditors.map(editor => (
            <span
              key={editor.clientId}
              className="px-1.5 py-0.5 rounded-full text-[9px] font-bold shadow-2xs bg-indigo-600 text-white"
            >
              {editor.user.name} 편집 중
            </span>
          ))}
        </div>
      )}
    </div>
  );
};
