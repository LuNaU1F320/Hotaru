import React from 'react';
import { splitMilestoneTitle } from '../../utils/milestoneTitle';

/**
 * Title shown above a Gantt bar or diamond, left-aligned to the item's start.
 * One placement and one style for every item, whatever its length or the zoom level.
 * The parent must be positioned; the label sits just above the parent's top edge.
 */
export const GanttItemLabel: React.FC<{ title: string }> = ({ title }) => {
  const { tag, label } = splitMilestoneTitle(title);
  return (
    <div className="absolute left-0 bottom-full mb-[3px] flex items-center gap-1 whitespace-nowrap pointer-events-none z-20 px-1 -mx-1 rounded bg-white/80 leading-none">
      {tag && (
        <span className="shrink-0 px-1 py-px rounded text-[9px] font-bold text-slate-500 border border-slate-300 bg-white">
          {tag}
        </span>
      )}
      <span className="text-[11px] font-semibold text-slate-700">{label}</span>
    </div>
  );
};
