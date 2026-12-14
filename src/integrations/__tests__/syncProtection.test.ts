import { describe, it, expect, afterAll } from 'vitest';
import { spawn, ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

async function startServer(env: Record<string, string>): Promise<{ proc: ChildProcess; base: string; dir: string }> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hotaru-protect-'));
  const port = String(16700 + Math.floor(Math.random() * 1000));
  const proc = spawn(process.execPath, ['server/sync-server.js'], {
    cwd: process.cwd(),
    env: { ...process.env, PORT: port, HOST: '127.0.0.1', HOTARU_DATA_DIR: dir, ...env },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Sync server startup timeout')), 10000);
    proc.stdout?.on('data', (chunk) => {
      if (chunk.toString().includes('listening on')) {
        clearTimeout(timer);
        resolve();
      }
    });
  });
  return { proc, base: `http://127.0.0.1:${port}`, dir };
}

describe('Sync server exposure protection', () => {
  const started: { proc: ChildProcess; dir: string }[] = [];
  afterAll(() => {
    for (const s of started) {
      s.proc.kill();
      fs.rmSync(s.dir, { recursive: true, force: true });
    }
  });

  it('lets the app send the room header through a browser preflight', async () => {
    const s = await startServer({ SYNC_API_TOKEN: '' });
    started.push(s);
    const res = await fetch(`${s.base}/api/discord/config`, {
      method: 'OPTIONS',
      headers: { Origin: 'http://localhost:5173', 'Access-Control-Request-Headers': 'x-hotaru-room' }
    });
    expect(res.headers.get('access-control-allow-headers')?.toLowerCase()).toContain('x-hotaru-room');
  }, 20000);

  it('refuses tunnelled requests when no token is configured', async () => {
    const s = await startServer({ SYNC_API_TOKEN: '' });
    started.push(s);
    expect((await fetch(`${s.base}/api/projects`)).status).toBe(200);
    const tunnelled = await fetch(`${s.base}/api/projects`, { headers: { 'cf-connecting-ip': '203.0.113.9' } });
    expect(tunnelled.status).toBe(401);
  }, 20000);

  it('rate limits repeated authentication failures per client', async () => {
    const s = await startServer({ SYNC_API_TOKEN: 'a'.repeat(40) });
    started.push(s);
    const attempt = (ip: string, token = 'wrong') =>
      fetch(`${s.base}/api/projects`, { headers: { Authorization: `Bearer ${token}`, 'cf-connecting-ip': ip } });
    let last = 0;
    for (let i = 0; i < 25; i++) last = (await attempt('203.0.113.1')).status;
    expect(last).toBe(429);
    expect((await attempt('203.0.113.1', 'a'.repeat(40))).status).toBe(429);
    expect((await attempt('203.0.113.2', 'a'.repeat(40))).status).toBe(200);
  }, 20000);
});
