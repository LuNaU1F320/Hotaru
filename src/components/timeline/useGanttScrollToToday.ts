import { RefObject, useLayoutEffect, useRef } from 'react';
import { diffDays, getTodayStr } from '../../engine/dateUtils';

/** Default horizontal anchor inside the visible timeline area (right of the sticky left column). */
export const TODAY_ANCHOR_RATIO = 1 / 3;

export interface TodayScrollParams {
  timelineStartStr: string;
  todayStr?: string;
  dayWidth: number;
  clientWidth: number;
  leftColumnWidth: number;
  scrollWidth: number;
  anchorRatio?: number;
}

/**
 * Computes the horizontal scrollLeft that places today's vertical marker near the left third
 * of the visible timeline area, clamped to the scroller's valid [0, maxScrollLeft] range.
 */
export function computeTodayScrollLeft({
  timelineStartStr,
  todayStr = getTodayStr(),
  dayWidth,
  clientWidth,
  leftColumnWidth,
  scrollWidth,
  anchorRatio = TODAY_ANCHOR_RATIO
}: TodayScrollParams): number {
  if (!timelineStartStr || dayWidth <= 0) return 0;
  const todayCenterX = diffDays(timelineStartStr, todayStr) * dayWidth + dayWidth / 2;
  const timelineViewportWidth = Math.max(0, clientWidth - leftColumnWidth);
  const maxScrollLeft = Math.max(0, scrollWidth - clientWidth);
  const desired = todayCenterX - timelineViewportWidth * anchorRatio;
  return Math.max(0, Math.min(maxScrollLeft, Math.round(desired)));
}

interface UseGanttScrollToTodayOptions {
  scrollContainerRef: RefObject<HTMLDivElement | null>;
  projectKey: string;
  timelineStartStr: string;
  dayWidth: number;
  enabled: boolean;
}

/**
 * Automatically scrolls the Gantt timeline to today once per mount or project switch,
 * waiting until the scroller is mounted with visible rows and a measured viewport width.
 */
export function useGanttScrollToToday({
  scrollContainerRef,
  projectKey,
  timelineStartStr,
  dayWidth,
  enabled
}: UseGanttScrollToTodayOptions): void {
  const scrolledKeyRef = useRef<string | null>(null);

  useLayoutEffect(() => {
    if (!enabled) return;
    if (scrolledKeyRef.current === projectKey) return;

    const applyScroll = () => {
      const container = scrollContainerRef.current;
      if (!container || container.clientWidth <= 0) return false;
      const leftColumnWidth =
        container.querySelector<HTMLElement>('[data-gantt-left]')?.offsetWidth ?? 0;
      container.scrollLeft = computeTodayScrollLeft({
        timelineStartStr,
        dayWidth,
        clientWidth: container.clientWidth,
        leftColumnWidth,
        scrollWidth: container.scrollWidth
      });
      scrolledKeyRef.current = projectKey;
      return true;
    };

    if (applyScroll()) return;

    const rafId = window.requestAnimationFrame(() => {
      applyScroll();
    });
    return () => window.cancelAnimationFrame(rafId);
  }, [scrollContainerRef, projectKey, timelineStartStr, dayWidth, enabled]);
}
