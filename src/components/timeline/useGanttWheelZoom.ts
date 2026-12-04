import { RefObject, useEffect, useLayoutEffect, useRef } from 'react';
import { getNextDayWidth, useMilestoneStore } from '../../store/useMilestoneStore';

const WHEEL_STEP_THRESHOLD = 24;
const WHEEL_RESET_MS = 300;
const LINE_HEIGHT_PX = 33;
const FALLBACK_PAGE_HEIGHT_PX = 600;

export interface ZoomAnchor {
  anchorDay: number;
  viewportX: number;
}

/** Normalizes WheelEvent deltaY into pixels across pixel, line, and page delta modes. */
export function normalizeWheelDeltaY(
  deltaY: number,
  deltaMode: number,
  pageHeight: number = FALLBACK_PAGE_HEIGHT_PX
): number {
  if (deltaMode === 1) return deltaY * LINE_HEIGHT_PX;
  if (deltaMode === 2) return deltaY * (pageHeight > 0 ? pageHeight : FALLBACK_PAGE_HEIGHT_PX);
  return deltaY;
}

/**
 * Captures the timeline day under the pointer (or viewport center if over the left sticky column)
 * so zooming keeps that date visually anchored in place.
 */
export function computeZoomAnchor(params: {
  scrollLeft: number;
  clientWidth: number;
  leftColumnWidth: number;
  pointerXInContainer: number | null;
  dayWidth: number;
}): ZoomAnchor {
  const { scrollLeft, clientWidth, leftColumnWidth, pointerXInContainer, dayWidth } = params;
  const safeDayWidth = Math.max(1, dayWidth);
  const timelineViewportWidth = Math.max(0, clientWidth - leftColumnWidth);
  const pointerInTimeline =
    pointerXInContainer !== null ? pointerXInContainer - leftColumnWidth : -1;

  const viewportX =
    pointerInTimeline >= 0 ? pointerInTimeline : timelineViewportWidth / 2;

  return {
    anchorDay: (scrollLeft + viewportX) / safeDayWidth,
    viewportX
  };
}

/** Computes the scrollLeft that places `anchor.anchorDay` back at `anchor.viewportX`. */
export function computeAnchoredScrollLeft(anchor: ZoomAnchor, dayWidth: number): number {
  return Math.max(0, anchor.anchorDay * dayWidth - anchor.viewportX);
}

interface UseGanttWheelZoomOptions {
  scrollContainerRef: RefObject<HTMLDivElement | null>;
  dayWidth: number;
  enabled: boolean;
  isDraggingRef: RefObject<unknown | null>;
}

/**
 * Enables Ctrl/Cmd + mouse wheel up/down (and trackpad pinch) zooming on the Gantt scroller,
 * blocking browser page zoom and keeping the cursor date anchored across zoom steps.
 */
export function useGanttWheelZoom({
  scrollContainerRef,
  dayWidth,
  enabled,
  isDraggingRef
}: UseGanttWheelZoomOptions): void {
  const pendingAnchorRef = useRef<ZoomAnchor | null>(null);
  const wheelAccRef = useRef(0);
  const lastWheelTsRef = useRef(0);

  useLayoutEffect(() => {
    const anchor = pendingAnchorRef.current;
    const container = scrollContainerRef.current;
    if (!anchor || !container) return;
    pendingAnchorRef.current = null;
    container.scrollLeft = computeAnchoredScrollLeft(anchor, dayWidth);
  }, [dayWidth, scrollContainerRef]);

  useEffect(() => {
    if (!enabled) return;
    const container = scrollContainerRef.current;
    if (!container) return;

    const onWheel = (e: WheelEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;

      // Always suppress browser/WebView page zoom inside the Gantt scroller, even at zoom bounds.
      e.preventDefault();

      if (isDraggingRef.current) return;

      const pixelDelta = normalizeWheelDeltaY(e.deltaY, e.deltaMode, container.clientHeight);
      if (pixelDelta === 0) return;

      const now = e.timeStamp || performance.now();
      if (
        now - lastWheelTsRef.current > WHEEL_RESET_MS ||
        (wheelAccRef.current !== 0 && Math.sign(pixelDelta) !== Math.sign(wheelAccRef.current))
      ) {
        wheelAccRef.current = 0;
      }
      lastWheelTsRef.current = now;
      wheelAccRef.current += pixelDelta;

      if (Math.abs(wheelAccRef.current) < WHEEL_STEP_THRESHOLD) return;

      const direction: 1 | -1 = wheelAccRef.current < 0 ? 1 : -1;
      wheelAccRef.current = 0;

      const state = useMilestoneStore.getState();
      const oldDayWidth = state.dayWidth;
      const nextDayWidth = getNextDayWidth(oldDayWidth, direction);
      if (nextDayWidth === oldDayWidth) return;

      const rect = container.getBoundingClientRect();
      const leftColumnWidth =
        container.querySelector<HTMLElement>('[data-gantt-left]')?.offsetWidth ?? 0;

      const effectiveScrollLeft = pendingAnchorRef.current
        ? computeAnchoredScrollLeft(pendingAnchorRef.current, oldDayWidth)
        : container.scrollLeft;

      pendingAnchorRef.current = computeZoomAnchor({
        scrollLeft: effectiveScrollLeft,
        clientWidth: container.clientWidth,
        leftColumnWidth,
        pointerXInContainer: e.clientX - rect.left,
        dayWidth: oldDayWidth
      });

      state.stepDayWidth(direction);
    };

    container.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      container.removeEventListener('wheel', onWheel);
      wheelAccRef.current = 0;
      pendingAnchorRef.current = null;
    };
  }, [enabled, scrollContainerRef, isDraggingRef]);
}
