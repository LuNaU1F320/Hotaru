import React from 'react';
import { useMilestoneStore } from '../../store/useMilestoneStore';
import { diffDays } from '../../engine/dateUtils';
import { getFilteredMilestones } from '../../utils/milestoneFilters';
import { ROW_HEIGHT } from './GanttGrid';

export const DependencySvg: React.FC = () => {
  const {
    milestones,
    totalDays,
    dayWidth,
    timelineStartStr,
    hoveredId,
    selectedId,
    cascadeInfo,
    searchQuery,
    filterOwner,
    filterFeature,
    filterTask,
    filterPhase
  } = useMilestoneStore();

  const visibleMilestones = getFilteredMilestones(milestones, {
    searchQuery,
    filterOwner,
    filterFeature,
    filterTask,
    filterPhase
  });

  const totalWidth = totalDays * dayWidth;
  const totalHeight = visibleMilestones.length * ROW_HEIGHT;

  const rowIndexById: Record<string, number> = {};
  const byId: Record<string, typeof visibleMilestones[0]> = {};
  visibleMilestones.forEach((m, idx) => {
    rowIndexById[m.id] = idx;
    byId[m.id] = m;
  });

  const normalPaths: string[] = [];
  const hoverPaths: string[] = [];
  const cascadePaths: string[] = [];

  visibleMilestones.forEach(succ => {
    succ.predecessors.forEach(predId => {
      const pred = byId[predId];
      if (!pred) return;

      const predIdx = rowIndexById[predId];
      const succIdx = rowIndexById[succ.id];

      const predEndOffset = diffDays(timelineStartStr, pred.endDate) + 1;
      const succStartOffset = diffDays(timelineStartStr, succ.startDate);

      const x1 = pred.isDiamond
        ? diffDays(timelineStartStr, pred.startDate) * dayWidth + dayWidth / 2 + 14
        : predEndOffset * dayWidth;
      const y1 = predIdx * ROW_HEIGHT + ROW_HEIGHT / 2;

      const x2 = succ.isDiamond
        ? succStartOffset * dayWidth + dayWidth / 2 - 14
        : succStartOffset * dayWidth - 2;
      const y2 = succIdx * ROW_HEIGHT + ROW_HEIGHT / 2;

      let d = '';
      const gap = x2 - x1;
      const r = 8;
      const dirY = y2 > y1 ? 1 : -1;

      if (gap >= 16) {
        const midX = x1 + Math.min(gap / 2, 20);
        if (Math.abs(y2 - y1) < 2) {
          d = `M ${x1} ${y1} L ${x2} ${y2}`;
        } else {
          d = `M ${x1} ${y1} L ${midX - r} ${y1} Q ${midX} ${y1} ${midX} ${y1 + dirY * r} L ${midX} ${y2 - dirY * r} Q ${midX} ${y2} ${midX + r} ${y2} L ${x2} ${y2}`;
        }
      } else {
        const outX = x1 + 12;
        const inX = x2 - 12;
        const midY = y1 + (y2 - y1) / 2;
        d = `M ${x1} ${y1} L ${outX} ${y1} L ${outX} ${midY} L ${inX} ${midY} L ${inX} ${y2} L ${x2} ${y2}`;
      }

      const isCascade = Boolean(cascadeInfo[succ.id] && cascadeInfo[succ.id].fromId === predId);
      const isHover =
        (hoveredId && (hoveredId === predId || hoveredId === succ.id)) ||
        (selectedId && (selectedId === predId || selectedId === succ.id));

      if (isCascade) {
        cascadePaths.push(d);
      } else if (isHover) {
        hoverPaths.push(d);
      } else {
        normalPaths.push(d);
      }
    });
  });

  return (
    <svg
      width={totalWidth}
      height={totalHeight}
      className="absolute inset-0 pointer-events-none z-10 overflow-visible"
    >
      <defs>
        <marker
          id="arrow-default"
          viewBox="0 0 10 10"
          refX="8"
          refY="5"
          markerWidth="6"
          markerHeight="6"
          orient="auto-start-reverse"
        >
          <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="#94A3B8" />
        </marker>
        <marker
          id="arrow-hover"
          viewBox="0 0 10 10"
          refX="8"
          refY="5"
          markerWidth="6.5"
          markerHeight="6.5"
          orient="auto-start-reverse"
        >
          <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="#4F46E5" />
        </marker>
        <marker
          id="arrow-cascade"
          viewBox="0 0 10 10"
          refX="8"
          refY="5"
          markerWidth="7"
          markerHeight="7"
          orient="auto-start-reverse"
        >
          <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="#E11D48" />
        </marker>
      </defs>

      {normalPaths.map((d, i) => (
        <path
          key={'n-' + i}
          d={d}
          fill="none"
          stroke="#CBD5E1"
          strokeWidth="1.5"
          markerEnd="url(#arrow-default)"
        />
      ))}

      {hoverPaths.map((d, i) => (
        <path
          key={'h-' + i}
          d={d}
          fill="none"
          stroke="#4F46E5"
          strokeWidth="2.2"
          markerEnd="url(#arrow-hover)"
        />
      ))}

      {cascadePaths.map((d, i) => (
        <path
          key={'c-' + i}
          d={d}
          fill="none"
          stroke="#E11D48"
          strokeWidth="2.4"
          className="cascade-edge-anim"
          markerEnd="url(#arrow-cascade)"
        />
      ))}
    </svg>
  );
};
