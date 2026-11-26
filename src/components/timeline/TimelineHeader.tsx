import React from 'react';
import { useMilestoneStore } from '../../store/useMilestoneStore';
import {
  getTodayStr,
  addDays,
  getUtcDayOfWeek,
  getUtcDayOfMonth,
  getUtcMonth
} from '../../engine/dateUtils';
import { getUniqueCategories, getUniqueOwners } from '../../utils/milestoneFilters';
import { Search, RotateCcw } from 'lucide-react';

export const TimelineHeader: React.FC = () => {
  const {
    milestones,
    dayWidth,
    totalDays,
    timelineStartStr,
    zoomLevel,
    setZoomLevel,
    cascadeInfo,
    clearCascade,
    searchQuery,
    setSearchQuery,
    filterOwner,
    setFilterOwner,
    filterFeature,
    setFilterFeature,
    filterTask,
    setFilterTask,
    resetFilters
  } = useMilestoneStore();

  const owners = getUniqueOwners(milestones);
  const categories = getUniqueCategories(milestones);
  const hasActiveFilter =
    Boolean(searchQuery.trim()) ||
    filterOwner !== 'all' ||
    filterFeature !== 'all' ||
    filterTask !== 'all';

  const cascadedCount = Object.keys(cascadeInfo).length;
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
    <div className="bg-slate-50/90 border-b border-slate-200 sticky top-0 z-20 select-none">
      {/* View Switcher, Search & Toolbar */}
      <div className="px-4 py-2 flex flex-wrap items-center justify-between gap-3 border-b border-slate-200/70">
        <div className="flex flex-wrap items-center gap-3">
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

          {/* Search Bar */}
          <div className="relative">
            <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="검색..."
              className="pl-8 pr-3 py-1 text-xs bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500/30 w-32 sm:w-40"
            />
          </div>

          {/* Owner / Feature / Task Filters */}
          <div className="flex flex-wrap items-center gap-1.5">
            <select
              aria-label="작성자 필터"
              value={filterOwner}
              onChange={(e) => setFilterOwner(e.target.value)}
              className="px-2.5 py-1 text-xs bg-white border border-slate-200 rounded-xl text-slate-700 focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
            >
              <option value="all">작성자: 전체</option>
              {owners.map(owner => (
                <option key={owner} value={owner}>
                  {owner}
                </option>
              ))}
            </select>

            <select
              aria-label="기능별 필터"
              value={filterFeature}
              onChange={(e) => setFilterFeature(e.target.value)}
              className="px-2.5 py-1 text-xs bg-white border border-slate-200 rounded-xl text-slate-700 focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
            >
              <option value="all">기능: 전체</option>
              {categories.map(cat => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>

            <select
              aria-label="태스크별 필터"
              value={filterTask}
              onChange={(e) => setFilterTask(e.target.value)}
              className="px-2.5 py-1 text-xs bg-white border border-slate-200 rounded-xl text-slate-700 focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
            >
              <option value="all">태스크: 전체</option>
              <option value="on_track">정상</option>
              <option value="at_risk">주의</option>
              <option value="delayed">지연</option>
              <option value="incomplete">진행 중</option>
              <option value="completed">완료됨</option>
              <option value="diamond">주요 기점</option>
            </select>

            {hasActiveFilter && (
              <button
                type="button"
                onClick={resetFilters}
                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-slate-600 hover:text-slate-900 bg-white border border-slate-200 rounded-xl"
                title="필터 초기화"
              >
                <RotateCcw className="w-3 h-3" />
                <span>초기화</span>
              </button>
            )}
          </div>

          <div className="hidden xl:flex items-center gap-3 text-[11px] text-slate-500">
            <span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-xs bg-emerald-500" />정상</span>
            <span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-xs bg-amber-500" />주의</span>
            <span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-xs bg-rose-500" />지연</span>
            <span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rotate-45 bg-indigo-600 inline-block" />기점</span>
          </div>
        </div>

        {cascadedCount > 0 && (
          <button
            onClick={clearCascade}
            className="text-xs font-semibold text-rose-600 hover:text-rose-700 bg-rose-50 hover:bg-rose-100 px-2.5 py-1 rounded-lg border border-rose-200 transition-colors"
          >
            연쇄 하이라이트 지우기
          </button>
        )}
      </div>

      {/* Date Header Header: Weeks row & Days row */}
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
