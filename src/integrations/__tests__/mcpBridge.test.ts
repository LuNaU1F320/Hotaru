import { describe, it, expect, afterAll } from 'vitest';
import { spawn, ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import * as Y from 'yjs';

describe('Sync Server & Dual-Transport MCP E2E', () => {
  let serverProc: ChildProcess | null = null;
  let tmpDataDir = '';

  afterAll(() => {
    if (serverProc && !serverProc.killed) {
      serverProc.kill();
    }
    if (tmpDataDir && fs.existsSync(tmpDataDir)) {
      fs.rmSync(tmpDataDir, { recursive: true, force: true });
    }
  });

  it('supports create_milestone -> simulate_schedule_shift -> update_milestone(autoCascade) -> get_project_briefing over Stdio & Streamable HTTP', async () => {
    tmpDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hotaru-mcp-e2e-'));
    const port = String(14500 + Math.floor(Math.random() * 1000));

    serverProc = spawn(process.execPath, ['server/sync-server.js'], {
      cwd: process.cwd(),
      env: {
        ...process.env,
        PORT: port,
        HOST: '127.0.0.1',
        HOTARU_DATA_DIR: tmpDataDir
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
      serverProc?.stderr?.on('data', (chunk) => {
        const msg = chunk.toString();
        if (msg.trim()) console.error('[sync-server stderr]', msg);
      });
    });

    // 1. Stdio MCP Client
    const stdioTransport = new StdioClientTransport({
      command: process.execPath,
      args: ['mcp/hotaru-mcp-server.mjs'],
      cwd: process.cwd(),
      env: {
        ...process.env,
        HOTARU_SERVER_URL: `http://127.0.0.1:${port}`
      }
    });
    const stdioClient = new Client({ name: 'vitest-stdio', version: '1.0.0' });
    await stdioClient.connect(stdioTransport);

    const tools = await stdioClient.listTools();
    expect(tools.tools).toHaveLength(19);
    expect(tools.tools.map((t) => t.name)).toEqual(
      expect.arrayContaining([
        'list_projects',
        'list_dividers',
        'manage_dividers',
        'rename_milestone',
        'delete_milestone',
        'send_discord_notification',
        'set_task_notification'
      ])
    );

    // Verify timeline divider CRUD over Stdio MCP
    const divAdd: any = await stdioClient.callTool({
      name: 'manage_dividers',
      arguments: { action: 'add', preset: 'prototype', date: '2026-11-10' }
    });
    expect(divAdd.isError).toBeFalsy();
    const divList: any = await stdioClient.callTool({ name: 'list_dividers', arguments: {} });
    expect(divList.content[0].text).toContain('프로토타입');
    expect(divList.content[0].text).toContain('2026-11-10');
    await stdioClient.callTool({
      name: 'manage_dividers',
      arguments: { action: 'delete', dividerId: 'div-prototype' }
    });

    const projectsRes: any = await stdioClient.callTool({ name: 'list_projects', arguments: {} });
    expect(projectsRes.isError).toBeFalsy();

    // Verify optional room parameter isolates reads/writes to another project room
    await stdioClient.callTool({
      name: 'create_milestone',
      arguments: {
        room: 'hotaru-p-isolated',
        id: 'ISO1',
        title: '격리 방 태스크',
        owner: 'Tester',
        startDate: '2026-11-01',
        endDate: '2026-11-03'
      }
    });
    const isolatedList: any = await stdioClient.callTool({
      name: 'list_milestones',
      arguments: { room: 'hotaru-p-isolated' }
    });
    expect(isolatedList.content[0].text).toContain('격리 방 태스크');

    await stdioClient.callTool({
      name: 'create_milestone',
      arguments: {
        id: 'M1',
        title: '기획 확정',
        owner: 'PM',
        startDate: '2026-11-01',
        endDate: '2026-11-05'
      }
    });
    fs.writeFileSync(path.join(tmpDataDir, 'plan.md'), '# 계획\n- [x] 완료\n', 'utf8');
    const linked: any = await stdioClient.callTool({
      name: 'link_plan_doc',
      arguments: { milestoneId: 'M1', repoRoot: tmpDataDir, path: 'plan.md' }
    });
    expect(linked.isError, JSON.stringify(linked.content)).toBeFalsy();
    const linkedMilestones = await fetch(`http://127.0.0.1:${port}/api/milestones`).then(r => r.json());
    expect(linkedMilestones.milestones.find((m: any) => m.id === 'M1').planDocs[0]).toMatchObject({ path: 'plan.md', shareBody: false });
    await new Promise(resolve => setTimeout(resolve, 500));
    const docDefault = new Y.Doc();
    Y.applyUpdate(docDefault, fs.readFileSync(path.join(tmpDataDir, 'hotaru-v3.bin')));
    expect(docDefault.getMap<any>('planDocs').get('M1|plan.md')).toBeUndefined();
    docDefault.destroy();

    const linkedShared: any = await stdioClient.callTool({
      name: 'link_plan_doc',
      arguments: { milestoneId: 'M1', repoRoot: tmpDataDir, path: 'plan.md', shareBody: true }
    });
    expect(linkedShared.isError, JSON.stringify(linkedShared.content)).toBeFalsy();
    const sharedMilestones = await fetch(`http://127.0.0.1:${port}/api/milestones`).then(r => r.json());
    expect(sharedMilestones.milestones.find((m: any) => m.id === 'M1').planDocs[0]).toMatchObject({ path: 'plan.md', shareBody: true });
    await new Promise(resolve => setTimeout(resolve, 500));
    const doc = new Y.Doc();
    Y.applyUpdate(doc, fs.readFileSync(path.join(tmpDataDir, 'hotaru-v3.bin')));
    expect(doc.getMap<any>('planDocs').get('M1|plan.md')?.body).toBe('# 계획\n- [x] 완료\n');
    doc.destroy();
    await stdioClient.callTool({
      name: 'create_milestone',
      arguments: {
        id: 'M2',
        title: '개발 착수',
        owner: 'Dev',
        startDate: '2026-11-06',
        endDate: '2026-11-10',
        predecessors: ['M1']
      }
    });

    const simRes: any = await stdioClient.callTool({
      name: 'simulate_schedule_shift',
      arguments: { milestoneId: 'M1', deltaDays: 3, mode: 'move' }
    });
    expect(simRes.content[0].text).toContain('후행 1개 마일스톤 영향');

    const updRes: any = await stdioClient.callTool({
      name: 'update_milestone',
      arguments: {
        milestoneId: 'M1',
        startDate: '2026-11-04',
        endDate: '2026-11-08',
        autoCascade: true
      }
    });
    expect(updRes.content[0].text).toContain('연쇄 조정 1건');

    const briefRes: any = await stdioClient.callTool({
      name: 'get_project_briefing',
      arguments: { format: 'markdown' }
    });
    expect(briefRes.content[0].text).toContain('2026-11-13');

    const multiUpd: any = await stdioClient.callTool({
      name: 'update_milestone',
      arguments: { milestoneId: 'M2', owners: ['Dev', 'QA'] }
    });
    expect(multiUpd.isError).toBeFalsy();
    const filteredBySecond: any = await stdioClient.callTool({
      name: 'list_milestones',
      arguments: { owner: 'QA' }
    });
    expect(filteredBySecond.content[0].text).toContain('M2');

    const cycleRes: any = await stdioClient.callTool({
      name: 'update_milestone',
      arguments: { milestoneId: 'M1', predecessors: ['M2'] }
    });
    expect(cycleRes.isError).toBe(true);
    expect(cycleRes.content[0].text).toContain('순환');

    // Kanban stage round trip
    const stageCreate: any = await stdioClient.callTool({
      name: 'create_milestone',
      arguments: {
        id: 'M3',
        title: '디자인 검토',
        owner: 'Design',
        startDate: '2026-11-20',
        endDate: '2026-11-22',
        stage: 'review'
      }
    });
    expect(stageCreate.isError).toBeFalsy();
    expect(stageCreate.content[0].text).toContain('"stage": "review"');

    const stageUpdate: any = await stdioClient.callTool({
      name: 'update_milestone',
      arguments: { milestoneId: 'M2', stage: 'done' }
    });
    expect(stageUpdate.isError).toBeFalsy();

    const byStage: any = await stdioClient.callTool({
      name: 'list_milestones',
      arguments: { stage: 'review' }
    });
    expect(byStage.content[0].text).toContain('조회된 마일스톤 1개');
    expect(byStage.content[0].text).toContain('"id": "M3"');

    const badStage: any = await stdioClient.callTool({
      name: 'update_milestone',
      arguments: { milestoneId: 'M2', stage: 'blocked' }
    });
    expect(badStage.isError).toBe(true);

    const restBad = await fetch(`http://127.0.0.1:${port}/api/milestones/M2`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ stage: 'blocked' })
    });
    expect(restBad.status).toBe(400);

    const restList = await fetch(`http://127.0.0.1:${port}/api/milestones`).then(r => r.json());
    expect(restList.milestones.find((m: any) => m.id === 'M2').stage).toBe('done');

    // Task phase (prototype/alpha/beta/release) & Gantt row reorder round trip
    const phaseCreate: any = await stdioClient.callTool({
      name: 'update_milestone',
      arguments: { milestoneId: 'M1', phase: 'prototype' }
    });
    expect(phaseCreate.isError).toBeFalsy();

    const phaseUpdate: any = await stdioClient.callTool({
      name: 'update_milestone',
      arguments: { milestoneId: 'M2', phase: 'alpha' }
    });
    expect(phaseUpdate.isError).toBeFalsy();

    const byPhase: any = await stdioClient.callTool({
      name: 'list_milestones',
      arguments: { phase: 'prototype' }
    });
    expect(byPhase.content[0].text).toContain('조회된 마일스톤 1개');
    expect(byPhase.content[0].text).toContain('"id": "M1"');

    const unassignedPhase: any = await stdioClient.callTool({
      name: 'list_milestones',
      arguments: { phase: 'unassigned' }
    });
    expect(unassignedPhase.content[0].text).toContain('조회된 마일스톤 1개');
    expect(unassignedPhase.content[0].text).toContain('"id": "M3"');

    const badPhase = await fetch(`http://127.0.0.1:${port}/api/milestones/M2`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phase: 'gamma' })
    });
    expect(badPhase.status).toBe(400);

    const reorderDelta: any = await stdioClient.callTool({
      name: 'reorder_milestones',
      arguments: { milestoneId: 'M3', deltaRows: -2 }
    });
    expect(reorderDelta.isError).toBeFalsy();
    expect(reorderDelta.content[0].text).toContain('M3 → M1 → M2');

    const afterDeltaRest = await fetch(`http://127.0.0.1:${port}/api/milestones`).then(r => r.json());
    expect(afterDeltaRest.milestones.map((m: any) => m.id)).toEqual(['M3', 'M1', 'M2']);

    // Linked GitHub issues: paths that need no GitHub request
    const unlinkMissing: any = await stdioClient.callTool({
      name: 'manage_github_issue_links',
      arguments: { milestoneId: 'M1', action: 'unlink', issue: 'example-org/example-repo#7' }
    });
    expect(unlinkMissing.isError).toBe(true);
    expect(unlinkMissing.content[0].text).toContain('연결되어 있지 않습니다');

    const linkWithoutIssue: any = await stdioClient.callTool({
      name: 'manage_github_issue_links',
      arguments: { milestoneId: 'M1', action: 'link' }
    });
    expect(linkWithoutIssue.isError).toBe(true);

    const refreshEmpty: any = await stdioClient.callTool({
      name: 'manage_github_issue_links',
      arguments: { milestoneId: 'M1', action: 'refresh' }
    });
    expect(refreshEmpty.isError).toBeFalsy();

    await stdioClient.close();

    // 2. Streamable HTTP MCP Client (/mcp)
    const httpTransport = new StreamableHTTPClientTransport(
      new URL(`http://127.0.0.1:${port}/mcp`)
    );
    const httpClient = new Client({ name: 'vitest-http', version: '1.0.0' });
    await httpClient.connect(httpTransport);

    const httpTools = await httpClient.listTools();
    expect(httpTools.tools).toHaveLength(19);

    const reorderFull: any = await httpClient.callTool({
      name: 'reorder_milestones',
      arguments: { orderedIds: ['M2', 'M3', 'M1'] }
    });
    expect(reorderFull.isError).toBeFalsy();
    expect(reorderFull.content[0].text).toContain('M2 → M3 → M1');

    const reorderNoop: any = await httpClient.callTool({
      name: 'reorder_milestones',
      arguments: { orderedIds: ['M2', 'M3', 'M1'] }
    });
    expect(reorderNoop.isError).toBeFalsy();
    expect(reorderNoop.content[0].text).toContain('변경 사항이 없습니다');

    const reorderMixed: any = await httpClient.callTool({
      name: 'reorder_milestones',
      arguments: { milestoneId: 'M1', orderedIds: ['M2', 'M3', 'M1'] }
    });
    expect(reorderMixed.isError).toBe(true);

    const clearPhase: any = await httpClient.callTool({
      name: 'update_milestone',
      arguments: { milestoneId: 'M2', phase: null }
    });
    expect(clearPhase.isError).toBeFalsy();
    const afterClearRest = await fetch(`http://127.0.0.1:${port}/api/milestones`).then(r => r.json());
    expect(afterClearRest.milestones.map((m: any) => m.id)).toEqual(['M2', 'M3', 'M1']);
    expect(afterClearRest.milestones.find((m: any) => m.id === 'M2').phase).toBeUndefined();

    const listRes: any = await httpClient.callTool({
      name: 'list_milestones',
      arguments: {}
    });
    expect(listRes.content[0].text).toContain('2026-11-13');

    const unlinked: any = await httpClient.callTool({
      name: 'link_plan_doc',
      arguments: { milestoneId: 'M1', action: 'remove', path: 'plan.md' }
    });
    expect(unlinked.isError).toBeFalsy();
    const afterUnlink = await fetch(`http://127.0.0.1:${port}/api/milestones`).then(r => r.json());
    expect(afterUnlink.milestones.find((m: any) => m.id === 'M1').planDocs ?? []).toEqual([]);
    await new Promise(resolve => setTimeout(resolve, 500));
    const afterDoc = new Y.Doc();
    Y.applyUpdate(afterDoc, fs.readFileSync(path.join(tmpDataDir, 'hotaru-v3.bin')));
    expect(afterDoc.getMap('planDocs').has('M1|plan.md')).toBe(false);
    afterDoc.destroy();

    // rename_milestone & delete_milestone E2E (including predecessor updates, planDocs migration/cleanup, and validation)
    const patchIdGuard = await fetch(`http://127.0.0.1:${port}/api/milestones/M1`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: 'M1-BAD' })
    });
    expect(patchIdGuard.status).toBe(400);

    await httpClient.callTool({
      name: 'link_plan_doc',
      arguments: { milestoneId: 'M1', repoRoot: tmpDataDir, path: 'plan.md', shareBody: true }
    });

    const dupRename: any = await httpClient.callTool({
      name: 'rename_milestone',
      arguments: { milestoneId: 'M1', newId: 'M2' }
    });
    expect(dupRename.isError).toBe(true);

    const badCharRename: any = await httpClient.callTool({
      name: 'rename_milestone',
      arguments: { milestoneId: 'M1', newId: 'M 1/bad' }
    });
    expect(badCharRename.isError).toBe(true);

    const renameRes: any = await httpClient.callTool({
      name: 'rename_milestone',
      arguments: { milestoneId: 'M1', newId: 'P1' }
    });
    expect(renameRes.isError, JSON.stringify(renameRes.content)).toBeFalsy();
    expect(renameRes.content[0].text).toContain('[M1] → [P1]');
    expect(renameRes.content[0].text).toContain('선행 참조 1건');
    expect(renameRes.content[0].text).toContain('계획 문서 스냅샷 1건');

    const afterRename = await fetch(`http://127.0.0.1:${port}/api/milestones`).then(r => r.json());
    expect(afterRename.milestones.some((m: any) => m.id === 'M1')).toBe(false);
    expect(afterRename.milestones.some((m: any) => m.id === 'P1')).toBe(true);
    expect(afterRename.milestones.find((m: any) => m.id === 'M2').predecessors).toEqual(['P1']);

    await new Promise(resolve => setTimeout(resolve, 400));
    const renamedDoc = new Y.Doc();
    Y.applyUpdate(renamedDoc, fs.readFileSync(path.join(tmpDataDir, 'hotaru-v3.bin')));
    expect(renamedDoc.getMap('planDocs').has('M1|plan.md')).toBe(false);
    expect(renamedDoc.getMap<any>('planDocs').get('P1|plan.md')?.body).toBe('# 계획\n- [x] 완료\n');
    renamedDoc.destroy();

    const deleteMissing: any = await httpClient.callTool({
      name: 'delete_milestone',
      arguments: { milestoneId: 'NOPE' }
    });
    expect(deleteMissing.isError).toBe(true);

    const deleteRes: any = await httpClient.callTool({
      name: 'delete_milestone',
      arguments: { milestoneId: 'P1' }
    });
    expect(deleteRes.isError, JSON.stringify(deleteRes.content)).toBeFalsy();
    expect(deleteRes.content[0].text).toContain('남은 마일스톤 2개');
    expect(deleteRes.content[0].text).toContain('선행 참조 정리 1건');
    expect(deleteRes.content[0].text).toContain('계획 문서 스냅샷 삭제 1건');

    const afterDelete = await fetch(`http://127.0.0.1:${port}/api/milestones`).then(r => r.json());
    expect(afterDelete.milestones.map((m: any) => m.id)).toEqual(['M2', 'M3']);
    expect(afterDelete.milestones.find((m: any) => m.id === 'M2').predecessors).toEqual([]);

    await new Promise(resolve => setTimeout(resolve, 400));
    const deletedDoc = new Y.Doc();
    Y.applyUpdate(deletedDoc, fs.readFileSync(path.join(tmpDataDir, 'hotaru-v3.bin')));
    expect(deletedDoc.getMap('planDocs').has('P1|plan.md')).toBe(false);
    deletedDoc.destroy();

    await httpClient.close();
  }, 20000);
});

describe('Sync server room migration', () => {
  it('moves a hotaru-v2 room into the field-level hotaru-v3 room on first start', async () => {
    const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hotaru-migrate-'));
    const legacy = new Y.Doc();
    legacy.getMap('milestones').set('M1', {
      id: 'M1', title: '이전 데이터', owner: 'PM', status: 'on_track', startDate: '2026-11-01', endDate: '2026-11-05',
      isDiamond: false, predecessors: [], subtasks: [{ id: 't1', title: '작업', done: true }], blockers: []
    });
    legacy.getMap('planDocs').set('M1|plan.md', { path: 'plan.md', body: '# 계획' });
    fs.writeFileSync(path.join(dataDir, 'hotaru-v2.bin'), Buffer.from(Y.encodeStateAsUpdate(legacy)));
    legacy.destroy();

    const port = String(15600 + Math.floor(Math.random() * 1000));
    const proc = spawn(process.execPath, ['server/sync-server.js'], {
      cwd: process.cwd(),
      env: { ...process.env, PORT: port, HOST: '127.0.0.1', HOTARU_DATA_DIR: dataDir },
      stdio: ['ignore', 'pipe', 'pipe']
    });
    try {
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('Sync server startup timeout')), 10000);
        proc.stdout?.on('data', (chunk) => {
          if (chunk.toString().includes('listening on')) {
            clearTimeout(timer);
            resolve();
          }
        });
      });
      const res = await fetch(`http://127.0.0.1:${port}/api/milestones`).then(r => r.json());
      expect(res.milestones).toHaveLength(1);
      expect(res.milestones[0]).toMatchObject({ id: 'M1', title: '이전 데이터', subtasks: [{ id: 't1', done: true }] });

      await new Promise(resolve => setTimeout(resolve, 500));
      const migrated = new Y.Doc();
      Y.applyUpdate(migrated, fs.readFileSync(path.join(dataDir, 'hotaru-v3.bin')));
      expect(migrated.getMap('milestones').get('M1')).toBeInstanceOf(Y.Map);
      expect(migrated.getMap<any>('planDocs').get('M1|plan.md')?.body).toBe('# 계획');
      migrated.destroy();
      expect(fs.existsSync(path.join(dataDir, 'hotaru-v2.bin'))).toBe(true);
    } finally {
      proc.kill();
      fs.rmSync(dataDir, { recursive: true, force: true });
    }
  }, 20000);
});

describe('Server-side GitHub & Notion Bridge Helpers', () => {
  it('syncGitHubOnServer creates issues for unlinked milestones and pushAllToNotionOnServer resolves inline child_database', async () => {
    // @ts-expect-error Node ESM bridge core without .d.ts
    const core: any = await import('../../../server/hotaru-core.mjs');
    const origFetch = globalThis.fetch;
    const calls: Array<{ url: string; method: string; body?: any }> = [];

    globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
      const u = String(url);
      const method = (init?.method || 'GET').toUpperCase();
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;
      calls.push({ url: u, method, body });

      if (u.includes('api.github.com/repos/owner/repo/issues?state=all')) {
        return new Response(JSON.stringify([]), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      if (u.endsWith('api.github.com/repos/owner/repo/issues') && method === 'POST') {
        return new Response(JSON.stringify({
          number: 77,
          html_url: 'https://github.com/owner/repo/issues/77',
          updated_at: '2026-11-26T00:00:00Z'
        }), { status: 201, headers: { 'content-type': 'application/json' } });
      }
      if (u.includes('api.notion.com/v1/databases/aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee') && method === 'GET') {
        return new Response(JSON.stringify({ message: 'Not found' }), { status: 404, headers: { 'content-type': 'application/json' } });
      }
      if (u.includes('api.notion.com/v1/pages/aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee') && method === 'GET') {
        return new Response(JSON.stringify({ id: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee' }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      if (u.includes('api.notion.com/v1/blocks/aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee/children')) {
        return new Response(JSON.stringify({
          results: [{ id: '11111111-2222-3333-4444-555555555555', type: 'child_database' }]
        }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      if (u.includes('api.notion.com/v1/databases/11111111-2222-3333-4444-555555555555') && method === 'GET') {
        return new Response(JSON.stringify({
          properties: {
            Name: { type: 'title' },
            Date: { type: 'date' },
            Status: { type: 'status', status: { options: [{ name: '정상' }, { name: '지연' }] } },
            담당자: { type: 'rich_text' }
          }
        }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      if (u.endsWith('api.notion.com/v1/pages') && method === 'POST') {
        return new Response(JSON.stringify({
          id: 'page-99',
          url: 'https://www.notion.so/page-99',
          last_edited_time: '2026-11-26T00:00:00Z'
        }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      if (u.includes('api.notion.com/v1/blocks/page-99/children')) {
        return new Response(JSON.stringify({ results: [] }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      return new Response(JSON.stringify({}), { status: 200, headers: { 'content-type': 'application/json' } });
    }) as typeof fetch;

    try {
      const ghRes = await core.syncGitHubOnServer('tok', 'owner/repo', [{
        id: 'M1',
        title: 'MCP Test',
        owner: 'Hotaru',
        status: 'on_track',
        startDate: '2026-11-26',
        endDate: '2026-11-28',
        isDiamond: false,
        predecessors: [],
        briefing: 'Test briefing',
        subtasks: [],
        blockers: []
      }]);
      expect(ghRes.pushedCount).toBe(1);
      expect(ghRes.mergedMilestones[0].githubIssueNumber).toBe(77);

      const ntRes = await core.pushAllToNotionOnServer('ntn', 'aaaaaaaabbbbccccddddeeeeeeeeeeee', ghRes.mergedMilestones);
      expect(ntRes.pushedCount).toBe(1);
      expect(ntRes.updatedMilestones[0].notionPageId).toBe('page-99');
      expect(calls.some(c => c.url.includes('/blocks/page-99/children') && c.method === 'PATCH')).toBe(true);
    } finally {
      globalThis.fetch = origFetch;
    }
  });
});
