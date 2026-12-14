export const AVATAR_SIZE_PX = 96;
/** Upper bound for an avatar data URL accepted from a remote peer (awareness is untrusted input). */
export const MAX_AVATAR_DATA_URL_LENGTH = 24_000;

const SAFE_AVATAR_PATTERN = /^data:image\/(webp|png|jpeg);base64,[A-Za-z0-9+/=]+$/;

export function isSafeAvatarDataUrl(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length <= MAX_AVATAR_DATA_URL_LENGTH &&
    SAFE_AVATAR_PATTERN.test(value)
  );
}

/** Center-crops the image to a square and re-encodes it as a small WebP (JPEG where WebP is unsupported). */
export async function fileToAvatarDataUrl(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('이미지 파일만 사용할 수 있습니다.');
  }
  const bitmap = await createImageBitmap(file);
  try {
    const canvas = document.createElement('canvas');
    canvas.width = AVATAR_SIZE_PX;
    canvas.height = AVATAR_SIZE_PX;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('이미지를 처리할 수 없습니다.');
    const side = Math.min(bitmap.width, bitmap.height);
    const sx = (bitmap.width - side) / 2;
    const sy = (bitmap.height - side) / 2;
    ctx.drawImage(bitmap, sx, sy, side, side, 0, 0, AVATAR_SIZE_PX, AVATAR_SIZE_PX);

    for (const quality of [0.8, 0.6, 0.4]) {
      let dataUrl = canvas.toDataURL('image/webp', quality);
      if (!dataUrl.startsWith('data:image/webp')) {
        dataUrl = canvas.toDataURL('image/jpeg', quality);
      }
      if (isSafeAvatarDataUrl(dataUrl)) return dataUrl;
    }
    throw new Error('이미지가 너무 큽니다. 다른 이미지를 선택해 주세요.');
  } finally {
    bitmap.close();
  }
}
