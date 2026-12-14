import { describe, it, expect, afterAll } from 'vitest';
import { spawn, ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
// @ts-expect-error ws ships no type declarations; only used as the polyfill in this test
import WebSocket from 'ws';
import * as Y from 'yjs';
import { WebsocketProvider } from 'y-websocket';

describe('Sync server project rooms', () => {
  let serverProc: ChildProcess | null = null;
  let tmpDataDir = '';

  afterAll(() => {
    if (serverProc && !serverProc.killed) serverProc.kill();
    if (tmpDataDir && fs.existsSync(tmpDataDir)) fs.rmSync(tmpDataDir, { recursive: true, force: true });
  });

  it('isolates REST calls per room and lists projects with their meta', async () => {
    tmpDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hotaru-rooms-'));
    const port = String(15600 + Math.floor(Math.random() * 1000));
    serverProc = spawn(process.execPath, ['server/sync-server.js'], {
      cwd: process.cwd(),
      env: { ...process.env, PORT: port, HOST: '127.0.0.1', HOTARU_DATA_DIR: tmpDataDir },
      stdio: ['ignore', 'pipe', 'pipe']
    });
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Sync server startup timeout')), 10000);
      serverProc?.stdout?.on('data', (chunk) => {
        if (chunk.toString().includes('listening on')) {
          clearTimeout(timer);
          resolve();
        }
      });
    });
    const base = `http://127.0.0.1:${port}`;
    const post = (room: string, body: unknown) =>
      fetch(`${base}/api/milestones?room=${room}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      });

    const created = await post('hotaru-p-alpha', {
      title: 'Alpha task',
      startDate: '2026-01-01',
      endDate: '2026-01-05'
    });
    expect(created.status).toBe(201);
    await post('hotaru-p-beta', { title: 'Beta task', startDate: '2026-02-01', endDate: '2026-02-03' });

    const alpha = await (await fetch(`${base}/api/milestones?room=hotaru-p-alpha`)).json();
    const beta = await (await fetch(`${base}/api/milestones`, { headers: { 'X-Hotaru-Room': 'hotaru-p-beta' } })).json();
    const fallback = await (await fetch(`${base}/api/milestones`)).json();
    expect(alpha.milestones.map((m: any) => m.title)).toEqual(['Alpha task']);
    expect(beta.milestones.map((m: any) => m.title)).toEqual(['Beta task']);
    expect(fallback.milestones).toEqual([]);

    const bad = await fetch(`${base}/api/milestones?room=${encodeURIComponent('../x')}`);
    expect(bad.status).toBe(400);

    // A client stores the project meta in the room; the project list exposes it.
    const doc = new Y.Doc();
    const provider = new WebsocketProvider(`ws://127.0.0.1:${port}`, 'hotaru-p-alpha', doc, {
      WebSocketPolyfill: WebSocket as any
    });
    await new Promise<void>((resolve) => provider.once('sync', () => resolve()));
    doc.getMap('meta').set('name', 'Alpha Project');
    doc.getMap('meta').set('members', JSON.stringify([{ name: 'a' }, { name: 'b' }]));
    await new Promise((r) => setTimeout(r, 700));
    provider.destroy();

    const list = await (await fetch(`${base}/api/projects`)).json();
    const alphaEntry = list.projects.find((p: any) => p.room === 'hotaru-p-alpha');
    expect(alphaEntry).toMatchObject({ name: 'Alpha Project', memberCount: 2, milestoneCount: 1 });
    expect(list.projects.find((p: any) => p.room === 'hotaru-p-beta')?.name).toBe('hotaru-p-beta');
    expect(list.defaultRoom).toBe('hotaru-v3');
  }, 20000);
});
