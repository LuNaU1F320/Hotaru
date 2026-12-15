import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..', '..');
const outServerDir = path.join(rootDir, 'src-tauri', 'resources', 'server');
const outCloudflareDir = path.join(rootDir, 'src-tauri', 'resources', 'cloudflare');
const binariesDir = path.join(rootDir, 'src-tauri', 'binaries');

fs.mkdirSync(outServerDir, { recursive: true });
fs.mkdirSync(outCloudflareDir, { recursive: true });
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
  entryPoints: [path.join(rootDir, 'mcp', 'hotaru-mcp-server.mjs')],
  outfile: path.join(outServerDir, 'hotaru-mcp-server.cjs')
});

// MCP configs written before the Hotaru rename point at this file name; ship a copy so they keep working.
fs.copyFileSync(
  path.join(outServerDir, 'hotaru-mcp-server.cjs'),
  path.join(outServerDir, 'horizon-mcp-server.cjs')
);

// Bundle the Cloudflare Worker as a single self-contained ESM module for Tauri one-click deploy.
await build({
  entryPoints: [path.join(rootDir, 'cloudflare', 'src', 'index.js')],
  outfile: path.join(outCloudflareDir, 'worker.mjs'),
  bundle: true,
  platform: 'browser',
  target: 'es2022',
  format: 'esm',
  conditions: ['workerd', 'worker', 'browser'],
  external: ['cloudflare:workers'],
  minify: true,
  sourcemap: false,
  logLevel: 'info'
});

if (process.platform === 'win32') {
  const targetTriple = 'x86_64-pc-windows-msvc';
  const sidecarDest = path.join(binariesDir, `hotaru-node-${targetTriple}.exe`);
  fs.copyFileSync(process.execPath, sidecarDest);
  console.log(`[bundle-server] Copied Node runtime to ${sidecarDest}`);
}

console.log('[bundle-server] Sync & MCP server bundles generated successfully.');
