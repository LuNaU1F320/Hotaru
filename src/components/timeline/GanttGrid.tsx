import React from 'react';
import { useMilestoneStore } from '../../store/useMilestoneStore';
import {
  getTodayStr,
  diffDays,
  addDays,
  shortDate,
  getUtcDayOfWeek
} from '../../engine/dateUtils';
import { sortDividers } from '../../utils/timelineDivider';

export const ROW_HEIGHT = 64;

interface GanttGridProps {
  rowCount?: number;
}

export const GanttGrid: React.FC<GanttGridProps> = ({ rowCount }) => {
  const { totalDays, dayWidth, milestones, timelineStartStr, currentProject } = useMilestoneStore();
  const visibleRowCount = rowCount ?? milestones.length;
  const totalHeight = visibleRowCount * ROW_HEIGHT;

  const today = getTodayStr();
  const todayOffset = diffDays(timelineStartStr, today);

  const targetLaunch = currentProject?.targetLaunchDate;
  const launchOffset = targetLaunch ? diffDays(timelineStartStr, targetLaunch) : -1;

  const dividers = sortDividers(currentProject?.dividers || []);
  const stackCountByDate = new Map<string, number>();
  if (todayOffset >= 0 && todayOffset < totalDays) {
    stackCountByDate.set(today, (stackCountByDate.get(today) ?? 0) + 1);
  }
  if (targetLaunch && launchOffset >= 0 && launchOffset < totalDays) {
    stackCountByDate.set(targetLaunch, (stackCountByDate.get(targetLaunch) ?? 0) + 1);
  }

  return (
    <div className="absolute inset-0 pointer-events-none" style={{ height: `${totalHeight}px` }}>
      {/* Day and Weekend column shading */}
      {Array.from({ length: totalDays }).map((_, i) => {
        const dateStr = addDays(timelineStartStr, i);
        const dow = getUtcDayOfWeek(dateStr);
        const isWeekend = dow === 0 || dow === 6;
        const isMonday = dow === 1;

        if (isWeekend || isMonday) {
          return (
            <div
              key={i}
              style={{
                left: `${i * dayWidth}px`,
                width: `${dayWidth}px`
              }}
              className={`absolute top-0 bottom-0 ${isWeekend ? 'bg-slate-50/90' : ''} ${
                isMonday ? 'border-l border-slate-200/70' : ''
              }`}
            />
          );
        }
        return null;
      })}

      {/* Horizontal row dividers */}
      {Array.from({ length: visibleRowCount }).map((_, idx) => (
        <div
          key={idx}
          style={{ top: `${(idx + 1) * ROW_HEIGHT}px` }}
          className="absolute left-0 right-0 border-b border-slate-100"
        />
      ))}

      {/* Real Today vertical line */}
      {todayOffset >= 0 && todayOffset < totalDays && (
        <div
          style={{ left: `${todayOffset * dayWidth + dayWidth / 2}px` }}
          className="absolute top-0 bottom-0 w-[2px] bg-indigo-500/80 z-10"
        >
          {/* Bottom, so it never covers the first row's title (titles sit above bars) */}
          <span className="absolute bottom-1.5 -translate-x-1/2 px-1.5 py-0.5 rounded bg-indigo-600 text-white text-[9px] font-bold shadow-2xs whitespace-nowrap">
            오늘 ({today.slice(5)})
          </span>
        </div>
      )}

      {/* Target Launch Date vertical line */}
      {launchOffset >= 0 && launchOffset < totalDays && (
        <div
          style={{ left: `${launchOffset * dayWidth + dayWidth / 2}px` }}
          className="absolute top-0 bottom-0 border-l-2 border-dashed border-rose-400/80 z-10"
        >
          <span
            style={{ bottom: `${targetLaunch === today ? 28 : 6}px` }}
            className="absolute -translate-x-1/2 px-1.5 py-0.5 rounded bg-rose-50 text-rose-700 border border-rose-200 text-[9px] font-bold whitespace-nowrap shadow-2xs"
          >
            목표일
          </span>
        </div>
      )}

      {/* Custom / Preset Intermediate Task Divider vertical lines */}
      {dividers.map(divider => {
        const offset = diffDays(timelineStartStr, divider.date);
        if (offset < 0 || offset >= totalDays) return null;
        const stackIdx = stackCountByDate.get(divider.date) ?? 0;
        stackCountByDate.set(divider.date, stackIdx + 1);
        const bottomPx = 6 + stackIdx * 22;

        return (
          <div
            key={divider.id}
            data-timeline-divider={divider.id}
            style={{
              left: `${offset * dayWidth + dayWidth / 2}px`,
              borderLeftColor: `${divider.color}cc`
            }}
            className="absolute top-0 bottom-0 border-l-2 border-dashed z-10"
          >
            <span
              style={{
                bottom: `${bottomPx}px`,
                color: divider.color,
                borderColor: `${divider.color}55`,
                backgroundColor: '#ffffff'
              }}
              className="absolute -translate-x-1/2 px-1.5 py-0.5 rounded border text-[9px] font-bold whitespace-nowrap shadow-2xs"
            >
              <span
                className="inline-block w-1.5 h-1.5 rounded-full mr-1 align-middle"
                style={{ backgroundColor: divider.color }}
              />
              {divider.label} ({shortDate(divider.date)})
            </span>
          </div>
        );
      })}
    </div>
  );
};
