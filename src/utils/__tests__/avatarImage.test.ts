import { describe, expect, it } from 'vitest';
import { isSafeAvatarDataUrl, MAX_AVATAR_DATA_URL_LENGTH } from '../avatarImage';

describe('isSafeAvatarDataUrl', () => {
  it('accepts small base64 image data URLs', () => {
    expect(isSafeAvatarDataUrl('data:image/webp;base64,AAAA')).toBe(true);
  });

  it('rejects other schemes, svg and oversized values', () => {
    expect(isSafeAvatarDataUrl('https://evil.example/a.png')).toBe(false);
    expect(isSafeAvatarDataUrl('data:image/svg+xml;base64,AAAA')).toBe(false);
    expect(isSafeAvatarDataUrl('javascript:alert(1)')).toBe(false);
    expect(isSafeAvatarDataUrl(`data:image/webp;base64,${'A'.repeat(MAX_AVATAR_DATA_URL_LENGTH)}`)).toBe(false);
    expect(isSafeAvatarDataUrl(undefined)).toBe(false);
  });
});
