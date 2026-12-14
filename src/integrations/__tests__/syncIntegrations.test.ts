import { describe, it, expect, afterAll } from 'vitest';
import { spawn, ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

describe('Sync server integration config per room', () => {
  let serverProc: ChildProcess | null = null;
  let tmpDataDir = '';

  afterAll(() => {
    if (serverProc && !serverProc.killed) serverProc.kill();
    if (tmpDataDir && fs.existsSync(tmpDataDir)) fs.rmSync(tmpDataDir, { recursive: true, force: true });
  });

  it('shares tokens but keeps repository and Notion database per project', async () => {
    tmpDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hotaru-integ-'));
    const port = String(16600 + Math.floor(Math.random() * 1000));
    const env: NodeJS.ProcessEnv = { ...process.env, PORT: port, HOST: '127.0.0.1', HOTARU_DATA_DIR: tmpDataDir };
    delete env.GITHUB_REPO;
    delete env.GITHUB_TOKEN;
    delete env.NOTION_TOKEN;
    delete env.NOTION_DATABASE_ID;
    serverProc = spawn(process.execPath, ['server/sync-server.js'], { cwd: process.cwd(), env, stdio: ['ignore', 'pipe', 'pipe'] });
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Sync server startup timeout')), 10000);
      serverProc?.stdout?.on('data', chunk => {
        if (chunk.toString().includes('listening on')) {
          clearTimeout(timer);
          resolve();
        }
      });
    });
    const base = `http://127.0.0.1:${port}`;
    const save = (room: string, body: unknown) =>
      fetch(`${base}/api/integrations/config`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Hotaru-Room': room },
        body: JSON.stringify(body)
      });
    const status = async (room: string) =>
      (await fetch(`${base}/api/integrations/status`, { headers: { 'X-Hotaru-Room': room } })).json();

    await save('hotaru-p-a', { github: { token: 'tok', repo: 'me/a' }, notion: { token: 'nt', databaseId: 'db-a' } });
    await save('hotaru-p-b', { github: { token: 'tok', repo: 'me/b' }, notion: { token: 'nt', databaseId: '' } });

    const a = await status('hotaru-p-a');
    const b = await status('hotaru-p-b');
    const fresh = await status('hotaru-p-c');
    expect(a.githubRepo).toBe('me/a');
    expect(a.notionConfigured).toBe(true);
    expect(b.githubRepo).toBe('me/b');
    expect(b.notionConfigured).toBe(false);
    expect(fresh.githubRepo).toBe('');
    expect(fresh.githubConfigured).toBe(false);
  }, 20000);
});
