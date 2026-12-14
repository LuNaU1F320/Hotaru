import { describe, expect, it } from 'vitest';
import { colorProps, normalizeHexColor, readableTextColor, toHexColor } from '../avatarColor';

describe('avatarColor', () => {
  it('normalizes 3 and 6 digit HEX', () => {
    expect(normalizeHexColor('#ABC')).toBe('#aabbcc');
    expect(normalizeHexColor(' #12AB9f ')).toBe('#12ab9f');
    expect(normalizeHexColor('12ab9f')).toBeNull();
    expect(normalizeHexColor('#12ab9')).toBeNull();
  });

  it('converts legacy tailwind classes', () => {
    expect(toHexColor('bg-rose-600 text-white border-rose-700')).toBe('#e11d48');
    expect(toHexColor('garbage')).toBe('#4f46e5');
  });

  it('picks readable text color', () => {
    expect(readableTextColor('#ffffff')).toBe('#111827');
    expect(readableTextColor('#000000')).toBe('#ffffff');
  });

  it('uses inline style for HEX and class for legacy values', () => {
    expect(colorProps('#ff0000').style?.backgroundColor).toBe('#ff0000');
    expect(colorProps('bg-sky-600 text-white')).toEqual({ className: 'bg-sky-600 text-white' });
  });
});
