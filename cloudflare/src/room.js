import { DurableObject } from 'cloudflare:workers';
import * as Y from 'yjs';
import * as syncProtocol from 'y-protocols/sync';
import * as awarenessProtocol from 'y-protocols/awareness';
import * as encoding from 'lib0/encoding';
import * as decoding from 'lib0/decoding';
import { readMilestones } from '../../server/milestone-ydoc.mjs';

const MESSAGE_SYNC = 0;
const MESSAGE_AWARENESS = 1;
const COMPACT_AFTER_UPDATES = 100;
const REGISTRY_DELAY_MS = 3000;

/** One project = one room: a Y.Doc kept in SQLite as a list of updates, served over hibernating WebSockets. */
export class RoomDO extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.doc = null;
    this.awareness = null;
    this.updateCount = 0;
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
    awareness.setLocalState(null);

    doc.on('update', update => {
      this.ctx.storage.sql.exec('INSERT INTO updates (data) VALUES (?)', update);
      this.updateCount += 1;
      if (this.updateCount > COMPACT_AFTER_UPDATES) this.compact();
      const enc = encoding.createEncoder();
      encoding.writeVarUint(enc, MESSAGE_SYNC);
      syncProtocol.writeUpdate(enc, update);
      this.broadcast(encoding.toUint8Array(enc));
      this.ctx.storage.setAlarm(Date.now() + REGISTRY_DELAY_MS);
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
      return new Response('deleted');
    }

    if (request.headers.get('Upgrade') !== 'websocket') return new Response('Expected WebSocket', { status: 426 });
    if (room) await this.ctx.storage.put('room', room);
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

  /** Tells the project list about this room's name, member and milestone counts. */
  async alarm() {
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
}
