import { describe, it, expect } from 'vitest';
import { computeTodayScrollLeft } from '../useGanttScrollToToday';

describe('computeTodayScrollLeft', () => {
  it('places today near the left third of the visible timeline viewport', () => {
    // diffDays('2026-11-02', '2026-12-23') = 51 -> todayCenterX = 51 * 28 + 14 = 1442
    // timelineViewportWidth = 1400 - 310 = 1090 -> anchor = 1090 / 3 = 363.33 -> scrollLeft = 1079
    expect(
      computeTodayScrollLeft({
        timelineStartStr: '2026-11-02',
        todayStr: '2026-12-23',
        dayWidth: 28,
        clientWidth: 1400,
        leftColumnWidth: 310,
        scrollWidth: 3670
      })
    ).toBe(1079);
  });

  it('clamps to 0 when today is near the start of the timeline', () => {
    expect(
      computeTodayScrollLeft({
        timelineStartStr: '2026-12-20',
        todayStr: '2026-12-23',
        dayWidth: 28,
        clientWidth: 1400,
        leftColumnWidth: 310,
        scrollWidth: 3000
      })
    ).toBe(0);
  });

  it('clamps to maxScrollLeft when today is near the end of the timeline', () => {
    expect(
      computeTodayScrollLeft({
        timelineStartStr: '2026-11-02',
        todayStr: '2026-12-23',
        dayWidth: 28,
        clientWidth: 1400,
        leftColumnWidth: 310,
        scrollWidth: 1500
      })
    ).toBe(100);
  });

  it('returns 0 when timelineStartStr is empty or dayWidth is invalid', () => {
    expect(
      computeTodayScrollLeft({
        timelineStartStr: '',
        todayStr: '2026-12-23',
        dayWidth: 28,
        clientWidth: 1400,
        leftColumnWidth: 310,
        scrollWidth: 3000
      })
    ).toBe(0);
    expect(
      computeTodayScrollLeft({
        timelineStartStr: '2026-11-02',
        todayStr: '2026-12-23',
        dayWidth: 0,
        clientWidth: 1400,
        leftColumnWidth: 310,
        scrollWidth: 3000
      })
    ).toBe(0);
  });
});
