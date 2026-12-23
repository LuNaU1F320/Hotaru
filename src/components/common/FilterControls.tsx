import React, { useState } from 'react';
import { Search, RotateCcw, X, Trash2 } from 'lucide-react';
import { useMilestoneStore } from '../../store/useMilestoneStore';
import { getUniqueCategories, getUniqueOwners } from '../../utils/milestoneFilters';
import { PHASES } from '../../utils/milestonePhase';

/** Search box and owner / feature / task filters shared by the Gantt and Kanban views. */
export const FilterControls: React.FC = () => {
  const {
    milestones,
    currentProject,
    addCustomCategory,
    deleteCustomCategory,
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

  const [isAddingCategory, setIsAddingCategory] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState('');

  const owners = getUniqueOwners(milestones);
  const categories = getUniqueCategories(milestones, currentProject?.customCategories);
  const canDeleteSelectedCategory =
    filterFeature !== 'all' && (currentProject?.customCategories || []).includes(filterFeature);
  const hasActiveFilter =
    Boolean(searchQuery.trim()) ||
    filterOwner !== 'all' ||
    filterFeature !== 'all' ||
    filterTask !== 'all' ||
    filterPhase !== 'all';

  const commitNewCategory = () => {
    const trimmed = newCategoryName.trim();
    if (!trimmed) return;
    addCustomCategory(trimmed);
    setNewCategoryName('');
    setIsAddingCategory(false);
  };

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
          aria-label="담당자 필터"
          value={filterOwner}
          onChange={(e) => setFilterOwner(e.target.value)}
          className="px-2.5 py-1 text-xs bg-white border border-slate-200 rounded-xl text-slate-700 focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
        >
          <option value="all">담당자: 전체</option>
          {owners.map(owner => (
            <option key={owner} value={owner}>
              {owner}
            </option>
          ))}
        </select>

        {isAddingCategory ? (
          <div className="inline-flex items-center gap-1">
            <input
              type="text"
              value={newCategoryName}
              onChange={(e) => setNewCategoryName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  commitNewCategory();
                } else if (e.key === 'Escape') {
                  e.preventDefault();
                  setIsAddingCategory(false);
                  setNewCategoryName('');
                }
              }}
              placeholder="새 기능 입력..."
              autoFocus
              className="w-28 px-2.5 py-1 text-xs bg-white border border-indigo-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
            />
            <button
              type="button"
              onClick={commitNewCategory}
              disabled={!newCategoryName.trim()}
              className="px-2 py-1 text-[11px] font-bold text-white bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-300 rounded-xl"
            >
              추가
            </button>
            <button
              type="button"
              onClick={() => {
                setIsAddingCategory(false);
                setNewCategoryName('');
              }}
              className="p-1 text-slate-400 hover:text-slate-600 bg-white border border-slate-200 rounded-xl"
              title="취소"
            >
              <X className="w-3 h-3" />
            </button>
          </div>
        ) : (
          <div className="inline-flex items-center gap-1">
            <select
              aria-label="기능별 필터"
              value={filterFeature}
              onChange={(e) => {
                if (e.target.value === '__add__') {
                  setIsAddingCategory(true);
                } else {
                  setFilterFeature(e.target.value);
                }
              }}
              className="px-2.5 py-1 text-xs bg-white border border-slate-200 rounded-xl text-slate-700 focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
            >
              <option value="all">기능: 전체</option>
              {categories.map(cat => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
              <option value="__add__">+ 기능 추가...</option>
            </select>
            {canDeleteSelectedCategory && (
              <button
                type="button"
                onClick={() => deleteCustomCategory(filterFeature)}
                className="p-1 text-rose-500 hover:text-rose-700 hover:bg-rose-50 bg-white border border-slate-200 rounded-xl"
                title={`'${filterFeature}' 기능 삭제`}
              >
                <Trash2 className="w-3 h-3" />
              </button>
            )}
          </div>
        )}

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
