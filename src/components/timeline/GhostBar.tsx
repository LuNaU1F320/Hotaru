import React from 'react';
import { Milestone } from '../../types/milestone';
import { useMilestoneStore } from '../../store/useMilestoneStore';
import { diffDays } from '../../engine/dateUtils';

interface GhostBarProps {
  currentMilestone: Milestone;
}

export const GhostBar: React.FC<GhostBarProps> = ({ currentMilestone }) => {
  const { simulationMode, baselineMilestones, dayWidth, timelineStartStr } = useMilestoneStore();

  if (!simulationMode || !baselineMilestones) return null;

  const base = baselineMilestones.find(b => b.id === currentMilestone.id);
  if (!base) return null;

  const isMoved = base.startDate !== currentMilestone.startDate || base.endDate !== currentMilestone.endDate;
  if (!isMoved) return null;

  const bStart = diffDays(timelineStartStr, base.startDate);
  const bDur = Math.max(1, diffDays(base.startDate, base.endDate) + 1);
  const leftPx = bStart * dayWidth;
  const widthPx = base.isDiamond ? dayWidth : bDur * dayWidth;

  return (
    <div
      style={{
        left: `${leftPx}px`,
        width: `${widthPx}px`
      }}
      className="absolute top-1/2 -translate-y-1/2 h-8 rounded-xl border-2 border-dashed border-slate-400/70 bg-slate-200/35 pointer-events-none flex items-center justify-center z-5"
    >
      <span className="text-[9px] font-semibold text-slate-500 truncate px-1">기존</span>
    </div>
  );
};
