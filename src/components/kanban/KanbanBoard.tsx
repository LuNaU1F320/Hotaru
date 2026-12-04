import React, { useMemo } from 'react';
import { createPortal } from 'react-dom';
import { useMilestoneStore } from '../../store/useMilestoneStore';
import { MilestoneStage } from '../../types/milestone';
import { getTodayStr } from '../../engine/dateUtils';
import { getFilteredMilestones } from '../../utils/milestoneFilters';
import { STAGES, getMilestoneStage, groupByStage } from '../../utils/milestoneStage';
import { FilterControls } from '../common/FilterControls';
import { ViewSwitcher } from '../common/ViewSwitcher';
import { EmptyMilestonesView } from '../timeline/EmptyMilestonesView';
import { KanbanCard } from './KanbanCard';
import { DropIndicator, KanbanColumn } from './KanbanColumn';
import { useBoardDrag } from './useBoardDrag';

interface KanbanBoardProps {
  onOpenAddModal: (stage?: MilestoneStage) => void;
}

export const KanbanBoard: React.FC<KanbanBoardProps> = ({ onOpenAddModal }) => {
  const {
    milestones,
    currentProject,
    selectedId,
    cascadeInfo,
    clearCascade,
    openDrawer,
    moveMilestoneOnBoard,
    searchQuery,
    filterOwner,
    filterFeature,
    filterTask,
    filterPhase
  } = useMilestoneStore();

  const today = getTodayStr();
  const members = currentProject?.members || [];

  const { ghost, dropTarget, startPress, shouldSuppressClick } = useBoardDrag((id, target) => {
    moveMilestoneOnBoard(id, target.stage, target.beforeId);
  });

  const columns = useMemo(
    () => groupByStage(getFilteredMilestones(milestones, { searchQuery, filterOwner, filterFeature, filterTask, filterPhase }), today),
    [milestones, searchQuery, filterOwner, filterFeature, filterTask, filterPhase, today]
  );

  // Stage of every milestone (not only visible ones), used for the "선행 대기" badge.
  const stageById = useMemo(() => {
    const map = new Map<string, MilestoneStage>();
    milestones.forEach(m => map.set(m.id, getMilestoneStage(m, today)));
    return map;
  }, [milestones, today]);

  const waitingCount = (predecessors: string[]) =>
    predecessors.filter(pid => stageById.has(pid) && stageById.get(pid) !== 'done').length;

  const cascadedCount = Object.keys(cascadeInfo).length;
  const ghostMilestone = ghost ? milestones.find(m => m.id === ghost.id) : undefined;

  return (
    <section className="bg-white rounded-2xl border border-slate-200 shadow-xs flex flex-col overflow-hidden flex-1 min-h-[540px]">
      <div className="bg-slate-50/90 border-b border-slate-200 px-4 py-2 flex flex-wrap items-center justify-between gap-3 select-none">
        <div className="flex flex-wrap items-center gap-3">
          <ViewSwitcher />
          <FilterControls />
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

      {milestones.length === 0 ? (
        <EmptyMilestonesView onOpenAddModal={() => onOpenAddModal()} />
      ) : (
        <div className="flex-1 overflow-x-auto p-4">
          <div className="grid grid-cols-4 gap-3 min-w-[1100px] items-start">
            {STAGES.map(stage => {
              const cards = columns[stage.id];
              const isTarget = dropTarget?.stage === stage.id;
              return (
                <KanbanColumn
                  key={stage.id}
                  stage={stage}
                  count={cards.length}
                  isDropTarget={isTarget}
                  onAdd={() => onOpenAddModal(stage.id)}
                >
                  {cards.map(m => (
                    <React.Fragment key={m.id}>
                      {isTarget && dropTarget?.beforeId === m.id && <DropIndicator />}
                      <KanbanCard
                        milestone={m}
                        stage={stage.id}
                        member={members.find(tm => tm.name === m.owner)}
                        today={today}
                        waitingPredecessors={waitingCount(m.predecessors)}
                        isSelected={selectedId === m.id}
                        isCascaded={Boolean(cascadeInfo[m.id])}
                        isDragSource={ghost?.id === m.id}
                        onPointerDown={e => startPress(e, m.id)}
                        onClick={() => {
                          if (!shouldSuppressClick()) openDrawer(m.id);
                        }}
                      />
                    </React.Fragment>
                  ))}
                  {isTarget && dropTarget?.beforeId === null && <DropIndicator />}
                  {cards.length === 0 && !isTarget && (
                    <p className="py-6 text-center text-[11px] text-slate-400">여기로 카드를 끌어 놓으세요</p>
                  )}
                </KanbanColumn>
              );
            })}
          </div>
        </div>
      )}

      {ghost &&
        ghostMilestone &&
        createPortal(
          <div className="fixed z-50 pointer-events-none" style={{ left: ghost.x, top: ghost.y, width: ghost.width }}>
            <KanbanCard
              milestone={ghostMilestone}
              stage={stageById.get(ghostMilestone.id) ?? 'todo'}
              member={members.find(tm => tm.name === ghostMilestone.owner)}
              today={today}
              waitingPredecessors={waitingCount(ghostMilestone.predecessors)}
              isSelected={false}
              isCascaded={false}
              isDragSource={false}
              isGhost
            />
          </div>,
          document.body
        )}
    </section>
  );
};
