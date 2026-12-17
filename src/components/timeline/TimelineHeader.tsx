import React, { useState } from 'react';
import { Flag, Maximize2, Minimize2 } from 'lucide-react';
import { useMilestoneStore, DAY_WIDTH_MIN, DAY_WIDTH_MAX } from '../../store/useMilestoneStore';
import {
  getTodayStr,
  addDays,
  diffDays,
  getUtcDayOfWeek,
  getUtcDayOfMonth,
  getUtcMonth
} from '../../engine/dateUtils';
import { FilterControls } from '../common/FilterControls';
import { ViewSwitcher } from '../common/ViewSwitcher';
import { DividerManagerModal } from './DividerManagerModal';

/** Fallback width of the sticky milestone list when it cannot be measured (sm breakpoint). */
const LEFT_COLUMN_PX = 310;

export const TimelineHeader: React.FC = () => {
  const {
    dayWidth,
    zoomLevel,
    setZoomLevel,
    stepDayWidth,
    setDayWidth,
    ganttExpanded,
    toggleGanttExpanded,
    milestones,
    currentProject,
    cascadeInfo,
    clearCascade
  } = useMilestoneStore();
  const [isDividerModalOpen, setIsDividerModalOpen] = useState(false);
  const dividerCount = currentProject?.dividers?.length ?? 0;

  const cascadedCount = Object.keys(cascadeInfo).length;
  /** Picks the day width so every milestone fits in the visible area right of the left column. */
  const fitToRange = () => {
    if (milestones.length === 0) return;
    const scroller = document.querySelector<HTMLElement>('[data-gantt-scroll]');
    if (!scroller) return;
    const starts = milestones.map(m => m.startDate).sort();
    const ends = milestones.map(m => m.endDate).sort();
    // One day of breathing room on each side of the milestone range
    const spanDays = Math.max(1, diffDays(starts[0], ends[ends.length - 1]) + 1) + 2;
    const leftColumn = scroller.querySelector<HTMLElement>('[data-gantt-left]')?.offsetWidth ?? LEFT_COLUMN_PX;
    const available = scroller.clientWidth - leftColumn;
    setDayWidth(Math.floor(available / spanDays));
    // The timeline starts with padding before the first milestone, so scroll to the range itself
    requestAnimationFrame(() => {
      const width = useMilestoneStore.getState().dayWidth;
      const firstOffset = diffDays(useMilestoneStore.getState().timelineStartStr, starts[0]) - 1;
      scroller.scrollLeft = Math.max(0, firstOffset * width);
    });
  };


  return (
    <div className="bg-slate-50/90 border-b border-slate-200 shrink-0 z-20 select-none">
      {/* View Switcher, Search & Toolbar */}
      <div className="px-4 py-2 flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-slate-200/70">
        <ViewSwitcher />

        {/* Fine zoom: one notch per click, stepping through DAY_WIDTH_STEPS */}
        <div className="inline-flex items-center rounded-xl bg-slate-200/70 p-0.5 text-xs font-medium">
          <button
            onClick={() => stepDayWidth(-1)}
            disabled={dayWidth <= DAY_WIDTH_MIN}
            title="축소 (Ctrl+휠 다운)"
            aria-label="타임라인 축소"
            className="px-2 py-1 rounded-lg text-slate-600 hover:text-slate-900 disabled:opacity-35 disabled:cursor-not-allowed transition-all"
          >
            −
          </button>
          <button
            onClick={() => stepDayWidth(1)}
            disabled={dayWidth >= DAY_WIDTH_MAX}
            title="확대 (Ctrl+휠 업)"
            aria-label="타임라인 확대"
            className="px-2 py-1 rounded-lg text-slate-600 hover:text-slate-900 disabled:opacity-35 disabled:cursor-not-allowed transition-all"
          >
            +
          </button>
          <button
            onClick={fitToRange}
            disabled={milestones.length === 0}
            title="전체 일정이 화면 폭에 맞도록 확대/축소"
            className="ml-0.5 px-2 py-1 rounded-lg text-slate-600 hover:text-slate-900 disabled:opacity-35 disabled:cursor-not-allowed transition-all"
          >
            맞춤
          </button>
        </div>

        {/* Zoom Level Switcher */}
        <div className="inline-flex rounded-xl bg-slate-200/70 p-0.5 text-xs font-medium">
          <button
            onClick={() => setZoomLevel('day')}
            className={`px-2.5 py-1 rounded-lg transition-all ${
              zoomLevel === 'day' ? 'bg-white text-slate-900 shadow-2xs font-bold' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            일간
          </button>
          <button
            onClick={() => setZoomLevel('week')}
            className={`px-2.5 py-1 rounded-lg transition-all ${
              zoomLevel === 'week' ? 'bg-white text-slate-900 shadow-2xs font-bold' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            주간
          </button>
          <button
            onClick={() => setZoomLevel('month')}
            className={`px-2.5 py-1 rounded-lg transition-all ${
              zoomLevel === 'month' ? 'bg-white text-slate-900 shadow-2xs font-bold' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            월간
          </button>
          <button
            onClick={() => setZoomLevel('quarter')}
            className={`px-2.5 py-1 rounded-lg transition-all ${
              zoomLevel === 'quarter' ? 'bg-white text-slate-900 shadow-2xs font-bold' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            분기
          </button>
        </div>

        <FilterControls />

        <button
          type="button"
          onClick={() => setIsDividerModalOpen(true)}
          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl text-xs font-semibold bg-white border border-slate-200 text-slate-700 hover:text-indigo-700 hover:border-indigo-300 hover:bg-indigo-50/50 transition-colors"
          title="중간 태스크 날짜 구분선 관리"
        >
          <Flag className="w-3.5 h-3.5 text-indigo-600" />
          <span>구분선</span>
          {dividerCount > 0 && (
            <span className="px-1.5 py-0.2 rounded-full text-[10px] font-bold bg-indigo-100 text-indigo-700">
              {dividerCount}
            </span>
          )}
        </button>

        <div className="hidden xl:flex items-center gap-3 text-[11px] text-slate-500">
          <span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-xs bg-emerald-500" />정상</span>
          <span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-xs bg-amber-500" />주의</span>
          <span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-xs bg-rose-500" />지연</span>
          <span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rotate-45 bg-indigo-600 inline-block" />기점</span>
        </div>

        <div className="flex items-center gap-2 ml-auto">
          {cascadedCount > 0 && (
            <button
              onClick={clearCascade}
              className="text-xs font-semibold text-rose-600 hover:text-rose-700 bg-rose-50 hover:bg-rose-100 px-2.5 py-1 rounded-lg border border-rose-200 transition-colors"
            >
              연쇄 하이라이트 지우기
            </button>
          )}
          <button
            type="button"
            onClick={toggleGanttExpanded}
            aria-pressed={ganttExpanded}
            aria-label={ganttExpanded ? '간트 화면 축소' : '간트 화면 전체 확대'}
            title={ganttExpanded ? '요약 카드가 있는 기본 크기로 축소' : '간트 영역만 화면 전체로 확대'}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl text-xs font-semibold border transition-colors whitespace-nowrap ${
              ganttExpanded
                ? 'bg-indigo-600 text-white border-indigo-600 hover:bg-indigo-700 shadow-xs'
                : 'bg-white text-slate-700 border-slate-200 hover:text-indigo-700 hover:border-indigo-300 hover:bg-indigo-50/50'
            }`}
          >
            {ganttExpanded ? (
              <>
                <Minimize2 className="w-3.5 h-3.5" />
                <span>화면 축소</span>
              </>
            ) : (
              <>
                <Maximize2 className="w-3.5 h-3.5 text-indigo-600" />
                <span>전체 확대</span>
              </>
            )}
          </button>
        </div>
      </div>
      <DividerManagerModal
        isOpen={isDividerModalOpen}
        onClose={() => setIsDividerModalOpen(false)}
      />
    </div>
  );
};


/**
 * Week and day rows. Rendered inside the Gantt scroller above the chart column, so it scrolls with
 * the bars and lines up with the 55px header cell of the left milestone list.
 */
export const TimelineDateHeader: React.FC = () => {
  const { dayWidth, totalDays, timelineStartStr } = useMilestoneStore();
  const today = getTodayStr();

  const days = Array.from({ length: totalDays }, (_, i) => {
    const dateStr = addDays(timelineStartStr, i);
    const dow = getUtcDayOfWeek(dateStr);
    const dayNum = getUtcDayOfMonth(dateStr);
    const monthNum = getUtcMonth(dateStr);
    const isWeekend = dow === 0 || dow === 6;
    const isToday = dateStr === today;
    const isMonday = dow === 1;

    return {
      index: i,
      dateStr,
      dow,
      dayNum,
      monthNum,
      isWeekend,
      isToday,
      isMonday
    };
  });

  return (
    <div className="sticky top-0 z-10 bg-slate-50 border-b border-slate-200 select-none" style={{ width: `${totalDays * dayWidth}px` }}>
      <div className="relative">
      {/* Weeks Top Row */}
      <div className="h-[24px] border-b border-slate-200/70 relative">
        {days.map(d => {
          if (d.isMonday || d.index === 0) {
            return (
              <div
                key={'w-' + d.index}
                className="absolute top-0 h-full flex items-center px-2 text-[10px] font-semibold text-slate-600 border-l border-slate-200/80 whitespace-nowrap"
                style={{ left: `${d.index * dayWidth}px` }}
              >
                {d.monthNum}월 {d.dayNum}일 주
              </div>
            );
          }
          return null;
        })}
      </div>

      {/* Days Bottom Row */}
      <div className="h-[30px] flex">
        {days.map(d => (
          <div
            key={'d-' + d.index}
            style={{ width: `${dayWidth}px` }}
            className={`shrink-0 h-full flex flex-col items-center justify-center text-[10px] border-r border-slate-100 ${
              d.isToday
                ? 'bg-indigo-600 text-white font-bold rounded-t-md'
                : d.isWeekend
                ? 'bg-slate-100/70 text-slate-400'
                : 'text-slate-500 font-medium'
            }`}
          >
            {dayWidth >= 20 || d.dayNum === 1 || d.isMonday || d.isToday ? d.dayNum : ''}
          </div>
        ))}
      </div>
    </div>
    </div>
  );
};
