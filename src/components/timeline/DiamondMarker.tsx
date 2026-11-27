import React from 'react';
import { Milestone } from '../../types/milestone';
import { useMilestoneStore } from '../../store/useMilestoneStore';
import { diffDays } from '../../engine/dateUtils';
import { GanttItemLabel } from './GanttItemLabel';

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
      title={`${milestone.id} ${milestone.title}`}
      className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-5 h-5 flex items-center justify-center cursor-grab active:cursor-grabbing group z-15 select-none"
    >
      {/* Same placement as bars: title above, left-aligned to the marker */}
      <GanttItemLabel title={milestone.title} />

      {/* Diamond Shape */}
      <div
        className={`w-[18px] h-[18px] shrink-0 rotate-45 rounded-[3px] border-2 shadow-md transition-transform group-hover:scale-110 ${diamondColor} ${
          cascade ? 'cascade-highlight' : ''
        } ${isSelected ? 'ring-4 ring-indigo-300' : ''}`}
      />

      {/* Status badges to the right, matching bars */}
      {(cascade || otherEditors.length > 0) && (
        <div className="absolute left-full ml-3 top-1/2 -translate-y-1/2 flex items-center gap-1.5 whitespace-nowrap pointer-events-none z-20">
          {cascade && (
            <span className="px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-rose-600 text-white shadow-2xs">
              연쇄 영향 (+{cascade.delta}일)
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
