import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const nsisDir = path.resolve(__dirname, '..', '..', 'src-tauri', 'nsis');
fs.mkdirSync(nsisDir, { recursive: true });

function writeBmp24(filePath, width, height, pixelFn) {
  const rowSize = Math.floor((24 * width + 31) / 32) * 4;
  const pixelDataSize = rowSize * height;
  const fileSize = 54 + pixelDataSize;
  const buf = Buffer.alloc(fileSize);

  buf.write('BM', 0, 2, 'ascii');
  buf.writeUInt32LE(fileSize, 2);
  buf.writeUInt32LE(54, 10);

  buf.writeUInt32LE(40, 14);
  buf.writeInt32LE(width, 18);
  buf.writeInt32LE(height, 22);
  buf.writeUInt16LE(1, 26);
  buf.writeUInt16LE(24, 28);
  buf.writeUInt32LE(0, 30);
  buf.writeUInt32LE(pixelDataSize, 34);
  buf.writeInt32LE(2835, 38);
  buf.writeInt32LE(2835, 42);

  for (let y = 0; y < height; y++) {
    const bmpRow = height - 1 - y;
    const rowOffset = 54 + bmpRow * rowSize;
    for (let x = 0; x < width; x++) {
      const [r, g, b] = pixelFn(x, y, width, height);
      const offset = rowOffset + x * 3;
      buf[offset] = Math.max(0, Math.min(255, Math.round(b)));
      buf[offset + 1] = Math.max(0, Math.min(255, Math.round(g)));
      buf[offset + 2] = Math.max(0, Math.min(255, Math.round(r)));
    }
  }

  fs.writeFileSync(filePath, buf);
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

writeBmp24(path.join(nsisDir, 'header.bmp'), 150, 57, (x, y, w, h) => {
  const t = x / w;
  if (y >= h - 3) {
    return [79, 70, 229];
  }
  const r = lerp(248, 224, t);
  const g = lerp(250, 231, t);
  const b = lerp(252, 255, t);
  const dx = x - 126;
  const dy = y - 27;
  const dist = Math.sqrt(dx * dx + dy * dy);
  if (dist < 14) {
    const glow = Math.max(0, 1 - dist / 14);
    return [lerp(r, 99, glow), lerp(g, 102, glow), lerp(b, 241, glow)];
  }
  return [r, g, b];
});

writeBmp24(path.join(nsisDir, 'sidebar.bmp'), 164, 314, (x, y, w, h) => {
  const ty = y / h;
  const tx = x / w;
  let r = lerp(30, 49, ty);
  let g = lerp(27, 46, ty);
  let b = lerp(75, 129, ty);

  const dx = x - 82;
  const dy = y - 120;
  const dist = Math.sqrt(dx * dx + dy * dy);
  if (dist < 46) {
    const glow = Math.pow(Math.max(0, 1 - dist / 46), 1.6);
    r = lerp(r, 129, glow * 0.85);
    g = lerp(g, 140, glow * 0.85);
    b = lerp(b, 248, glow * 0.85);
  }
  if (dist < 12) {
    const core = Math.max(0, 1 - dist / 12);
    r = lerp(r, 253, core);
    g = lerp(g, 224, core);
    b = lerp(b, 71, core);
  }
  if (x >= w - 2) {
    return [99, 102, 241];
  }
  if (tx > 0.98) {
    return [79, 70, 229];
  }
  return [r, g, b];
});

console.log('[generate-nsis-assets] Created src-tauri/nsis/header.bmp and sidebar.bmp');
