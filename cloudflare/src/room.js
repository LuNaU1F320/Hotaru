import { DurableObject } from 'cloudflare:workers';
import * as Y from 'yjs';
import * as syncProtocol from 'y-protocols/sync';
import * as awarenessProtocol from 'y-protocols/awareness';
import * as encoding from 'lib0/encoding';
import * as decoding from 'lib0/decoding';
import { readMilestones } from './shared/milestone-ydoc.mjs';
import { assertValidPhase, getMilestoneOwners } from './shared/hotaru-core.mjs';
import { flushDueDiscordUpdates } from './discord.js';
import { createRoomBackend } from './room-backend.js';
import { handleMcpWebRequest } from './mcp.js';

const MESSAGE_SYNC = 0;
const MESSAGE_AWARENESS = 1;
const COMPACT_AFTER_UPDATES = 100;
const REGISTRY_DELAY_MS = 3000;
const STORAGE_KEY_REGISTRY_AT = 'alarm:registrySyncAt';

/** One project = one room: a Y.Doc kept in SQLite as a list of updates, served over hibernating WebSockets. */
export class RoomDO extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    if (typeof WebSocketRequestResponsePair === 'function' && typeof ctx?.setWebSocketAutoResponse === 'function') {
      ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
    }
    this.doc = null;
    this.awareness = null;
    this.updateCount = 0;
    this.lastNotionPreview = null;
    this.backend = createRoomBackend(this);
  }

  /** Schedules the DO alarm for the earliest pending timestamp. */
  async scheduleAlarm(targetTs) {
    const existing = await this.ctx.storage.getAlarm();
    if (!existing || targetTs < existing) {
      await this.ctx.storage.setAlarm(targetTs);
    }
  }

  loadDoc() {
    if (this.doc) return;
    // Also needed after a delete, which removes the table while this object stays alive.
    this.ctx.storage.sql.exec('CREATE TABLE IF NOT EXISTS updates (id INTEGER PRIMARY KEY AUTOINCREMENT, data BLOB NOT NULL)');
    const doc = new Y.Doc({ gc: true });
    const rows = this.ctx.storage.sql.exec('SELECT data FROM updates ORDER BY id').toArray();
    for (const row of rows) Y.applyUpdate(doc, new Uint8Array(row.data));
    this.updateCount = rows.length;
    const awareness = new awarenessProtocol.Awareness(doc);
    // RoomDO hibernates and cleans up awareness on webSocketClose/webSocketError,
    // so disable the default 30s timeout that would prematurely evict relaxed-heartbeat clients.
    clearInterval(awareness._checkInterval);
    awareness.setLocalState(null);

    doc.on('update', update => {
      this.ctx.storage.sql.exec('INSERT INTO updates (data) VALUES (?)', update);
      this.updateCount += 1;
      if (this.updateCount > COMPACT_AFTER_UPDATES) this.compact();
      const enc = encoding.createEncoder();
      encoding.writeVarUint(enc, MESSAGE_SYNC);
      syncProtocol.writeUpdate(enc, update);
      this.broadcast(encoding.toUint8Array(enc));
      const syncAt = Date.now() + REGISTRY_DELAY_MS;
      this.ctx.waitUntil(
        this.ctx.storage.put(STORAGE_KEY_REGISTRY_AT, syncAt).then(() => this.scheduleAlarm(syncAt))
      );
    });

    awareness.on('update', ({ added, updated, removed }, origin) => {
      if (origin && typeof origin.serializeAttachment === 'function') {
        const att = origin.deserializeAttachment() || { ids: [] };
        const ids = new Set(att.ids);
        added.forEach(id => ids.add(id));
        removed.forEach(id => ids.delete(id));
        origin.serializeAttachment({ ids: [...ids] });
      }
      const changed = added.concat(updated, removed);
      const enc = encoding.createEncoder();
      encoding.writeVarUint(enc, MESSAGE_AWARENESS);
      encoding.writeVarUint8Array(enc, awarenessProtocol.encodeAwarenessUpdate(awareness, changed));
      this.broadcast(encoding.toUint8Array(enc));
    });

    this.doc = doc;
    this.awareness = awareness;
  }

  compact() {
    const full = Y.encodeStateAsUpdate(this.doc);
    this.ctx.storage.transactionSync(() => {
      this.ctx.storage.sql.exec('DELETE FROM updates');
      this.ctx.storage.sql.exec('INSERT INTO updates (data) VALUES (?)', full);
    });
    this.updateCount = 1;
  }

  broadcast(message) {
    for (const ws of this.ctx.getWebSockets()) {
      try {
        ws.send(message);
      } catch {}
    }
  }

  async readJson(request) {
    const text = await request.text();
    if (!text.trim()) return {};
    return JSON.parse(text);
  }

  async handleApi(request, url) {
    const pathname = url.pathname;
    const method = request.method;

    try {
      if (pathname === '/mcp') {
        const listProjects = async () => {
          const reg = this.env.REGISTRY.get(this.env.REGISTRY.idFromName('registry'));
          const projects = await (await reg.fetch('https://registry/list')).json();
          return { defaultRoom: request.headers.get('x-hotaru-room') || '', projects: Array.isArray(projects) ? projects : [] };
        };
        return await handleMcpWebRequest(request, this.backend, listProjects);
      }
      if (pathname === '/api/discord/config' && method === 'GET') {
        return Response.json(await this.backend.getDiscordConfig());
      }
      if (pathname === '/api/discord/config' && method === 'POST') {
        return Response.json(await this.backend.saveDiscordConfig(await this.readJson(request)));
      }
      if (pathname === '/api/discord/test' && method === 'POST') {
        return Response.json(await this.backend.testDiscord());
      }
      if (pathname === '/api/discord/notify' && method === 'POST') {
        return Response.json(await this.backend.notifyDiscord(await this.readJson(request)));
      }
      if (pathname === '/api/discord/task-setting' && method === 'POST') {
        return Response.json({ milestone: await this.backend.setTaskNotification(await this.readJson(request)) });
      }
      if (pathname === '/api/integrations/status' && method === 'GET') {
        return Response.json(await this.backend.getIntegrationsStatus());
      }
      if (pathname === '/api/integrations/config' && method === 'POST') {
        return Response.json(await this.backend.saveIntegrationsConfig(await this.readJson(request)));
      }
      if (pathname === '/api/briefing' && method === 'GET') {
        return Response.json({ markdown: await this.backend.getBriefingMarkdown() });
      }
      if (pathname === '/api/plan-doc-snapshot' && method === 'POST') {
        const { milestoneId, path: docPath, snapshot } = await this.readJson(request);
        if (
          typeof milestoneId !== 'string' ||
          typeof docPath !== 'string' ||
          (snapshot !== null && (!snapshot || snapshot.path !== docPath || typeof snapshot.body !== 'string' || snapshot.body.length > 200000))
        ) {
          return Response.json({ error: '유효하지 않은 계획 문서 스냅샷입니다.' }, { status: 400 });
        }
        await this.backend.setPlanDocSnapshot(milestoneId, docPath, snapshot);
        return Response.json({ ok: true });
      }
      if (pathname === '/api/dividers' && method === 'GET') {
        return Response.json({ dividers: await this.backend.listDividers() });
      }
      if (pathname === '/api/dividers' && method === 'POST') {
        return Response.json(await this.backend.createDivider(await this.readJson(request)), { status: 201 });
      }
      const dividerMatch = pathname.match(/^\/api\/dividers\/([^/]+)$/);
      if (dividerMatch) {
        const id = decodeURIComponent(dividerMatch[1]);
        if (method === 'PATCH') {
          return Response.json(await this.backend.updateDivider(id, await this.readJson(request)));
        }
        if (method === 'DELETE') {
          return Response.json(await this.backend.deleteDivider(id));
        }
      }
      if (pathname === '/api/milestones' && method === 'GET') {
        let items = await this.backend.listMilestones();
        const phaseParam = url.searchParams.get('phase');
        if (phaseParam === 'unassigned') items = items.filter(m => !m.phase);
        else if (phaseParam) {
          assertValidPhase(phaseParam);
          items = items.filter(m => m.phase === phaseParam);
        }
        const statusParam = url.searchParams.get('status');
        if (statusParam) items = items.filter(m => m.status === statusParam);
        const ownerParam = url.searchParams.get('owner');
        if (ownerParam) {
          const q = ownerParam.toLowerCase();
          items = items.filter(m => getMilestoneOwners(m).some(o => o.toLowerCase().includes(q)));
        }
        return Response.json({ milestones: items });
      }
      if (pathname === '/api/milestones/reorder' && method === 'POST') {
        return Response.json(await this.backend.reorderMilestones(await this.readJson(request)));
      }
      if (pathname === '/api/milestones' && method === 'POST') {
        return Response.json({ milestone: await this.backend.createMilestone(await this.readJson(request)) }, { status: 201 });
      }
      if (pathname === '/api/simulate' && method === 'POST') {
        const body = await this.readJson(request);
        return Response.json(await this.backend.simulateShift(body.milestoneId, Number(body.deltaDays || 0), body.mode || 'move'));
      }
      const renameMatch = pathname.match(/^\/api\/milestones\/([^/]+)\/rename$/);
      if (renameMatch && method === 'POST') {
        const oldId = decodeURIComponent(renameMatch[1]);
        const body = await this.readJson(request);
        return Response.json(await this.backend.renameMilestone(oldId, body.newId));
      }
      const milestoneMatch = pathname.match(/^\/api\/milestones\/([^/]+)$/);
      if (milestoneMatch) {
        const id = decodeURIComponent(milestoneMatch[1]);
        if (method === 'PATCH') {
          return Response.json(await this.backend.updateMilestone(id, await this.readJson(request)));
        }
        if (method === 'DELETE') {
          return Response.json(await this.backend.deleteMilestone(id));
        }
      }
      if (pathname === '/api/subtasks' && method === 'POST') {
        return Response.json({ milestone: await this.backend.manageSubtask(await this.readJson(request)) });
      }
      if (pathname === '/api/blockers' && method === 'POST') {
        return Response.json({ milestone: await this.backend.manageBlocker(await this.readJson(request)) });
      }
      if (pathname === '/api/github-issue-links' && method === 'POST') {
        return Response.json({ milestone: await this.backend.manageGitHubIssueLinks(await this.readJson(request)) });
      }
      if (pathname === '/api/sync/github' && method === 'POST') {
        return Response.json(await this.backend.syncGitHub(await this.readJson(request)));
      }
      if (pathname === '/api/sync/notion/preview' && method === 'POST') {
        const body = await this.readJson(request);
        return Response.json(await this.backend.syncNotion({ mode: 'preview_pull', policy: body.policy }));
      }
      if (pathname === '/api/sync/notion/apply' && method === 'POST') {
        const body = await this.readJson(request);
        return Response.json(await this.backend.syncNotion({ mode: 'apply_pull', selectedIds: body.selectedIds, policy: body.policy }));
      }
      if (pathname === '/api/sync/notion/push' && method === 'POST') {
        return Response.json(await this.backend.syncNotion({ mode: 'push_app' }));
      }
      return Response.json({ error: 'Not found' }, { status: 404 });
    } catch (err) {
      return Response.json({ error: err?.message || 'Internal error' }, { status: 400 });
    }
  }

  async fetch(request) {
    const url = new URL(request.url);
    const room = request.headers.get('x-hotaru-room') || '';

    if (url.pathname === '/__delete') {
      for (const ws of this.ctx.getWebSockets()) {
        try {
          ws.close(1000, 'project deleted');
        } catch {}
      }
      await this.ctx.storage.deleteAlarm();
      await this.ctx.storage.deleteAll();
      this.doc = null;
      this.awareness = null;
      this.lastNotionPreview = null;
      return new Response('deleted');
    }

    if (room) await this.ctx.storage.put('room', room);

    if (request.headers.get('Upgrade') !== 'websocket') {
      return this.handleApi(request, url);
    }

    this.loadDoc();

    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({ ids: [] });

    const hello = encoding.createEncoder();
    encoding.writeVarUint(hello, MESSAGE_SYNC);
    syncProtocol.writeSyncStep1(hello, this.doc);
    server.send(encoding.toUint8Array(hello));

    const states = this.awareness.getStates();
    if (states.size > 0) {
      const enc = encoding.createEncoder();
      encoding.writeVarUint(enc, MESSAGE_AWARENESS);
      encoding.writeVarUint8Array(enc, awarenessProtocol.encodeAwarenessUpdate(this.awareness, [...states.keys()]));
      server.send(encoding.toUint8Array(enc));
    }
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws, message) {
    if (typeof message === 'string') return;
    this.loadDoc();
    try {
      const decoder = decoding.createDecoder(new Uint8Array(message));
      const type = decoding.readVarUint(decoder);
      if (type === MESSAGE_SYNC) {
        const enc = encoding.createEncoder();
        encoding.writeVarUint(enc, MESSAGE_SYNC);
        syncProtocol.readSyncMessage(decoder, enc, this.doc, ws);
        if (encoding.length(enc) > 1) ws.send(encoding.toUint8Array(enc));
      } else if (type === MESSAGE_AWARENESS) {
        awarenessProtocol.applyAwarenessUpdate(this.awareness, decoding.readVarUint8Array(decoder), ws);
      }
    } catch {
      // A malformed message only affects the sender.
      try {
        ws.close(1003, 'bad message');
      } catch {}
    }
  }

  closeSocket(ws, code) {
    this.loadDoc();
    const att = ws.deserializeAttachment() || { ids: [] };
    awarenessProtocol.removeAwarenessStates(this.awareness, att.ids, null);
    try {
      ws.close(code === 1005 || code === 1006 ? 1000 : code, 'closed');
    } catch {}
  }

  async webSocketClose(ws, code) {
    this.closeSocket(ws, code);
  }

  async webSocketError(ws) {
    this.closeSocket(ws, 1011);
  }

  async syncRegistry() {
    this.loadDoc();
    const room = await this.ctx.storage.get('room');
    if (!room) return;
    const meta = {};
    this.doc.getMap('meta').forEach((value, key) => {
      if (typeof value === 'string' && value.length <= 20000) meta[key] = value;
    });
    let memberCount = 0;
    try {
      memberCount = JSON.parse(meta.members || '[]').length;
    } catch {}
    let milestoneCount = 0;
    try {
      milestoneCount = readMilestones(Y, this.doc.getMap('milestones')).length;
    } catch {}
    const registry = this.env.REGISTRY.get(this.env.REGISTRY.idFromName('registry'));
    await registry.fetch('https://registry/put', {
      method: 'POST',
      body: JSON.stringify({
        room,
        name: meta.name || room,
        description: meta.description || '',
        targetLaunchDate: meta.targetLaunchDate || '',
        memberCount,
        milestoneCount,
        updatedAt: new Date().toISOString()
      })
    });
  }

  /** Multiplexed alarm: handles both Registry summary sync and coalesced Discord update flushing. */
  async alarm() {
    const now = Date.now();
    const nextTimes = [];

    const registryAt = await this.ctx.storage.get(STORAGE_KEY_REGISTRY_AT);
    if (typeof registryAt === 'number') {
      if (registryAt <= now + 50) {
        await this.ctx.storage.delete(STORAGE_KEY_REGISTRY_AT);
        await this.syncRegistry();
      } else {
        nextTimes.push(registryAt);
      }
    } else {
      // Fallback for alarms scheduled before multiplexed storage key existed.
      await this.syncRegistry();
    }

    this.loadDoc();
    const metaName = this.doc.getMap('meta').get('name');
    const milestones = readMilestones(Y, this.doc.getMap('milestones'));
    const nextDiscordAt = await flushDueDiscordUpdates(
      this.ctx.storage,
      this.ctx,
      id => milestones.find(m => m.id === id),
      typeof metaName === 'string' && metaName ? metaName : (await this.ctx.storage.get('room')) || 'Hotaru'
    );
    if (typeof nextDiscordAt === 'number') nextTimes.push(nextDiscordAt);

    if (nextTimes.length > 0) {
      await this.ctx.storage.setAlarm(Math.min(...nextTimes));
    }
  }
}
