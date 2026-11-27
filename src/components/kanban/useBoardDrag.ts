import React, { useEffect, useMemo, useRef, useState } from 'react';
import { MilestoneStage } from '../../types/milestone';
import { isMilestoneStage } from '../../utils/milestoneStage';

/** Pixels the pointer must travel before a press becomes a drag (shorter = click). */
const DRAG_THRESHOLD = 4;

export interface BoardDropTarget {
  stage: MilestoneStage;
  beforeId: string | null;
}

export interface BoardGhost {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

interface PressState {
  id: string;
  startX: number;
  startY: number;
  offsetX: number;
  offsetY: number;
  width: number;
  height: number;
  active: boolean;
}

/**
 * Finds the column and insertion point under the pointer. Columns carry data-kanban-column,
 * cards carry data-kanban-card; the dragged card itself is skipped.
 */
function findDropTarget(x: number, y: number, draggedId: string): BoardDropTarget | null {
  const el = document.elementFromPoint(x, y);
  const column = el?.closest<HTMLElement>('[data-kanban-column]');
  const stage = column?.dataset.kanbanColumn;
  if (!column || !isMilestoneStage(stage)) return null;

  const cards = Array.from(column.querySelectorAll<HTMLElement>('[data-kanban-card]'));
  for (const card of cards) {
    const id = card.dataset.kanbanCard;
    if (!id || id === draggedId) continue;
    const rect = card.getBoundingClientRect();
    if (y < rect.top + rect.height / 2) return { stage, beforeId: id };
  }
  return { stage, beforeId: null };
}

/**
 * Pointer-event drag for Kanban cards. HTML5 drag and drop is not used because Tauri's
 * default file-drop handling swallows it in the Windows WebView.
 */
export function useBoardDrag(onDrop: (id: string, target: BoardDropTarget) => void) {
  const [ghost, setGhost] = useState<BoardGhost | null>(null);
  const [dropTarget, setDropTarget] = useState<BoardDropTarget | null>(null);

  const pressRef = useRef<PressState | null>(null);
  const dropTargetRef = useRef<BoardDropTarget | null>(null);
  const suppressClickRef = useRef(false);
  const onDropRef = useRef(onDrop);
  onDropRef.current = onDrop;

  // Handlers only touch refs and state setters, so they are created once and the same
  // function objects are added to and removed from window.
  const handlers = useMemo(() => {
    const updateDropTarget = (next: BoardDropTarget | null) => {
      const prev = dropTargetRef.current;
      if (prev?.stage === next?.stage && prev?.beforeId === next?.beforeId) return;
      dropTargetRef.current = next;
      setDropTarget(next);
    };

    const suppressNextClick = () => {
      suppressClickRef.current = true;
      setTimeout(() => {
        suppressClickRef.current = false;
      }, 0);
    };

    const finish = () => {
      pressRef.current = null;
      dropTargetRef.current = null;
      setGhost(null);
      setDropTarget(null);
      document.body.classList.remove('dragging-active');
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
      window.removeEventListener('pointercancel', finish);
      window.removeEventListener('keydown', handleKey);
    };

    const handleMove = (e: PointerEvent) => {
      const press = pressRef.current;
      if (!press) return;
      if (!press.active) {
        if (Math.hypot(e.clientX - press.startX, e.clientY - press.startY) < DRAG_THRESHOLD) return;
        press.active = true;
        document.body.classList.add('dragging-active');
      }
      setGhost({
        id: press.id,
        x: e.clientX - press.offsetX,
        y: e.clientY - press.offsetY,
        width: press.width,
        height: press.height
      });
      updateDropTarget(findDropTarget(e.clientX, e.clientY, press.id));
    };

    const handleUp = () => {
      const press = pressRef.current;
      const target = dropTargetRef.current;
      if (press?.active) {
        suppressNextClick();
        if (target) onDropRef.current(press.id, target);
      }
      finish();
    };

    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && pressRef.current?.active) {
        suppressNextClick();
        finish();
      }
    };

    const startPress = (e: React.PointerEvent<HTMLElement>, id: string) => {
      if (e.button !== 0 || pressRef.current) return;
      const rect = e.currentTarget.getBoundingClientRect();
      pressRef.current = {
        id,
        startX: e.clientX,
        startY: e.clientY,
        offsetX: e.clientX - rect.left,
        offsetY: e.clientY - rect.top,
        width: rect.width,
        height: rect.height,
        active: false
      };
      window.addEventListener('pointermove', handleMove);
      window.addEventListener('pointerup', handleUp);
      window.addEventListener('pointercancel', finish);
      window.addEventListener('keydown', handleKey);
    };

    return { startPress, finish };
  }, []);

  /** True right after a drag ended, so the card's click handler can ignore that click. */
  const shouldSuppressClick = () => suppressClickRef.current;

  useEffect(() => handlers.finish, [handlers]);

  return { ghost, dropTarget, startPress: handlers.startPress, shouldSuppressClick };
}
