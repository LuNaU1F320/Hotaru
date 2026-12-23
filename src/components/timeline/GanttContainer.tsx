import React, { useEffect, useRef, useState } from 'react';
import { useMilestoneStore } from '../../store/useMilestoneStore';
import { TimelineHeader, TimelineDateHeader } from './TimelineHeader';
import { LeftMilestoneRows } from './LeftMilestoneRows';
import { GanttGrid, ROW_HEIGHT } from './GanttGrid';
import { MilestoneBar } from './MilestoneBar';
import { DiamondMarker } from './DiamondMarker';
import { DependencySvg } from './DependencySvg';
import { GhostBar } from './GhostBar';
import { EmptyMilestonesView } from './EmptyMilestonesView';
import { useGanttWheelZoom } from './useGanttWheelZoom';
import { useGanttScrollToToday } from './useGanttScrollToToday';
import { addDays, diffDays, shortDate } from '../../engine/dateUtils';
import { propagateCascade } from '../../engine/cascadeEngine';
import { getFilteredMilestones } from '../../utils/milestoneFilters';
import { planGanttMove, resolveBeforeIdForVisibleIndex } from '../../utils/ganttOrder';
import { Milestone } from '../../types/milestone';

interface DragState {
  id: string;
  mode: 'move' | 'resize' | 'reorder';
  startX: number;
  startY: number;
  startScrollTop: number;
  origIndex: number;
  origVisibleIds: string[];
  lastDeltaDays: number;
  lastTargetIndex: number;
  hasPreviewed: boolean;
  moved: boolean;
  snapshotDates: Record<string, { startDate: string; endDate: string }>;
  origMilestones: Milestone[];
}

interface PanState {
  startX: number;
  startY: number;
  scrollLeft: number;
  scrollTop: number;
  moved: boolean;
}

interface GanttContainerProps {
  onOpenAddModal: () => void;
}

export const GanttContainer: React.FC<GanttContainerProps> = ({ onOpenAddModal }) => {
  const {
    currentProject,
    milestones,
    timelineStartStr,
    totalDays,
    dayWidth,
    ganttExpanded,
    applyDragPreview,
    commitDrag,
    searchQuery,
    filterOwner,
    filterFeature,
    filterTask,
    filterPhase,
    resetFilters,
    undo,
    undoStack
  } = useMilestoneStore();

  const [draggingId, setDraggingId] = useState<string | null>(null);

  const [tooltip, setTooltip] = useState<{ visible: boolean; x: number; y: number; text: string }>({
    visible: false,
    x: 0,
    y: 0,
    text: ''
  });
  const [isPanning, setIsPanning] = useState(false);
  /** Message for the undo bar shown after a drag is saved. */
  const [undoNotice, setUndoNotice] = useState<string | null>(null);
  const undoNoticeTimerRef = useRef<number | null>(null);

  // The bar undoes exactly the drag it describes; any other undo/redo or edit makes it stale.
  const undoEntryAtNoticeRef = useRef<Milestone[] | undefined>(undefined);
  const topUndoEntry = undoStack[undoStack.length - 1];
  useEffect(() => {
    if (undoNotice && topUndoEntry !== undoEntryAtNoticeRef.current) setUndoNotice(null);
  }, [topUndoEntry, undoNotice]);

  const showUndoNotice = (text: string) => {
    const stack = useMilestoneStore.getState().undoStack;
    undoEntryAtNoticeRef.current = stack[stack.length - 1];
    if (undoNoticeTimerRef.current) window.clearTimeout(undoNoticeTimerRef.current);
    setUndoNotice(text);
    undoNoticeTimerRef.current = window.setTimeout(() => setUndoNotice(null), 6000);
  };

  const closeUndoNotice = () => {
    if (undoNoticeTimerRef.current) window.clearTimeout(undoNoticeTimerRef.current);
    setUndoNotice(null);
  };

  const undoLastDrag = () => {
    closeUndoNotice();
    undo();
  };

  // A drag ends with a click on the bar it started on; that click must not open the drawer.
  const suppressClickRef = useRef(false);
  const handleClickCapture = (e: React.MouseEvent) => {
    if (!suppressClickRef.current) return;
    suppressClickRef.current = false;
    e.stopPropagation();
  };

  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const dragStateRef = useRef<DragState | null>(null);
  const panStateRef = useRef<PanState | null>(null);

  const visibleMilestones = getFilteredMilestones(milestones, {
    searchQuery,
    filterOwner,
    filterFeature,
    filterTask,
    filterPhase
  });

  useGanttWheelZoom({
    scrollContainerRef,
    dayWidth,
    enabled: visibleMilestones.length > 0,
    isDraggingRef: dragStateRef
  });

  useGanttScrollToToday({
    scrollContainerRef,
    projectKey: currentProject?.id ?? '__default__',
    timelineStartStr,
    dayWidth,
    enabled: visibleMilestones.length > 0
  });

  const cleanupDragListeners = () => {
    document.body.classList.remove('dragging-active');
    setDraggingId(null);
    setTooltip(prev => ({ ...prev, visible: false }));
    window.removeEventListener('mousemove', onDragMove);
    window.removeEventListener('mouseup', onDragEnd);
    window.removeEventListener('touchmove', onDragMove);
    window.removeEventListener('touchend', onDragEnd);
    window.removeEventListener('keydown', onDragKeyDown);
  };

  const onDragKeyDown = (e: KeyboardEvent) => {
    if (e.key !== 'Escape') return;
    const ds = dragStateRef.current;
    if (!ds) return;
    if (ds.hasPreviewed) {
      applyDragPreview(ds.origMilestones, {});
    }
    if (ds.moved) {
      suppressClickRef.current = true;
      window.setTimeout(() => {
        suppressClickRef.current = false;
      }, 400);
    }
    cleanupDragListeners();
    dragStateRef.current = null;
  };

  const startDrag = (
    e: React.MouseEvent | React.TouchEvent,
    milestone: Milestone,
    mode: 'move' | 'resize' | 'reorder'
  ) => {
    if ('button' in e && e.button !== 0) return;
    e.stopPropagation();

    const origVisibleIds = visibleMilestones.map(vm => vm.id);
    const origIndex = origVisibleIds.indexOf(milestone.id);
    if (origIndex === -1) return;

    const clientX = 'touches' in e ? e.touches[0].clientX : e.clientX;
    const clientY = 'touches' in e ? e.touches[0].clientY : e.clientY;

    const snapshotDates: Record<string, { startDate: string; endDate: string }> = {};
    milestones.forEach(m => {
      snapshotDates[m.id] = { startDate: m.startDate, endDate: m.endDate };
    });

    dragStateRef.current = {
      id: milestone.id,
      mode,
      startX: clientX,
      startY: clientY,
      startScrollTop: scrollContainerRef.current?.scrollTop ?? 0,
      origIndex,
      origVisibleIds,
      lastDeltaDays: 0,
      lastTargetIndex: origIndex,
      hasPreviewed: false,
      moved: false,
      snapshotDates,
      origMilestones: JSON.parse(JSON.stringify(milestones))
    };

    document.body.classList.add('dragging-active');
    window.addEventListener('mousemove', onDragMove);
    window.addEventListener('mouseup', onDragEnd);
    window.addEventListener('touchmove', onDragMove, { passive: false });
    window.addEventListener('touchend', onDragEnd);
    window.addEventListener('keydown', onDragKeyDown);
  };

  const onDragMove = (e: MouseEvent | TouchEvent) => {
    const ds = dragStateRef.current;
    if (!ds) return;

    const clientX = 'touches' in e ? e.touches[0].clientX : e.clientX;
    const clientY = 'touches' in e ? e.touches[0].clientY : e.clientY;
    const dx = clientX - ds.startX;
    const dy = clientY - ds.startY;
    const scrollDeltaY = scrollContainerRef.current ? scrollContainerRef.current.scrollTop - ds.startScrollTop : 0;
    const effectiveDy = dy + scrollDeltaY;

    const thresholdMet =
      ds.mode === 'resize'
        ? Math.abs(dx) > 4
        : ds.mode === 'reorder'
        ? Math.abs(effectiveDy) > 4
        : Math.abs(dx) > 4 || Math.abs(effectiveDy) > 4;

    if (thresholdMet) {
      if (!ds.moved) {
        ds.moved = true;
        setDraggingId(ds.id);
      }
      if (e.cancelable) e.preventDefault();
    }
    if (!ds.moved) return;

    const currentDayWidth = useMilestoneStore.getState().dayWidth;
    const targetIndex =
      ds.mode === 'resize'
        ? ds.origIndex
        : Math.max(
            0,
            Math.min(ds.origVisibleIds.length - 1, ds.origIndex + Math.round(effectiveDy / ROW_HEIGHT))
          );

    const rowChanged = targetIndex !== ds.origIndex;
    const deltaDays =
      ds.mode === 'reorder'
        ? 0
        : ds.mode === 'move' && rowChanged && Math.abs(dx) < 12
        ? 0
        : Math.round(dx / currentDayWidth);

    if (ds.hasPreviewed && deltaDays === ds.lastDeltaDays && targetIndex === ds.lastTargetIndex) {
      setTooltip(prev =>
        prev.visible
          ? { ...prev, x: clientX + 14, y: clientY - 34 }
          : prev
      );
      return;
    }

    let currentMilestones: Milestone[] = JSON.parse(JSON.stringify(ds.origMilestones));
    const target = currentMilestones.find(m => m.id === ds.id);
    if (!target) return;

    if (ds.mode === 'move' && deltaDays !== 0) {
      target.startDate = addDays(ds.snapshotDates[target.id].startDate, deltaDays);
      target.endDate = addDays(ds.snapshotDates[target.id].endDate, deltaDays);
    } else if (ds.mode === 'resize' && deltaDays !== 0) {
      const origStart = ds.snapshotDates[target.id].startDate;
      const newEnd = addDays(ds.snapshotDates[target.id].endDate, deltaDays);
      target.endDate = diffDays(origStart, newEnd) >= 0 ? newEnd : origStart;
    }

    const cascadeResult =
      deltaDays !== 0 ? propagateCascade(currentMilestones, [target.id], ds.snapshotDates) : {};

    if (rowChanged) {
      const beforeId = resolveBeforeIdForVisibleIndex(
        currentMilestones,
        ds.origVisibleIds,
        ds.id,
        targetIndex
      );
      const reordered = planGanttMove(currentMilestones, ds.id, beforeId);
      if (reordered) {
        currentMilestones = reordered;
      }
    }

    applyDragPreview(currentMilestones, cascadeResult);

    const sign = deltaDays > 0 ? `+${deltaDays}일` : `${deltaDays}일`;
    let tooltipText = '';
    if (deltaDays !== 0 && rowChanged) {
      tooltipText = `${target.title}: ${shortDate(target.startDate)} ~ ${shortDate(target.endDate)} (${sign}) · ${ds.origIndex + 1}→${targetIndex + 1}번 칸`;
    } else if (rowChanged) {
      tooltipText = `${target.title}: 순서 이동 (${ds.origIndex + 1} → ${targetIndex + 1}번 칸)`;
    } else {
      tooltipText = `${target.title}: ${shortDate(target.startDate)} ~ ${shortDate(target.endDate)} (${sign})`;
    }

    setTooltip({
      visible: true,
      x: clientX + 14,
      y: clientY - 34,
      text: tooltipText
    });

    ds.lastDeltaDays = deltaDays;
    ds.lastTargetIndex = targetIndex;
    ds.hasPreviewed = true;
  };

  const onDragEnd = () => {
    const ds = dragStateRef.current;
    if (!ds) return;

    cleanupDragListeners();

    if (ds.moved) {
      suppressClickRef.current = true;
      // If no click follows (released off the bar), don't swallow the next real click.
      // Touch fires its synthetic click later than mouse, hence the margin.
      window.setTimeout(() => {
        suppressClickRef.current = false;
      }, 400);
    }

    const rowChanged = ds.lastTargetIndex !== ds.origIndex;
    if (ds.moved && (ds.lastDeltaDays !== 0 || rowChanged)) {
      commitDrag(ds.id, ds.lastDeltaDays, ds.origMilestones);
      if (!useMilestoneStore.getState().simulationMode) {
        const title = ds.origMilestones.find(m => m.id === ds.id)?.title || ds.id;
        const sign = ds.lastDeltaDays > 0 ? `+${ds.lastDeltaDays}` : `${ds.lastDeltaDays}`;
        if (ds.lastDeltaDays !== 0 && rowChanged) {
          showUndoNotice(`${title} 일정 ${sign}일 · 순서 변경`);
        } else if (rowChanged) {
          showUndoNotice(`${title} 순서 변경`);
        } else {
          showUndoNotice(`${title} ${ds.mode === 'resize' ? '기간' : '일정'} ${sign}일 변경`);
        }
      }
    }

    dragStateRef.current = null;
  };

  const onPanMove = (e: MouseEvent | TouchEvent) => {
    const pan = panStateRef.current;
    const container = scrollContainerRef.current;
    if (!pan || !container) return;

    const clientX = 'touches' in e ? e.touches[0].clientX : e.clientX;
    const clientY = 'touches' in e ? e.touches[0].clientY : e.clientY;
    const dx = clientX - pan.startX;
    const dy = clientY - pan.startY;

    if (!pan.moved && Math.abs(dx) < 3 && Math.abs(dy) < 3) return;
    pan.moved = true;
    if (e.cancelable) e.preventDefault();

    container.scrollLeft = pan.scrollLeft - dx;
    container.scrollTop = pan.scrollTop - dy;
  };

  const onPanEnd = () => {
    if (!panStateRef.current) return;
    panStateRef.current = null;
    setIsPanning(false);
    document.body.classList.remove('dragging-active');
    window.removeEventListener('mousemove', onPanMove);
    window.removeEventListener('mouseup', onPanEnd);
    window.removeEventListener('touchmove', onPanMove);
    window.removeEventListener('touchend', onPanEnd);
  };

  const startPan = (e: React.MouseEvent | React.TouchEvent) => {
    if (dragStateRef.current) return;

    const isMouse = 'button' in e;
    if (isMouse && e.button !== 0 && e.button !== 1) return;

    const target = e.target as HTMLElement | null;
    if (
      target?.closest(
        '[data-gantt-item="true"], [data-gantt-sidebar="true"], button, input, select, textarea, a'
      )
    ) {
      if (!isMouse || e.button !== 1) return;
    }

    const container = scrollContainerRef.current;
    if (!container) return;

    const clientX = 'touches' in e ? e.touches[0].clientX : e.clientX;
    const clientY = 'touches' in e ? e.touches[0].clientY : e.clientY;

    // Native horizontal/vertical scrollbar drags fire mousedown on the container; let the browser handle them.
    if (isMouse) {
      const rect = container.getBoundingClientRect();
      const inScrollbarX = clientX >= rect.left + container.clientLeft + container.clientWidth;
      const inScrollbarY = clientY >= rect.top + container.clientTop + container.clientHeight;
      if (inScrollbarX || inScrollbarY) return;

      if (e.button === 1) {
        e.preventDefault();
      }
    }

    panStateRef.current = {
      startX: clientX,
      startY: clientY,
      scrollLeft: container.scrollLeft,
      scrollTop: container.scrollTop,
      moved: false
    };

    setIsPanning(true);
    document.body.classList.add('dragging-active');
    window.addEventListener('mousemove', onPanMove);
    window.addEventListener('mouseup', onPanEnd);
    window.addEventListener('touchmove', onPanMove, { passive: false });
    window.addEventListener('touchend', onPanEnd);
  };

  useEffect(() => {
    return () => {
      if (undoNoticeTimerRef.current) window.clearTimeout(undoNoticeTimerRef.current);
      document.body.classList.remove('dragging-active');
      window.removeEventListener('mousemove', onDragMove);
      window.removeEventListener('mouseup', onDragEnd);
      window.removeEventListener('touchmove', onDragMove);
      window.removeEventListener('touchend', onDragEnd);
      window.removeEventListener('keydown', onDragKeyDown);
      window.removeEventListener('mousemove', onPanMove);
      window.removeEventListener('mouseup', onPanEnd);
      window.removeEventListener('touchmove', onPanMove);
      window.removeEventListener('touchend', onPanEnd);
    };
  }, []);

  const sectionClassName = `relative bg-white flex flex-col overflow-hidden flex-1 min-h-0 ${
    ganttExpanded ? 'rounded-none border-0 shadow-none' : 'rounded-2xl border border-slate-200 shadow-xs'
  }`;

  if (milestones.length === 0) {
    return (
      <section className={sectionClassName}>
        <TimelineHeader />
        <EmptyMilestonesView onOpenAddModal={onOpenAddModal} />
      </section>
    );
  }

  if (visibleMilestones.length === 0) {
    return (
      <section className={sectionClassName}>
        <TimelineHeader />
        <div className="flex-1 flex flex-col items-center justify-center p-10 gap-3 text-center">
          <p className="text-sm font-semibold text-slate-700">조건에 맞는 마일스톤이 없습니다.</p>
          <button
            type="button"
            onClick={resetFilters}
            className="px-3.5 py-1.5 rounded-xl text-xs font-semibold bg-slate-900 text-white hover:bg-black"
          >
            필터 초기화
          </button>
        </div>
      </section>
    );
  }

  const totalWidth = totalDays * dayWidth;
  const totalHeight = visibleMilestones.length * ROW_HEIGHT;

  return (
    <section className={sectionClassName}>
      <TimelineHeader />

      <div
        ref={scrollContainerRef}
        data-gantt-scroll="true"
        onClickCapture={handleClickCapture}
        onMouseDown={startPan}
        onTouchStart={startPan}
        className={`relative overflow-auto flex-1 min-h-0 bg-white select-none ${
          isPanning ? 'cursor-grabbing' : 'cursor-grab'
        }`}
      >
        <div className="flex min-w-max min-h-full">
          {/* Left Sticky Column */}
          <LeftMilestoneRows
            draggingId={draggingId}
            onStartRowDrag={(e, m) => startDrag(e, m, 'reorder')}
          />

          {/* Right Gantt Chart Column */}
          <div className="relative shrink-0 bg-white" style={{ width: `${totalWidth}px` }}>
            <TimelineDateHeader />
            <div className="relative z-0" style={{ height: `${totalHeight}px` }}>
              <GanttGrid rowCount={visibleMilestones.length} />
              <DependencySvg />

              {/* Milestone Bars and Diamonds Layer */}
              <div className="relative z-15">
                {visibleMilestones.map(m => (
                  <div
                    key={m.id}
                    className={`relative w-full transition-colors ${
                      draggingId === m.id ? 'bg-indigo-50/55' : ''
                    }`}
                    style={{ height: `${ROW_HEIGHT}px` }}
                  >
                    <GhostBar currentMilestone={m} />
                    {m.isDiamond ? (
                      <DiamondMarker
                        milestone={m}
                        onStartDrag={(e) => startDrag(e, m, 'move')}
                      />
                    ) : (
                      <MilestoneBar
                        milestone={m}
                        onStartDrag={(e, mode) => startDrag(e, m, mode)}
                      />
                    )}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Undo bar for the drag that was just saved */}
      {undoNotice && (
        <div className="absolute bottom-4 left-1/2 -translate-x-1/2 z-40 flex items-center gap-3 pl-3.5 pr-1.5 py-1.5 rounded-xl bg-slate-900/95 text-white text-xs shadow-lg">
          <span className="max-w-[360px] truncate">{undoNotice}</span>
          <button
            type="button"
            onClick={undoLastDrag}
            className="px-2.5 py-1 rounded-lg font-semibold bg-white/15 hover:bg-white/25 transition-colors whitespace-nowrap"
          >
            되돌리기 <span className="opacity-60 font-normal">Ctrl+Z</span>
          </button>
          <button
            type="button"
            onClick={closeUndoNotice}
            className="px-2.5 py-1 rounded-lg font-semibold bg-indigo-500 hover:bg-indigo-400 transition-colors whitespace-nowrap"
          >
            확인
          </button>
        </div>
      )}

      {/* Floating Drag Tooltip */}
      {tooltip.visible && (
        <div
          style={{ left: `${tooltip.x}px`, top: `${tooltip.y}px` }}
          className="fixed z-50 pointer-events-none px-2.5 py-1.5 rounded-lg bg-slate-900/95 text-white text-[11px] font-medium shadow-lg whitespace-nowrap"
        >
          {tooltip.text}
        </div>
      )}
    </section>
  );
};
