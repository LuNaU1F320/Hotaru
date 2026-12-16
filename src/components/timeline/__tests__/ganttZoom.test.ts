import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../../../crdt/provider', () => ({
  getCurrentSyncUrl: () => 'ws://127.0.0.1:1',
  getSyncHttpBaseUrl: () => 'http://127.0.0.1:1',
  getStoredSyncToken: () => '',
  reconnectSyncServer: () => {},
  attachRoomPersistence: async () => {},
  clearRoomCache: async () => {},
  onAwarenessChange: () => {},
  onRoomDeleted: () => {},
  onSyncStatusChange: () => {}
}));
vi.mock('../../../crdt/awareness', () => ({
  initAwareness: () => {},
  setCurrentUserProfile: () => {},
  getCurrentUserProfile: () => null,
  setActiveEditingMilestone: () => {},
  getActiveEditors: () => []
}));

const {
  DAY_WIDTH_STEPS,
  DAY_WIDTH_MIN,
  DAY_WIDTH_MAX,
  getNextDayWidth,
  useMilestoneStore
} = await import('../../../store/useMilestoneStore');
const {
  normalizeWheelDeltaY,
  computeZoomAnchor,
  computeAnchoredScrollLeft
} = await import('../useGanttWheelZoom');

describe('getNextDayWidth and stepDayWidth', () => {
  beforeEach(() => {
    useMilestoneStore.setState({ dayWidth: 28, zoomLevel: 'week' });
  });

  it('steps up and down through DAY_WIDTH_STEPS and clamps at bounds', () => {
    expect(getNextDayWidth(28, 1)).toBe(36);
    expect(getNextDayWidth(28, -1)).toBe(20);
    expect(getNextDayWidth(DAY_WIDTH_MAX, 1)).toBe(DAY_WIDTH_MAX);
    expect(getNextDayWidth(DAY_WIDTH_MIN, -1)).toBe(DAY_WIDTH_MIN);
  });

  it('steps from an intermediate fit-to-range dayWidth to the nearest step', () => {
    expect(getNextDayWidth(17, 1)).toBe(20);
    expect(getNextDayWidth(17, -1)).toBe(14);
  });

  it('updates store dayWidth and zoomLevel via stepDayWidth', () => {
    useMilestoneStore.getState().stepDayWidth(1);
    expect(useMilestoneStore.getState().dayWidth).toBe(36);
    expect(useMilestoneStore.getState().zoomLevel).toBe('week');

    useMilestoneStore.getState().setDayWidth(DAY_WIDTH_STEPS[DAY_WIDTH_STEPS.length - 2]);
    useMilestoneStore.getState().stepDayWidth(1);
    expect(useMilestoneStore.getState().dayWidth).toBe(DAY_WIDTH_MAX);
    expect(useMilestoneStore.getState().zoomLevel).toBe('day');
  });
});

describe('useGanttWheelZoom math helpers', () => {
  it('normalizes pixel, line, and page wheel delta modes', () => {
    expect(normalizeWheelDeltaY(-100, 0, 800)).toBe(-100);
    expect(normalizeWheelDeltaY(-3, 1, 800)).toBe(-99);
    expect(normalizeWheelDeltaY(1, 2, 720)).toBe(720);
  });

  it('keeps the hovered timeline date pinned under the cursor across zoom in/out', () => {
    // Timeline starts after 310px left column; pointer is at 590px (280px into timeline).
    // At scrollLeft=280 and dayWidth=28, day 20 sits under the pointer: (280 + 280) / 28 = 20.
    const anchor = computeZoomAnchor({
      scrollLeft: 280,
      clientWidth: 1200,
      leftColumnWidth: 310,
      pointerXInContainer: 590,
      dayWidth: 28
    });

    expect(anchor.anchorDay).toBe(20);
    expect(anchor.viewportX).toBe(280);

    // Zooming in to 36px/day puts day 20 at 720px; scrollLeft becomes 720 - 280 = 440.
    expect(computeAnchoredScrollLeft(anchor, 36)).toBe(440);
    // Zooming out to 14px/day puts day 20 at 280px; scrollLeft becomes 0.
    expect(computeAnchoredScrollLeft(anchor, 14)).toBe(0);
    // Zooming out to 7px/day clamps scrollLeft at 0 instead of negative.
    expect(computeAnchoredScrollLeft(anchor, 7)).toBe(0);
  });

  it('anchors to the visible timeline center when pointer is over the sticky left sidebar', () => {
    // Visible timeline width = 1110 - 310 = 800; center = 400.
    const anchor = computeZoomAnchor({
      scrollLeft: 160,
      clientWidth: 1110,
      leftColumnWidth: 310,
      pointerXInContainer: 120,
      dayWidth: 28
    });

    expect(anchor.viewportX).toBe(400);
    expect(anchor.anchorDay).toBe(20);
    expect(computeAnchoredScrollLeft(anchor, 36)).toBe(320);
  });
});
