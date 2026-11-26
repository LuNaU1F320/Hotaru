import React from 'react';
import { Milestone } from '../../types/milestone';
import { useMilestoneStore } from '../../store/useMilestoneStore';
import { diffDays } from '../../engine/dateUtils';

interface DiamondMarkerProps {
  milestone: Milestone;
  onStartDrag: (e: React.MouseEvent | React.TouchEvent, mode: 'move') => void;
}

export const DiamondMarker: React.FC<DiamondMarkerProps> = ({ milestone, onStartDrag }) => {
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
  const leftPx = startOffset * dayWidth + dayWidth / 2;

  const isSelected = selectedId === milestone.id;
  const cascade = cascadeInfo[milestone.id];

  const otherEditors = activeEditors.filter(
    e => e.milestoneId === milestone.id && e.user.name !== userProfile?.nickname
  );

  const diamondColor =
    cascade || milestone.status === 'delayed'
      ? 'bg-rose-500 border-rose-700'
      : milestone.status === 'at_risk'
      ? 'bg-amber-500 border-amber-700'
      : 'bg-indigo-600 border-indigo-800';

  return (
    <div
      data-gantt-item="true"
      style={{ left: `${leftPx}px` }}
      onClick={() => openDrawer(milestone.id)}
      onMouseDown={(e) => onStartDrag(e, 'move')}
      onTouchStart={(e) => onStartDrag(e, 'move')}
      onMouseEnter={() => setHoveredMilestone(milestone.id)}
      onMouseLeave={() => setHoveredMilestone(null)}
      className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 flex items-center cursor-grab active:cursor-grabbing group z-15 select-none"
    >
      {/* Editor presence badge */}
      {otherEditors.map(editor => (
        <span
          key={editor.clientId}
          className="absolute -top-4 left-0 px-1.5 py-0.5 rounded-full text-[9px] font-bold shadow-2xs bg-indigo-600 text-white animate-bounce whitespace-nowrap z-30"
        >
          {editor.user.name} 편집 중
        </span>
      ))}

      {/* Diamond Shape */}
      <div
        className={`w-6 h-6 rotate-45 rounded-[4px] border-2 shadow-md transition-transform group-hover:scale-110 ${diamondColor} ${
          cascade ? 'cascade-highlight' : ''
        } ${isSelected ? 'ring-4 ring-indigo-300' : ''}`}
      />

      {/* Label and Badge */}
      <div className="ml-3 flex items-center gap-1.5 whitespace-nowrap pointer-events-none">
        <span className="text-xs font-bold text-slate-800 bg-white/90 px-1.5 py-0.5 rounded-md border border-slate-200/80 shadow-2xs">
          {milestone.title}
        </span>
        {cascade && (
          <span className="px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-rose-100 text-rose-700 border border-rose-300 shadow-2xs">
            연쇄 영향 (+{cascade.delta}일)
          </span>
        )}
      </div>
    </div>
  );
};
