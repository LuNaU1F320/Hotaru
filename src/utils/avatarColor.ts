import type { CSSProperties } from 'react';

const HEX_PATTERN = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;

/** Tailwind class presets used before HEX colors, mapped to their HEX equivalents. */
const LEGACY_CLASS_HEX: Record<string, string> = {
  indigo: '#4f46e5',
  sky: '#0284c7',
  emerald: '#059669',
  violet: '#7c3aed',
  amber: '#d97706',
  rose: '#e11d48',
  teal: '#0d9488',
  slate: '#334155'
};

export const AVATAR_COLOR_PRESETS = Object.values(LEGACY_CLASS_HEX);
export const DEFAULT_AVATAR_COLOR = LEGACY_CLASS_HEX.indigo;

export function isHexColor(value: string | undefined | null): value is string {
  return typeof value === 'string' && HEX_PATTERN.test(value.trim());
}

/** Returns `#rrggbb` (lowercase) or null when the input is not a valid HEX color. */
export function normalizeHexColor(value: string | undefined | null): string | null {
  if (!isHexColor(value)) return null;
  const raw = value.trim().slice(1).toLowerCase();
  const full = raw.length === 3 ? raw.split('').map((ch) => ch + ch).join('') : raw;
  return `#${full}`;
}

/** Converts HEX or a legacy Tailwind class string (`bg-indigo-600 text-white ...`) to HEX. */
export function toHexColor(value: string | undefined | null): string {
  const hex = normalizeHexColor(value);
  if (hex) return hex;
  const legacy = typeof value === 'string' ? /bg-([a-z]+)-\d{2,3}/.exec(value) : null;
  if (legacy && LEGACY_CLASS_HEX[legacy[1]]) return LEGACY_CLASS_HEX[legacy[1]];
  return DEFAULT_AVATAR_COLOR;
}

function relativeLuminance(hex: string): number {
  const channel = (offset: number) => {
    const c = parseInt(hex.slice(offset, offset + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
}

/** Picks black or white text, whichever has the higher contrast against the background. */
export function readableTextColor(backgroundHex: string): '#ffffff' | '#111827' {
  const hex = toHexColor(backgroundHex);
  return relativeLuminance(hex) > 0.4 ? '#111827' : '#ffffff';
}

export interface ColorProps {
  className: string;
  style?: CSSProperties;
}

/**
 * HEX colors become an inline style; anything else is treated as a legacy Tailwind class string
 * so profiles and project members saved before HEX support keep rendering.
 */
export function colorProps(color: string | undefined | null, fallbackClass = ''): ColorProps {
  const hex = normalizeHexColor(color);
  if (hex) {
    return { className: '', style: { backgroundColor: hex, color: readableTextColor(hex), borderColor: hex } };
  }
  return { className: color || fallbackClass };
}
