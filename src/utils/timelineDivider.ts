import type { DividerPreset, TimelineDivider } from '../types/milestone';

export interface DividerPresetMeta {
  id: DividerPreset;
  label: string;
  color: string;
}

export const DIVIDER_PRESETS: DividerPresetMeta[] = [
  { id: 'prototype', label: '프로토타입', color: '#9333ea' },
  { id: 'alpha', label: '알파', color: '#0284c7' },
  { id: 'beta', label: '베타', color: '#d97706' },
  { id: 'release', label: '릴리즈', color: '#059669' }
];

export const DIVIDER_COLORS = [
  '#9333ea', // purple
  '#0284c7', // sky
  '#d97706', // amber
  '#059669', // emerald
  '#4f46e5', // indigo
  '#e11d48', // rose
  '#0d9488', // teal
  '#475569'  // slate
];

export const MAX_TIMELINE_DIVIDERS = 100;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

export function isDividerPreset(value: unknown): value is DividerPreset {
  return typeof value === 'string' && DIVIDER_PRESETS.some(p => p.id === value);
}

export function getDividerPresetMeta(preset: unknown): DividerPresetMeta | undefined {
  return isDividerPreset(preset) ? DIVIDER_PRESETS.find(p => p.id === preset) : undefined;
}

export function normalizeDividerColor(color: unknown, fallback = '#4f46e5'): string {
  if (typeof color === 'string' && HEX_COLOR_RE.test(color.trim())) {
    return color.trim().toLowerCase();
  }
  return fallback;
}

export function sortDividers(list: ReadonlyArray<TimelineDivider>): TimelineDivider[] {
  return [...list].sort(
    (a, b) =>
      a.date.localeCompare(b.date) ||
      a.label.localeCompare(b.label, 'ko') ||
      a.id.localeCompare(b.id)
  );
}

export function sanitizeDividers(raw: unknown): TimelineDivider[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const result: TimelineDivider[] = [];

  for (const item of raw) {
    if (result.length >= MAX_TIMELINE_DIVIDERS) break;
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const date = typeof obj.date === 'string' ? obj.date.trim() : '';
    if (!DATE_RE.test(date)) continue;

    const presetMeta = getDividerPresetMeta(obj.preset);
    const rawLabel = typeof obj.label === 'string' ? obj.label.trim() : '';
    const label = (rawLabel || presetMeta?.label || '').slice(0, 60);
    if (!label) continue;

    const rawId = typeof obj.id === 'string' ? obj.id.trim().slice(0, 60) : '';
    let id = rawId || `div-${result.length + 1}`;
    while (seen.has(id)) {
      id = `${id}-${result.length + 1}`;
    }
    seen.add(id);

    const color = normalizeDividerColor(obj.color, presetMeta?.color ?? '#4f46e5');
    result.push({
      id,
      label,
      date,
      color,
      ...(presetMeta ? { preset: presetMeta.id } : {})
    });
  }

  return sortDividers(result);
}

export function createDividerId(existing: ReadonlyArray<{ id: string }>, preset?: DividerPreset): string {
  const used = new Set(existing.map(d => d.id));
  if (preset && !used.has(`div-${preset}`)) {
    return `div-${preset}`;
  }
  const base = preset ? `div-${preset}` : `div-${Date.now().toString(36)}`;
  if (!used.has(base)) return base;
  let seq = 2;
  while (used.has(`${base}-${seq}`)) seq += 1;
  return `${base}-${seq}`;
}
