/**
 * Pure UTC-based calendar date utilities with Dynamic System Date support.
 */

/** Get today's real system date string YYYY-MM-DD */
export function getTodayStr(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/** Parse YYYY-MM-DD into UTC midnight timestamp (ms) */
export function parseDateMs(str: string): number {
  const [y, m, d] = str.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
}

/** Format UTC timestamp (ms) into YYYY-MM-DD */
export function formatDateMs(ms: number): string {
  const dt = new Date(ms);
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** Add integer days to YYYY-MM-DD */
export function addDays(dateStr: string, days: number): string {
  return formatDateMs(parseDateMs(dateStr) + days * 86400000);
}

/** Return integer day difference (dateB - dateA) */
export function diffDays(dateA: string, dateB: string): number {
  return Math.round((parseDateMs(dateB) - parseDateMs(dateA)) / 86400000);
}

/** Short display format MM/DD */
export function shortDate(dateStr: string): string {
  const parts = dateStr.split('-');
  if (parts.length < 3) return dateStr;
  return `${Number(parts[1])}/${Number(parts[2])}`;
}

/** Returns day of week in UTC: 0=Sun, 1=Mon, ..., 6=Sat */
export function getUtcDayOfWeek(dateStr: string): number {
  return new Date(parseDateMs(dateStr)).getUTCDay();
}

/** Returns day of month in UTC */
export function getUtcDayOfMonth(dateStr: string): number {
  return new Date(parseDateMs(dateStr)).getUTCDate();
}

/** Returns month number in UTC (1~12) */
export function getUtcMonth(dateStr: string): number {
  return new Date(parseDateMs(dateStr)).getUTCMonth() + 1;
}

export interface TimelineRange {
  startDate: string;
  totalDays: number;
}

/**
 * Dynamically calculate timeline bounds to cover:
 * - Real today
 * - Target launch date (if given)
 * - All milestones start & end dates
 * Generates clean Monday-aligned start date and generous padding.
 */
export function calculateTimelineRange(
  milestoneDates: { startDate: string; endDate: string }[],
  targetDate?: string,
  minSpanDays = 60,
  extraDates?: string[]
): TimelineRange {
  const today = getTodayStr();
  let minDate = today;
  let maxDate = targetDate && targetDate > today ? targetDate : addDays(today, 30);

  milestoneDates.forEach(m => {
    if (m.startDate && m.startDate < minDate) minDate = m.startDate;
    if (m.endDate && m.endDate > maxDate) maxDate = m.endDate;
  });

  if (targetDate && targetDate > maxDate) {
    maxDate = targetDate;
  }

  if (Array.isArray(extraDates)) {
    extraDates.forEach(d => {
      if (!d) return;
      if (d < minDate) minDate = d;
      if (d > maxDate) maxDate = d;
    });
  }

  // Prepend 7 days before minDate for breathing room
  let paddedStart = addDays(minDate, -7);

  // Align to Monday
  const dow = getUtcDayOfWeek(paddedStart);
  const daysToMonday = dow === 0 ? -6 : 1 - dow;
  paddedStart = addDays(paddedStart, daysToMonday);

  // Calculate total days required
  const span = diffDays(paddedStart, maxDate) + 14;
  const totalDays = Math.max(span, minSpanDays);

  return {
    startDate: paddedStart,
    totalDays
  };
}
