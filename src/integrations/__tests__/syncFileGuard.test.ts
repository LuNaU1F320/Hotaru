import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { computeGanttContentHash } from '../../services/ganttFile';

function getFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      srv.close(() => resolve(port));
    });
    srv.on('error', reject);
  });
}

async function waitForHealth(baseUrl: string, timeoutMs = 8000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${baseUrl}/api/health`);
      if (res.ok) return;
    } catch {}
    await new Promise(r => setTimeout(r, 100));
  }
  throw new Error('Sync server failed to become healthy in time');
}

describe('Sync server room replace and .gantt file-link warnings', () => {
  let proc: ChildProcess | null = null;
  let dataDir = '';
  let baseUrl = '';
  const token = 'test-token-0123456789abcdef0123456789abcdef';

  beforeAll(async () => {
    dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hotaru-file-guard-'));
    const port = await getFreePort();
    baseUrl = `http://127.0.0.1:${port}`;
    proc = spawn(process.execPath, [path.resolve(process.cwd(), 'server/sync-server.js')], {
      env: {
        ...process.env,
        PORT: String(port),
        HOST: '127.0.0.1',
        HOTARU_DATA_DIR: dataDir,
        SYNC_API_TOKEN: token
      },
      stdio: 'ignore'
    });
    await waitForHealth(baseUrl);
  }, 15000);

  afterAll(async () => {
    if (proc) {
      proc.kill();
      await new Promise(r => setTimeout(r, 200));
    }
    try {
      fs.rmSync(dataDir, { recursive: true, force: true });
    } catch {}
  });

  it('replaces a room cleanly with a fresh epoch and detects external .gantt changes & disconnect', async () => {
    const room = 'hotaru-p-guardtest';
    const ganttPath = path.join(dataDir, 'roadmap.gantt');
    const headers = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
      'X-Hotaru-Room': room
    };

    // 1. Seed initial old room (1 milestone with old ID P3 and ganttOrder 1)
    const oldGantt = JSON.stringify({ name: 'GuardProj', milestones: [{ id: 'P3', title: 'Old', owner: 'A', status: 'on_track', startDate: '2026-12-01', endDate: '2026-12-05', isDiamond: false, predecessors: [], subtasks: [], blockers: [], ganttOrder: 1 }] }, null, 2);
    fs.writeFileSync(ganttPath, oldGantt, 'utf8');

    const replace1 = await fetch(`${baseUrl}/api/room/replace`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        milestones: JSON.parse(oldGantt).milestones,
        meta: { name: 'GuardProj' },
        ganttFileLink: {
          ganttPath,
          contentHash: computeGanttContentHash(oldGantt),
          syncedAt: '2026-12-28T08:00:00.000Z'
        }
      })
    });
    expect(replace1.ok).toBe(true);
    const r1 = await replace1.json();
    expect(r1.milestoneCount).toBe(1);
    expect(typeof r1.roomEpoch).toBe('string');

    // Status should be synced
    const st1 = await (await fetch(`${baseUrl}/api/room/file-link`, { headers })).json();
    expect(st1.status).toBe('synced');
    expect(st1.warning).toBeNull();

    // 2. Simulate git pull modifying .gantt externally (renamed P3 -> A002, added A003, ganttOrder 1000/2000)
    const newGantt = JSON.stringify({
      name: 'GuardProj',
      milestones: [
        { id: 'A002', title: 'Renamed', owner: 'A', status: 'on_track', startDate: '2026-12-01', endDate: '2026-12-05', isDiamond: false, predecessors: [], subtasks: [], blockers: [], ganttOrder: 1000 },
        { id: 'A003', title: 'New', owner: 'A', status: 'on_track', startDate: '2026-12-06', endDate: '2026-12-10', isDiamond: false, predecessors: ['A002'], subtasks: [], blockers: [], ganttOrder: 2000 }
      ]
    }, null, 2);
    fs.writeFileSync(ganttPath, newGantt, 'utf8');

    // Server & MCP inspection must warn about file_modified
    const st2 = await (await fetch(`${baseUrl}/api/room/file-link`, { headers })).json();
    expect(st2.status).toBe('file_modified');
    expect(st2.fileMilestoneCount).toBe(2);
    expect(st2.serverMilestoneCount).toBe(1);
    expect(st2.warning).toContain('외부에서 변경');

    // 3. Replace room with new .gantt content -> old P3 must not linger, epoch must change
    const replace2 = await fetch(`${baseUrl}/api/room/replace`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        milestones: JSON.parse(newGantt).milestones,
        meta: { name: 'GuardProj' },
        ganttFileLink: {
          ganttPath,
          contentHash: computeGanttContentHash(newGantt),
          syncedAt: '2026-12-28T09:00:00.000Z'
        }
      })
    });
    const r2 = await replace2.json();
    expect(r2.roomEpoch).not.toBe(r1.roomEpoch);
    expect(r2.milestoneCount).toBe(2);

    const listed = await (await fetch(`${baseUrl}/api/milestones`, { headers })).json();
    expect(listed.milestones.map((m: { id: string }) => m.id)).toEqual(['A002', 'A003']);

    // 4. App disconnects from local server -> file-link reports disconnected warning
    await fetch(`${baseUrl}/api/room/file-link`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ ganttPath, appConnected: false })
    });
    const st3 = await (await fetch(`${baseUrl}/api/room/file-link`, { headers })).json();
    expect(st3.status).toBe('disconnected');
    expect(st3.warning).toContain('연결이 끊긴 상태');
  });
});
