import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const targetDir = path.join(rootDir, 'cloudflare', 'src', 'shared');

const SHARED_FILES = [
  ['server/milestone-ydoc.mjs', 'milestone-ydoc.mjs'],
  ['server/discord-notify.mjs', 'discord-notify.mjs'],
  ['server/hotaru-core.mjs', 'hotaru-core.mjs']
];

const checkOnly = process.argv.includes('--check');

fs.mkdirSync(targetDir, { recursive: true });

let drifted = false;
for (const [srcRel, destName] of SHARED_FILES) {
  const srcPath = path.join(rootDir, srcRel);
  const destPath = path.join(targetDir, destName);
  const srcContent = fs.readFileSync(srcPath, 'utf8');
  if (checkOnly) {
    const destContent = fs.existsSync(destPath) ? fs.readFileSync(destPath, 'utf8') : null;
    if (destContent !== srcContent) {
      console.error(`[sync-cloudflare-shared] Drift detected: ${srcRel} -> cloudflare/src/shared/${destName}`);
      drifted = true;
    }
  } else {
    fs.writeFileSync(destPath, srcContent, 'utf8');
    console.log(`[sync-cloudflare-shared] Synced ${srcRel} -> cloudflare/src/shared/${destName}`);
  }
}

if (checkOnly && drifted) {
  console.error('Run "npm run cloudflare:sync-shared" to update cloudflare/src/shared/.');
  process.exit(1);
}
if (checkOnly) {
  console.log('[sync-cloudflare-shared] All shared files are in sync.');
}
