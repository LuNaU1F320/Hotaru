import React, { useEffect, useRef, useState } from 'react';
import { useMilestoneStore } from '../../store/useMilestoneStore';
import { TimelineHeader } from './TimelineHeader';
import { LeftMilestoneRows } from './LeftMilestoneRows';
import { GanttGrid, ROW_HEIGHT } from './GanttGrid';
import { MilestoneBar } from './MilestoneBar';
import { DiamondMarker } from './DiamondMarker';
import { DependencySvg } from './DependencySvg';
import { GhostBar } from './GhostBar';
import { EmptyMilestonesView } from './EmptyMilestonesView';
import { addDays, diffDays, shortDate } from '../../engine/dateUtils';
import { propagateCascade } from '../../engine/cascadeEngine';
import { getFilteredMilestones } from '../../utils/milestoneFilters';
import { Milestone } from '../../types/milestone';

interface DragState {
  id: string;
  mode: 'move' | 'resize';
  startX: number;
  startY: number;
  lastDeltaDays: number;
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
    milestones,
    totalDays,
    dayWidth,
    applyDragPreview,
    commitDrag,
    searchQuery,
    filterOwner,
    filterFeature,
    filterTask,
    resetFilters
  } = useMilestoneStore();

  const [tooltip, setTooltip] = useState<{ visible: boolean; x: number; y: number; text: string }>({
    visible: false,
    x: 0,
    y: 0,
    text: ''
  });
  const [isPanning, setIsPanning] = useState(false);

  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const dragStateRef = useRef<DragState | null>(null);
  const panStateRef = useRef<PanState | null>(null);

  const startDrag = (
    e: React.MouseEvent | React.TouchEvent,
    milestone: Milestone,
    mode: 'move' | 'resize'
  ) => {
    if ('button' in e && e.button !== 0) return;
    e.stopPropagation();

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
      lastDeltaDays: 0,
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
  };

  const onDragMove = (e: MouseEvent | TouchEvent) => {
    const ds = dragStateRef.current;
    if (!ds) return;

    const clientX = 'touches' in e ? e.touches[0].clientX : e.clientX;
    const clientY = 'touches' in e ? e.touches[0].clientY : e.clientY;
    const dx = clientX - ds.startX;

    if (Math.abs(dx) > 4) {
      ds.moved = true;
      if (e.cancelable) e.preventDefault();
    }
    if (!ds.moved) return;

    const deltaDays = Math.round(dx / dayWidth);

    if (ds.hasPreviewed && deltaDays === ds.lastDeltaDays) {
      setTooltip(prev =>
        prev.visible
          ? { ...prev, x: clientX + 14, y: clientY - 34 }
          : prev
      );
      return;
    }

    const currentMilestones: Milestone[] = JSON.parse(JSON.stringify(ds.origMilestones));
    const target = currentMilestones.find(m => m.id === ds.id);
    if (!target) return;

    if (ds.mode === 'move') {
      target.startDate = addDays(ds.snapshotDates[target.id].startDate, deltaDays);
      target.endDate = addDays(ds.snapshotDates[target.id].endDate, deltaDays);
    } else if (ds.mode === 'resize') {
      const origStart = ds.snapshotDates[target.id].startDate;
      const newEnd = addDays(ds.snapshotDates[target.id].endDate, deltaDays);
      target.endDate = diffDays(origStart, newEnd) >= 0 ? newEnd : origStart;
    }

    const cascadeResult = propagateCascade(currentMilestones, [target.id], ds.snapshotDates);
    applyDragPreview(currentMilestones, cascadeResult);

    const sign = deltaDays > 0 ? `+${deltaDays}일` : `${deltaDays}일`;
    setTooltip({
      visible: true,
      x: clientX + 14,
      y: clientY - 34,
      text: `${target.title}: ${shortDate(target.startDate)} ~ ${shortDate(target.endDate)} (${sign})`
    });

    ds.lastDeltaDays = deltaDays;
    ds.hasPreviewed = true;
  };

  const onDragEnd = () => {
    const ds = dragStateRef.current;
    if (!ds) return;

    document.body.classList.remove('dragging-active');
    setTooltip(prev => ({ ...prev, visible: false }));

    window.removeEventListener('mousemove', onDragMove);
    window.removeEventListener('mouseup', onDragEnd);
    window.removeEventListener('touchmove', onDragMove);
    window.removeEventListener('touchend', onDragEnd);

    if (ds.moved && ds.lastDeltaDays !== 0) {
      commitDrag(ds.id, ds.lastDeltaDays);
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

    if (isMouse && e.button === 1) {
      e.preventDefault();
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
      document.body.classList.remove('dragging-active');
      window.removeEventListener('mousemove', onDragMove);
      window.removeEventListener('mouseup', onDragEnd);
      window.removeEventListener('touchmove', onDragMove);
      window.removeEventListener('touchend', onDragEnd);
      window.removeEventListener('mousemove', onPanMove);
      window.removeEventListener('mouseup', onPanEnd);
      window.removeEventListener('touchmove', onPanMove);
      window.removeEventListener('touchend', onPanEnd);
    };
  }, []);

  if (milestones.length === 0) {
    return (
      <section className="bg-white rounded-2xl border border-slate-200 shadow-xs flex flex-col overflow-hidden flex-1 min-h-[500px]">
        <TimelineHeader />
        <EmptyMilestonesView onOpenAddModal={onOpenAddModal} />
      </section>
    );
  }

  const visibleMilestones = getFilteredMilestones(milestones, {
    searchQuery,
    filterOwner,
    filterFeature,
    filterTask
  });

  if (visibleMilestones.length === 0) {
    return (
      <section className="bg-white rounded-2xl border border-slate-200 shadow-xs flex flex-col overflow-hidden flex-1 min-h-[500px]">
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
    <section className="bg-white rounded-2xl border border-slate-200 shadow-xs flex flex-col overflow-hidden flex-1 min-h-[540px]">
      <TimelineHeader />

      <div
        ref={scrollContainerRef}
        onMouseDown={startPan}
        onTouchStart={startPan}
        className={`relative overflow-x-auto flex-1 bg-white select-none ${
          isPanning ? 'cursor-grabbing' : 'cursor-grab'
        }`}
      >
        <div className="flex min-w-max min-h-full">
          {/* Left Sticky Column */}
          <LeftMilestoneRows />

          {/* Right Gantt Chart Column */}
          <div className="relative shrink-0 bg-white" style={{ width: `${totalWidth}px` }}>
            <div className="relative" style={{ height: `${totalHeight}px` }}>
              <GanttGrid />
              <DependencySvg />

              {/* Milestone Bars and Diamonds Layer */}
              <div className="relative z-15">
                {visibleMilestones.map(m => (
                  <div key={m.id} className="relative w-full" style={{ height: `${ROW_HEIGHT}px` }}>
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
