import React from 'react';
import { Search, RotateCcw } from 'lucide-react';
import { useMilestoneStore } from '../../store/useMilestoneStore';
import { getUniqueCategories, getUniqueOwners } from '../../utils/milestoneFilters';
import { PHASES } from '../../utils/milestonePhase';

/** Search box and owner / feature / task filters shared by the Gantt and Kanban views. */
export const FilterControls: React.FC = () => {
  const {
    milestones,
    searchQuery,
    setSearchQuery,
    filterOwner,
    setFilterOwner,
    filterFeature,
    setFilterFeature,
    filterTask,
    setFilterTask,
    filterPhase,
    setFilterPhase,
    resetFilters
  } = useMilestoneStore();

  const owners = getUniqueOwners(milestones);
  const categories = getUniqueCategories(milestones);
  const hasActiveFilter =
    Boolean(searchQuery.trim()) ||
    filterOwner !== 'all' ||
    filterFeature !== 'all' ||
    filterTask !== 'all' ||
    filterPhase !== 'all';

  return (
    <>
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

        <select
          aria-label="태스크 단계 필터"
          value={filterPhase}
          onChange={(e) => setFilterPhase(e.target.value)}
          className="px-2.5 py-1 text-xs bg-white border border-slate-200 rounded-xl text-slate-700 focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
        >
          <option value="all">단계: 전체</option>
          {PHASES.map(p => (
            <option key={p.id} value={p.id}>
              {p.label}
            </option>
          ))}
          <option value="unassigned">미지정</option>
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
    </>
  );
};
