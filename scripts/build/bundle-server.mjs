import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..', '..');
const outServerDir = path.join(rootDir, 'src-tauri', 'resources', 'server');
const binariesDir = path.join(rootDir, 'src-tauri', 'binaries');

fs.mkdirSync(outServerDir, { recursive: true });
fs.mkdirSync(binariesDir, { recursive: true });

const commonBuildOptions = {
  bundle: true,
  platform: 'node',
  target: 'node20',
  format: 'cjs',
  minify: true,
  sourcemap: false,
  define: {
    'import.meta.url': '"file:///bundled.cjs"'
  },
  logLevel: 'info'
};

await build({
  ...commonBuildOptions,
  entryPoints: [path.join(rootDir, 'server', 'sync-server.js')],
  outfile: path.join(outServerDir, 'sync-server.cjs')
});

await build({
  ...commonBuildOptions,
  entryPoints: [path.join(rootDir, 'mcp', 'horizon-mcp-server.mjs')],
  outfile: path.join(outServerDir, 'horizon-mcp-server.cjs')
});

if (process.platform === 'win32') {
  const targetTriple = 'x86_64-pc-windows-msvc';
  const sidecarDest = path.join(binariesDir, `hotaru-node-${targetTriple}.exe`);
  fs.copyFileSync(process.execPath, sidecarDest);
  console.log(`[bundle-server] Copied Node runtime to ${sidecarDest}`);
}

console.log('[bundle-server] Sync & MCP server bundles generated successfully.');
