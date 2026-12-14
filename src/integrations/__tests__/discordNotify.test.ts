import { describe, it, expect, afterAll } from 'vitest';
import http from 'node:http';
import { spawn, ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
// @ts-expect-error plain ESM module without type declarations
import { buildDiscordPayload, decideNotify, defaultDiscordConfig, isValidWebhookUrl, sanitizeText } from '../../../server/discord-notify.mjs';

describe('discord-notify helpers', () => {
  const milestone = { id: 'M1', title: 'Task', owner: 'a', startDate: '2026-01-01', endDate: '2026-01-02' };

  it('only accepts discord webhook URLs', () => {
    expect(isValidWebhookUrl('https://discord.com/api/webhooks/123456789/abc-DEF_1')).toBe(true);
    expect(isValidWebhookUrl('https://ptb.discord.com/api/v10/webhooks/1/x')).toBe(true);
    expect(isValidWebhookUrl('https://discord.com.evil.example/api/webhooks/1/x')).toBe(false);
    expect(isValidWebhookUrl('http://discord.com/api/webhooks/1/x')).toBe(false);
    expect(isValidWebhookUrl('https://example.com/hook')).toBe(false);
  });

  it('follows master switch, project defaults and per-task overrides', () => {
    const on = { ...defaultDiscordConfig(), enabled: true, webhookUrl: 'https://discord.com/api/webhooks/1/x' };
    expect(decideNotify(defaultDiscordConfig(), 'create', milestone).send).toBe(false);
    expect(decideNotify(on, 'create', milestone).send).toBe(true);
    expect(decideNotify(on, 'update', milestone)).toEqual({ send: false, reason: 'event_off' });
    expect(decideNotify(on, 'update', { ...milestone, discordNotify: { update: true } }).send).toBe(true);
    expect(decideNotify({ ...on, notifyUpdate: true }, 'update', { ...milestone, discordNotify: { update: false } })).toEqual({
      send: false,
      reason: 'task_off'
    });
    expect(decideNotify(on, 'blocker', { ...milestone, discordNotify: { blocker: true } }).send).toBe(true);
  });

  it('neutralises mentions and never allows pings', () => {
    expect(sanitizeText('hi @everyone and @here', 100)).not.toMatch(/@everyone|@here/);
    const payload = buildDiscordPayload('update', milestone, { changes: ['@everyone changed'], actor: 'Sarah' });
    expect(payload.allowed_mentions).toEqual({ parse: [] });
    expect(JSON.stringify(payload)).not.toContain('@everyone');
    expect(payload.embeds[0].footer.text).toContain('Sarah');
  });
});

describe('Discord notifications through the Sync server', () => {
  let serverProc: ChildProcess | null = null;
  let mock: http.Server | null = null;
  let tmpDataDir = '';

  afterAll(() => {
    serverProc?.kill();
    mock?.close();
    if (tmpDataDir) fs.rmSync(tmpDataDir, { recursive: true, force: true });
  });

  it('sends only what the project and task settings allow, merging rapid edits', async () => {
    const received: any[] = [];
    mock = http.createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (c) => chunks.push(c));
      req.on('end', () => {
        received.push(JSON.parse(Buffer.concat(chunks).toString('utf8')));
        res.writeHead(204);
        res.end();
      });
    });
    await new Promise<void>((resolve) => mock!.listen(0, '127.0.0.1', resolve));
    const mockPort = (mock.address() as any).port;
    const hook = `http://127.0.0.1:${mockPort}/hook`;

    tmpDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hotaru-discord-'));
    const port = String(17800 + Math.floor(Math.random() * 1000));
    serverProc = spawn(process.execPath, ['server/sync-server.js'], {
      cwd: process.cwd(),
      env: {
        ...process.env,
        PORT: port,
        HOST: '127.0.0.1',
        HOTARU_DATA_DIR: tmpDataDir,
        HOTARU_DISCORD_URL_PREFIX: `http://127.0.0.1:${mockPort}/`,
        HOTARU_DISCORD_COALESCE_MS: '150',
        HOTARU_DISCORD_MIN_INTERVAL_MS: '10'
      },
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
    const call = async (method: string, route: string, body?: unknown) => {
      const res = await fetch(`${base}${route}`, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body)
      });
      return { status: res.status, text: await res.text() };
    };
    const json = (r: { text: string }) => JSON.parse(r.text);
    const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

    const created = await call('POST', '/api/milestones', { title: 'Login page', startDate: '2026-03-01', endDate: '2026-03-05' });
    const id = json(created).milestone.id;

    // Off by default: nothing is sent and the URL is never echoed back.
    expect(json(await call('POST', '/api/discord/notify', { event: 'create', milestoneId: id })).queued).toBe(false);
    expect((await call('POST', '/api/discord/config', { enabled: true, webhookUrl: 'https://example.com/hook' })).status).toBe(400);
    expect((await call('POST', '/api/discord/config', { enabled: true })).status).toBe(400);
    const saved = await call('POST', '/api/discord/config', { enabled: true, webhookUrl: hook });
    expect(saved.status).toBe(200);
    expect(saved.text).not.toContain(hook);
    expect(json(saved)).toMatchObject({ enabled: true, webhookConfigured: true, notifyCreate: true, notifyUpdate: false });

    // create follows the project default
    expect(json(await call('POST', '/api/discord/notify', { event: 'create', milestoneId: id, actor: 'Sarah' })).queued).toBe(true);
    await wait(150);
    expect(received).toHaveLength(1);
    expect(received[0].embeds[0].title).toContain('태스크 등록');
    expect(received[0].embeds[0].footer.text).toContain('Sarah');

    // update is off until the task turns it on
    expect(json(await call('POST', '/api/discord/notify', { event: 'update', milestoneId: id, changes: ['종료일 변경'] }))).toMatchObject({
      queued: false,
      reason: 'event_off'
    });
    await call('POST', '/api/discord/task-setting', { milestoneId: id, update: 'on' });
    await call('POST', '/api/discord/notify', { event: 'update', milestoneId: id, changes: ['종료일 변경'] });
    await call('POST', '/api/discord/notify', { event: 'update', milestoneId: id, changes: ['담당자 변경', '종료일 변경'] });
    await wait(500);
    expect(received).toHaveLength(2);
    expect(received[1].embeds[0].description).toContain('종료일 변경');
    expect(received[1].embeds[0].description).toContain('담당자 변경');

    // blocker: task setting 'on' lets it through; 'off' blocks even when the project default is on
    await call('POST', '/api/blockers', { milestoneId: id, action: 'add', message: '서버 권한 필요 @everyone' });
    expect(json(await call('POST', '/api/discord/notify', { event: 'blocker', milestoneId: id })).reason).toBe('event_off');
    await call('POST', '/api/discord/task-setting', { milestoneId: id, blocker: 'on' });
    expect(json(await call('POST', '/api/discord/notify', { event: 'blocker', milestoneId: id })).queued).toBe(true);
    await wait(150);
    expect(received).toHaveLength(3);
    expect(received[2].embeds[0].description).toContain('서버 권한 필요');
    expect(JSON.stringify(received[2])).not.toContain('@everyone');
    await call('POST', '/api/discord/config', { notifyBlocker: true });
    await call('POST', '/api/discord/task-setting', { milestoneId: id, blocker: 'off' });
    expect(json(await call('POST', '/api/discord/notify', { event: 'blocker', milestoneId: id })).reason).toBe('task_off');
    // MCP-style forced send ignores the task setting but needs the master switch
    expect(json(await call('POST', '/api/discord/notify', { event: 'blocker', milestoneId: id, force: true, source: 'mcp' })).queued).toBe(true);
    await wait(150);
    expect(received).toHaveLength(4);
    expect(received[3].embeds[0].footer.text).toContain('AI 에이전트 요청');

    // 'follow' removes the override again
    const followed = json(await call('POST', '/api/discord/task-setting', { milestoneId: id, update: 'follow', blocker: 'follow' }));
    expect(followed.milestone.discordNotify).toEqual({});
  }, 30000);
});
