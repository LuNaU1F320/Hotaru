#!/usr/bin/env node

/**
 * Hotaru Tailscale Real-Time Collaboration & MCP Host Server
 * - WebSocket CRDT Sync (y-websocket + file persistence in .hotaru-sync-data/)
 * - REST API (/api/health, /api/milestones, /api/briefing, /api/sync/*)
 * - Streamable HTTP MCP (/mcp) for remote/Tailscale AI agents
 */

import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { AsyncLocalStorage } from 'node:async_hooks';
import { randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import syncRuntimeDeps from './sync-runtime-deps.cjs';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import {
  addDays,
  applyOwnersFields,
  assertValidPhase,
  assertValidStage,
  buildOwnersFields,
  cleanRepo,
  computeGanttContentHash,
  computeMilestoneSyncHash,
  createBaseSnapshot,
  fetchLinkedGitHubIssueOnServer,
  findCyclePath,
  GANTT_ORDER_STEP,
  generateProjectBriefingMarkdown,
  getMilestoneOwners,
  normalizeDividers,
  createDividerEntry,
  updateDividerEntry,
  deleteDividerEntry,
  parseGitHubIssueRef,
  planGanttMove,
  previewGitHubOnServer,
  previewNotionOnServer,
  propagateCascade,
  pushAllToNotionOnServer,
  pushMilestoneToGitHubOnServer,
  pushMilestoneToNotionOnServer,
  pushSelectedToGitHubOnServer,
  pushSelectedToNotionOnServer,
  resolveOwnersPatch,
  sortByGanttOrder,
  syncGitHubOnServer,
  validateMilestoneId
} from './hotaru-core.mjs';
import { registerHotaruMcpTools } from '../mcp/mcp-tools.mjs';
import {
  DISCORD_EVENTS,
  DiscordSender,
  buildDiscordPayload,
  decideNotify,
  defaultDiscordConfig,
  isValidWebhookUrl,
  normalizeDiscordConfig,
  sanitizeText
} from './discord-notify.mjs';
import { readMilestones, writeMilestones } from './milestone-ydoc.mjs';

const { Y, WebSocket, wsUtils } = syncRuntimeDeps;
const WebSocketServer = WebSocket.WebSocketServer || WebSocket.Server;

function resolveDefaultDataDir() {
  const envDataDir = process.env.HOTARU_DATA_DIR || process.env.HORIZON_DATA_DIR;
  if (envDataDir) {
    return path.resolve(process.cwd(), envDataDir);
  }
  const isDevWorkspace =
    fs.existsSync(path.join(process.cwd(), 'package.json')) &&
    fs.existsSync(path.join(process.cwd(), 'server', 'sync-server.js'));
  if (isDevWorkspace) {
    const devDataDir = path.resolve(process.cwd(), '.hotaru-sync-data');
    const legacyDevDataDir = path.resolve(process.cwd(), '.horizon-sync-data');
    return !fs.existsSync(devDataDir) && fs.existsSync(legacyDevDataDir) ? legacyDevDataDir : devDataDir;
  }
  const localAppData = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
  return path.join(localAppData, 'Hotaru', 'sync-data');
}

const PORT = Number(process.env.PORT || 38124);
// Default to loopback only. Exposing to the network (Tailscale/LAN) requires HOST=0.0.0.0 (or a specific IP),
// and in that case an API token is always enforced.
const HOST = process.env.HOST || '127.0.0.1';
// v3 stores each milestone field separately (server/milestone-ydoc.mjs). Builds that wrote whole
// milestones use hotaru-v2, so they cannot overwrite v3 data; v2 data is migrated once (see bindState).
const ROOM_NAME = process.env.HOTARU_ROOM || process.env.HORIZON_ROOM || 'hotaru-v3';
const LEGACY_ROOM_NAME = 'hotaru-v2';
const ROOM_NAME_PATTERN = /^[a-zA-Z0-9_-]{1,80}$/;
// REST and MCP calls act on one room (= one project). The room comes from `?room=` or the
// `X-Hotaru-Room` header and falls back to ROOM_NAME so older clients keep working.
const roomContext = new AsyncLocalStorage();
function currentRoom() {
  return roomContext.getStore() || ROOM_NAME;
}
function resolveRequestRoom(req, url) {
  const raw = (url && url.searchParams.get('room')) || req.headers['x-hotaru-room'] || '';
  const room = String(Array.isArray(raw) ? raw[0] : raw).trim();
  if (!room) return ROOM_NAME;
  if (!ROOM_NAME_PATTERN.test(room)) throw new Error('유효하지 않은 room 이름입니다.');
  return room;
}
const DATA_DIR = resolveDefaultDataDir();
const SECRETS_FILE = path.join(DATA_DIR, 'secrets.local.json');
const ROOM_LINKS_FILE = path.join(DATA_DIR, 'room-links.local.json');
const TOKEN_FILE = path.join(DATA_DIR, 'sync-api-token.txt');
const IS_LOOPBACK_BIND = ['127.0.0.1', 'localhost', '::1'].includes(HOST);

fs.mkdirSync(DATA_DIR, { recursive: true });

function resolveSyncApiToken() {
  const fromEnv = (process.env.SYNC_API_TOKEN || '').trim();
  if (fromEnv) return { token: fromEnv, generated: false };
  if (IS_LOOPBACK_BIND) return { token: '', generated: false };
  // Network bind without a token: never run unauthenticated. Reuse or create a persisted random token.
  try {
    const saved = fs.readFileSync(TOKEN_FILE, 'utf8').trim();
    if (saved) return { token: saved, generated: true };
  } catch {}
  const created = randomBytes(32).toString('hex');
  fs.writeFileSync(TOKEN_FILE, created, { mode: 0o600 });
  return { token: created, generated: true };
}

const { token: SYNC_API_TOKEN, generated: SYNC_TOKEN_GENERATED } = resolveSyncApiToken();

// Browser origins allowed to call the API / open WebSockets. Requests without an Origin header
// (Tauri native_fetch, MCP clients, curl) are not browser-initiated and rely on the token only.
const ALLOWED_ORIGINS = new Set([
  'tauri://localhost',
  'http://tauri.localhost',
  'https://tauri.localhost',
  'http://localhost:5173',
  'http://127.0.0.1:5173',
  ...(process.env.HOTARU_ALLOWED_ORIGINS || '')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean)
]);

// --- File Persistence for Y.Doc ---
function getDocBinPath(docName) {
  const safe = docName.replace(/[^a-zA-Z0-9_-]/g, '_');
  return path.join(DATA_DIR, `${safe}.bin`);
}

function getSnapshotPath(docName) {
  const safe = docName.replace(/[^a-zA-Z0-9_-]/g, '_');
  return path.join(DATA_DIR, `${safe}.snapshot.json`);
}

/** Project metadata a client stored in the room (name, description, target date, members). */
function readRoomMeta(ydoc) {
  const meta = {};
  ydoc.getMap('meta').forEach((value, key) => {
    if (typeof value === 'string' && value.length <= 20000) meta[key] = value;
  });
  return meta;
}

function readRoomLinksFile() {
  try {
    return JSON.parse(fs.readFileSync(ROOM_LINKS_FILE, 'utf8')) || {};
  } catch {
    return {};
  }
}

function writeRoomLinksFile(all) {
  try {
    fs.writeFileSync(ROOM_LINKS_FILE, JSON.stringify(all, null, 2), { mode: 0o600 });
  } catch (err) {
    console.error('[Hotaru Sync] Failed saving room links:', err.message);
  }
}

function saveRoomFileLink(room, patch) {
  const all = readRoomLinksFile();
  if (patch === null) {
    delete all[room];
    writeRoomLinksFile(all);
    return null;
  }
  const prev = all[room] || {};
  const next = {
    ganttPath: 'ganttPath' in patch ? String(patch.ganttPath || '').trim() : (prev.ganttPath || ''),
    lastSyncedHash: 'lastSyncedHash' in patch ? String(patch.lastSyncedHash || '').trim() : (prev.lastSyncedHash || ''),
    lastSyncedAt: 'lastSyncedAt' in patch ? String(patch.lastSyncedAt || '').trim() : (prev.lastSyncedAt || ''),
    appConnected: typeof patch.appConnected === 'boolean' ? patch.appConnected : (prev.appConnected ?? true),
    updatedAt: new Date().toISOString()
  };
  if (!next.ganttPath) {
    delete all[room];
    writeRoomLinksFile(all);
    return null;
  }
  all[room] = next;
  writeRoomLinksFile(all);
  return next;
}

function inspectRoomFileLink(room, serverMilestoneCountOverride) {
  const link = readRoomLinksFile()[room] || null;
  const serverMilestoneCount =
    typeof serverMilestoneCountOverride === 'number'
      ? serverMilestoneCountOverride
      : getMilestones(room).length;
  if (!link || !link.ganttPath) {
    return {
      room,
      linked: false,
      ganttPath: null,
      lastSyncedAt: null,
      lastSyncedHash: null,
      appConnected: true,
      status: 'unlinked',
      serverMilestoneCount,
      fileMilestoneCount: null,
      warning: null
    };
  }

  let fileMilestoneCount = null;
  let fileHash = null;
  let fileExists = false;
  try {
    if (fs.existsSync(link.ganttPath) && fs.statSync(link.ganttPath).isFile()) {
      fileExists = true;
      const content = fs.readFileSync(link.ganttPath, 'utf8');
      fileHash = computeGanttContentHash(content);
      try {
        const parsed = JSON.parse(content);
        if (Array.isArray(parsed?.milestones)) {
          fileMilestoneCount = parsed.milestones.length;
        }
      } catch {}
    }
  } catch {}

  let status = 'synced';
  let warning = null;
  if (!fileExists) {
    status = 'file_missing';
    warning = `연결된 .gantt 파일(${link.ganttPath})을 찾을 수 없습니다. 서버 방 데이터(${serverMilestoneCount}개)가 최신 상태가 아닐 수 있습니다.`;
  } else if (link.appConnected === false) {
    status = 'disconnected';
    const countNote =
      fileMilestoneCount !== null && fileMilestoneCount !== serverMilestoneCount
        ? ` (파일 ${fileMilestoneCount}개 vs 서버 ${serverMilestoneCount}개)`
        : '';
    warning = `앱에서 로컬 서버 연결이 끊긴 상태입니다${countNote}. MCP는 연결된 .gantt(${link.ganttPath})가 아닌 서버의 이전 방 데이터를 반환하고 있습니다.`;
  } else if (link.lastSyncedHash && fileHash && fileHash !== link.lastSyncedHash) {
    status = 'file_modified';
    const countNote =
      fileMilestoneCount !== null
        ? ` (파일 ${fileMilestoneCount}개 vs 서버 ${serverMilestoneCount}개)`
        : '';
    warning = `연결된 .gantt 파일(${link.ganttPath})이 마지막 동기화(${link.lastSyncedAt || '알 수 없음'}) 이후 외부에서 변경되었습니다${countNote}. Hotaru 앱을 열어 파일과 서버 중 사용할 버전을 선택해 동기화하세요.`;
  }

  return {
    room,
    linked: true,
    ganttPath: link.ganttPath,
    lastSyncedAt: link.lastSyncedAt || null,
    lastSyncedHash: link.lastSyncedHash || null,
    fileHash,
    appConnected: link.appConnected !== false,
    status,
    serverMilestoneCount,
    fileMilestoneCount,
    warning
  };
}

function replaceRoomSnapshot(room, { milestones = [], meta = {}, planDocs, ganttFileLink } = {}) {
  const existing = wsUtils.docs?.get(room);
  if (existing) {
    // Close active WS clients so they reconnect cleanly and observe the new roomEpoch.
    if (existing.conns && typeof existing.conns.keys === 'function') {
      for (const conn of Array.from(existing.conns.keys())) {
        try {
          conn.close(4001, 'room replaced');
        } catch {}
      }
    }
    try {
      existing.destroy();
    } catch {}
    wsUtils.docs.delete(room);
  }

  // Write a brand-new Y.Doc with a fresh roomEpoch so old CRDT tombstones/IDs cannot leak back.
  const freshDoc = new Y.Doc();
  const roomEpoch = randomUUID();
  freshDoc.transact(() => {
    const yMilestones = freshDoc.getMap('milestones');
    writeMilestones(Y, yMilestones, Array.isArray(milestones) ? milestones : [], { removeMissing: true });
    const yMeta = freshDoc.getMap('meta');
    if (meta && typeof meta === 'object') {
      for (const [k, v] of Object.entries(meta)) {
        if (typeof v === 'string' && v.length <= 20000) {
          yMeta.set(k, v);
        }
      }
    }
    yMeta.set('roomEpoch', roomEpoch);
    if (planDocs && typeof planDocs === 'object') {
      const yPlanDocs = freshDoc.getMap('planDocs');
      for (const [k, v] of Object.entries(planDocs)) {
        if (v && typeof v === 'object') yPlanDocs.set(k, v);
      }
    }
  });
  persistYDoc(room, freshDoc);
  freshDoc.destroy();

  // Re-open live doc from the freshly persisted bin so wsUtils holds the new epoch.
  const liveDoc = getLiveDoc(room);
  if (ganttFileLink && typeof ganttFileLink === 'object' && ganttFileLink.ganttPath) {
    saveRoomFileLink(room, {
      ganttPath: ganttFileLink.ganttPath,
      lastSyncedHash: ganttFileLink.contentHash || '',
      lastSyncedAt: ganttFileLink.syncedAt || new Date().toISOString(),
      appConnected: true
    });
  }
  return {
    ok: true,
    room,
    roomEpoch,
    milestoneCount: readMilestones(Y, liveDoc.getMap('milestones')).length
  };
}

function deleteRoomData(room) {
  const existing = wsUtils.docs?.get(room);
  if (existing) {
    if (existing.conns && typeof existing.conns.keys === 'function') {
      for (const conn of Array.from(existing.conns.keys())) {
        try {
          conn.close(4000, 'project deleted');
        } catch {}
      }
    }
    try {
      existing.destroy();
    } catch {}
    wsUtils.docs.delete(room);
  }
  for (const filePath of [getDocBinPath(room), getSnapshotPath(room)]) {
    try {
      if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
    } catch {}
  }
  saveRoomFileLink(room, null);
}

function listProjectRooms() {
  const rooms = [];
  for (const file of fs.readdirSync(DATA_DIR)) {
    if (!file.endsWith('.snapshot.json')) continue;
    const room = file.slice(0, -'.snapshot.json'.length);
    if (room === LEGACY_ROOM_NAME || !ROOM_NAME_PATTERN.test(room)) continue;
    try {
      const snap = JSON.parse(fs.readFileSync(path.join(DATA_DIR, file), 'utf8'));
      const meta = snap.meta || {};
      let memberCount = 0;
      try {
        memberCount = JSON.parse(meta.members || '[]').length;
      } catch {}
      const milestoneCount = Array.isArray(snap.milestones) ? snap.milestones.length : 0;
      const fileStatus = inspectRoomFileLink(room, milestoneCount);
      rooms.push({
        room,
        name: meta.name || (room === ROOM_NAME ? loadIntegrationSecrets().projectName : room),
        description: meta.description || '',
        targetLaunchDate: meta.targetLaunchDate || '',
        memberCount,
        milestoneCount,
        updatedAt: snap.updatedAt || '',
        ...(fileStatus.linked
          ? {
              ganttPath: fileStatus.ganttPath,
              lastSyncedAt: fileStatus.lastSyncedAt,
              appConnected: fileStatus.appConnected,
              fileSyncStatus: fileStatus.status,
              ...(fileStatus.warning ? { warning: fileStatus.warning } : {})
            }
          : {})
      });
    } catch {}
  }
  return rooms.sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
}

function persistYDoc(docName, ydoc) {
  try {
    const update = Y.encodeStateAsUpdate(ydoc);
    fs.writeFileSync(getDocBinPath(docName), Buffer.from(update));
    const milestones = sortMilestones(readMilestones(Y, ydoc.getMap('milestones')));
    fs.writeFileSync(
      getSnapshotPath(docName),
      JSON.stringify({ room: docName, updatedAt: new Date().toISOString(), meta: readRoomMeta(ydoc), milestones }, null, 2)
    );
  } catch (err) {
    console.error('[Hotaru Sync] Persistence error:', err.message);
  }
}

wsUtils.setPersistence({
  provider: null,
  bindState: async (docName, ydoc) => {
    const binPath = getDocBinPath(docName);
    if (fs.existsSync(binPath)) {
      try {
        const buf = fs.readFileSync(binPath);
        if (buf.length > 0) Y.applyUpdate(ydoc, new Uint8Array(buf));
      } catch (err) {
        console.error('[Hotaru Sync] Failed loading persisted bin:', err.message);
      }
    }
    if (docName === ROOM_NAME && !fs.existsSync(binPath) && migrateLegacyRoom(ydoc)) {
      persistYDoc(docName, ydoc);
    }
    let timer = null;
    ydoc.on('update', () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => persistYDoc(docName, ydoc), 250);
    });
  },
  writeState: async (docName, ydoc) => {
    persistYDoc(docName, ydoc);
  }
});

/**
 * Copies a hotaru-v2 room (whole milestone values) into a new field-level room. The v2 file is kept.
 * Returns whether anything was migrated.
 */
function migrateLegacyRoom(ydoc) {
  const legacyBinPath = getDocBinPath(LEGACY_ROOM_NAME);
  if (!fs.existsSync(legacyBinPath)) return false;
  const legacyDoc = new Y.Doc();
  try {
    const buf = fs.readFileSync(legacyBinPath);
    if (buf.length > 0) Y.applyUpdate(legacyDoc, new Uint8Array(buf));
    const milestones = readMilestones(Y, legacyDoc.getMap('milestones'));
    const legacyPlanDocs = legacyDoc.getMap('planDocs');
    ydoc.transact(() => {
      writeMilestones(Y, ydoc.getMap('milestones'), milestones);
      const planDocs = ydoc.getMap('planDocs');
      legacyPlanDocs.forEach((value, key) => planDocs.set(key, value));
    });
    console.log(`[Hotaru Sync] Migrated ${milestones.length} milestones from ${LEGACY_ROOM_NAME} to ${ROOM_NAME}`);
    return true;
  } catch (err) {
    console.error('[Hotaru Sync] Failed migrating legacy room:', err.message);
    return false;
  } finally {
    legacyDoc.destroy();
  }
}

function sortMilestones(arr) {
  return sortByGanttOrder(arr);
}

function getLiveDoc(room = currentRoom()) {
  return wsUtils.getYDoc(room, true);
}

function getMilestones(room = currentRoom()) {
  const doc = getLiveDoc(room);
  return sortMilestones(readMilestones(Y, doc.getMap('milestones')));
}

function replaceMilestonesInDoc(milestones, room = currentRoom()) {
  const doc = getLiveDoc(room);
  const yMap = doc.getMap('milestones');
  // Only fields that differ from the shared state are written, so concurrent edits elsewhere survive.
  doc.transact(() => {
    writeMilestones(Y, yMap, milestones);
  });
  persistYDoc(room, doc);
  return sortMilestones(readMilestones(Y, yMap));
}

// --- Local Secrets / Integration Config Bridge ---
// Tokens are shared by every project on this server; the repository and Notion database are kept per room.
// Only the default (legacy) room falls back to the old top-level values.
function loadIntegrationSecrets(room = currentRoom()) {
  let fileCfg = {};
  if (fs.existsSync(SECRETS_FILE)) {
    try {
      fileCfg = JSON.parse(fs.readFileSync(SECRETS_FILE, 'utf8'));
    } catch {}
  }
  const roomCfg = fileCfg?.rooms?.[room] || {};
  const isLegacyRoom = room === ROOM_NAME;
  return {
    github: {
      token: process.env.GITHUB_TOKEN || fileCfg?.github?.token || '',
      repo: process.env.GITHUB_REPO || roomCfg?.github?.repo || (isLegacyRoom ? fileCfg?.github?.repo : '') || ''
    },
    notion: {
      token: process.env.NOTION_TOKEN || fileCfg?.notion?.token || '',
      databaseId:
        process.env.NOTION_DATABASE_ID ||
        roomCfg?.notion?.databaseId ||
        (isLegacyRoom ? fileCfg?.notion?.databaseId : '') ||
        ''
    },
    projectName: fileCfg?.projectName || 'Hotaru Project',
    targetLaunchDate: fileCfg?.targetLaunchDate || '',
    currentUserName: fileCfg?.currentUserName || ''
  };
}

function saveIntegrationSecrets(patch, room = currentRoom()) {
  let fileCfg = {};
  if (fs.existsSync(SECRETS_FILE)) {
    try {
      fileCfg = JSON.parse(fs.readFileSync(SECRETS_FILE, 'utf8'));
    } catch {}
  }
  const curr = loadIntegrationSecrets(room);
  const rooms = { ...(fileCfg.rooms || {}) };
  rooms[room] = {
    github: { repo: patch.github && 'repo' in patch.github ? String(patch.github.repo || '') : curr.github.repo },
    notion: {
      databaseId:
        patch.notion && 'databaseId' in patch.notion ? String(patch.notion.databaseId || '') : curr.notion.databaseId
    }
  };
  const next = {
    github: { token: patch.github && 'token' in patch.github ? String(patch.github.token || '') : fileCfg?.github?.token || '', repo: fileCfg?.github?.repo || '' },
    notion: { token: patch.notion && 'token' in patch.notion ? String(patch.notion.token || '') : fileCfg?.notion?.token || '', databaseId: fileCfg?.notion?.databaseId || '' },
    rooms,
    projectName: patch.projectName || curr.projectName,
    targetLaunchDate: patch.targetLaunchDate ?? curr.targetLaunchDate,
    currentUserName: String(patch.currentUserName || '').trim() || curr.currentUserName
  };
  fs.writeFileSync(SECRETS_FILE, JSON.stringify(next, null, 2), { mode: 0o600 });
  return loadIntegrationSecrets(room);
}

// --- Discord notifications (one config per room/project; the webhook URL stays in this file) ---
const DISCORD_FILE = path.join(DATA_DIR, 'discord.local.json');
// Lets a test (or the host) point the sender at a local mock instead of discord.com.
const DISCORD_EXTRA_URL_PREFIX = process.env.HOTARU_DISCORD_URL_PREFIX || '';
const DISCORD_COALESCE_MS = Number(process.env.HOTARU_DISCORD_COALESCE_MS || 4000);
const discordSender = new DiscordSender({
  minIntervalMs: Number(process.env.HOTARU_DISCORD_MIN_INTERVAL_MS || 2200)
});
const pendingDiscordUpdates = new Map();

function readDiscordFile() {
  try {
    return JSON.parse(fs.readFileSync(DISCORD_FILE, 'utf8')) || {};
  } catch {
    return {};
  }
}

function loadDiscordConfig(room) {
  return normalizeDiscordConfig(readDiscordFile()[room]);
}

function saveDiscordConfig(room, config) {
  const all = readDiscordFile();
  all[room] = config;
  fs.writeFileSync(DISCORD_FILE, JSON.stringify(all, null, 2), { mode: 0o600 });
}

function describeDiscordConfig(room) {
  const config = loadDiscordConfig(room);
  return {
    enabled: config.enabled,
    webhookConfigured: Boolean(config.webhookUrl),
    notifyCreate: config.notifyCreate,
    notifyUpdate: config.notifyUpdate,
    notifyBlocker: config.notifyBlocker,
    lastStatus: discordSender.lastStatus.get(room) || null
  };
}

function discordProjectName(room) {
  return readRoomMeta(getLiveDoc(room)).name || loadIntegrationSecrets().projectName;
}

function deliverDiscord(room, event, milestoneId, { actor, changes, blockerId, note, source, force }) {
  const config = loadDiscordConfig(room);
  const milestone = getMilestones(room).find(m => m.id === milestoneId);
  if (!milestone) throw new Error(`마일스톤 '${milestoneId}'를 찾을 수 없습니다.`);
  const decision = force
    ? config.enabled && config.webhookUrl ? { send: true } : { send: false, reason: 'disabled' }
    : decideNotify(config, event, milestone);
  if (!decision.send) return { queued: false, reason: decision.reason };

  let blocker;
  if (event === 'blocker') {
    const list = milestone.blockers || [];
    blocker = list.find(b => b.id === blockerId) || list.find(b => b.tag === '블로커 발생' && !b.resolved) || list[0];
  }
  const payload = buildDiscordPayload(event, milestone, {
    projectName: discordProjectName(room),
    actor,
    changes,
    blocker,
    note,
    source
  });
  discordSender.enqueue(config.webhookUrl, payload, room);
  return { queued: true };
}

/** Edits of one task within a few seconds become a single message. */
function queueDiscordUpdate(room, milestoneId, { actor, changes }) {
  const key = `${room}|${milestoneId}`;
  let entry = pendingDiscordUpdates.get(key);
  if (!entry) {
    entry = { changes: [], actor: '', timer: null };
    pendingDiscordUpdates.set(key, entry);
  }
  for (const change of changes) if (!entry.changes.includes(change)) entry.changes.push(change);
  if (actor) entry.actor = actor;
  if (entry.timer) clearTimeout(entry.timer);
  entry.timer = setTimeout(() => {
    pendingDiscordUpdates.delete(key);
    try {
      deliverDiscord(room, 'update', milestoneId, { actor: entry.actor, changes: entry.changes, source: 'app' });
    } catch {}
  }, DISCORD_COALESCE_MS);
  entry.timer.unref?.();
}

// --- Cached Notion Preview Gate State ---
let lastNotionPreview = null;

function resolveDefaultMcpRoom() {
  if (getMilestones(ROOM_NAME).length > 0) return ROOM_NAME;
  const projectRooms = listProjectRooms().filter(p => p.room !== ROOM_NAME);
  if (projectRooms.length === 1) return projectRooms[0].room;
  return ROOM_NAME;
}

// --- Shared Backend Implementation for REST + Streamable HTTP MCP ---
const backend = {
  withRoom(room, fn) {
    if (!ROOM_NAME_PATTERN.test(room)) throw new Error('유효하지 않은 room 이름입니다.');
    return roomContext.run(room, fn);
  },

  async listProjects() {
    return { defaultRoom: resolveDefaultMcpRoom(), projects: listProjectRooms() };
  },

  async listMilestones() {
    return getMilestones();
  },

  async getRoomSyncStatus() {
    return inspectRoomFileLink(currentRoom());
  },

  async getCurrentUserName() {
    return loadIntegrationSecrets().currentUserName || '';
  },

  async getDiscordConfig() {
    return describeDiscordConfig(currentRoom());
  },

  async saveDiscordConfig(input = {}) {
    const room = currentRoom();
    const current = loadDiscordConfig(room);
    const next = { ...current };
    if (typeof input.enabled === 'boolean') next.enabled = input.enabled;
    for (const key of ['notifyCreate', 'notifyUpdate', 'notifyBlocker']) {
      if (typeof input[key] === 'boolean') next[key] = input[key];
    }
    if (typeof input.webhookUrl === 'string') {
      const url = input.webhookUrl.trim();
      if (url && !isValidWebhookUrl(url, DISCORD_EXTRA_URL_PREFIX)) {
        throw new Error('디스코드 웹훅 주소 형식이 올바르지 않습니다. https://discord.com/api/webhooks/... 형식이어야 합니다.');
      }
      next.webhookUrl = url;
    }
    if (next.enabled && !next.webhookUrl) {
      throw new Error('웹훅 주소를 입력해야 디스코드 알림을 켤 수 있습니다.');
    }
    saveDiscordConfig(room, next);
    return describeDiscordConfig(room);
  },

  async testDiscord() {
    const room = currentRoom();
    const config = loadDiscordConfig(room);
    if (!config.webhookUrl) throw new Error('웹훅 주소가 설정되지 않았습니다.');
    discordSender.enqueue(
      config.webhookUrl,
      {
        username: 'Hotaru',
        allowed_mentions: { parse: [] },
        embeds: [{ title: '연결 테스트', description: `${sanitizeText(discordProjectName(room), 80)} 프로젝트의 디스코드 알림이 연결되었습니다.`, color: 0x059669 }]
      },
      room
    );
    return { queued: true };
  },

  /** Asks for a notification. The server applies the master switch, project defaults and the task setting. */
  async notifyDiscord({ event, milestoneId, actor, changes, blockerId, note, source = 'app', force = false } = {}) {
    if (!DISCORD_EVENTS.includes(event)) throw new Error('event는 create, update, blocker 중 하나여야 합니다.');
    if (typeof milestoneId !== 'string' || !milestoneId) throw new Error('milestoneId가 필요합니다.');
    const room = currentRoom();
    const safeActor = sanitizeText(actor || '', 60);
    const safeChanges = (Array.isArray(changes) ? changes : []).slice(0, 10).map(c => sanitizeText(c, 200)).filter(Boolean);
    if (event === 'update' && source === 'app' && !note) {
      const config = loadDiscordConfig(room);
      const milestone = getMilestones(room).find(m => m.id === milestoneId);
      if (!milestone) throw new Error(`마일스톤 '${milestoneId}'를 찾을 수 없습니다.`);
      const decision = force ? { send: config.enabled && Boolean(config.webhookUrl) } : decideNotify(config, 'update', milestone);
      if (!decision.send) return { queued: false, reason: decision.reason || 'disabled' };
      queueDiscordUpdate(room, milestoneId, { actor: safeActor, changes: safeChanges });
      return { queued: true, coalesced: true };
    }
    return deliverDiscord(room, event, milestoneId, {
      actor: safeActor,
      changes: safeChanges,
      blockerId: typeof blockerId === 'string' ? blockerId : undefined,
      note: note ? sanitizeText(note, 500) : undefined,
      source: source === 'mcp' ? 'mcp' : 'app',
      force: Boolean(force)
    });
  },

  /** Per-task override for update/blocker notifications: 'on', 'off', or 'follow' (project default). */
  async setTaskNotification({ milestoneId, update, blocker } = {}) {
    const toValue = (mode) => (mode === 'on' ? true : mode === 'off' ? false : undefined);
    for (const mode of [update, blocker]) {
      if (mode !== undefined && !['on', 'off', 'follow'].includes(mode)) {
        throw new Error("알림 설정은 'on', 'off', 'follow' 중 하나여야 합니다.");
      }
    }
    const milestone = getMilestones().find(m => m.id === milestoneId);
    if (!milestone) throw new Error(`마일스톤 '${milestoneId}'를 찾을 수 없습니다.`);
    const next = { ...(milestone.discordNotify || {}) };
    if (update !== undefined) {
      const v = toValue(update);
      if (v === undefined) delete next.update;
      else next.update = v;
    }
    if (blocker !== undefined) {
      const v = toValue(blocker);
      if (v === undefined) delete next.blocker;
      else next.blocker = v;
    }
    const { milestone: saved } = await backend.updateMilestone(milestoneId, { discordNotify: next });
    return saved;
  },

  async setPlanDocSnapshot(milestoneId, path, snapshot) {
    const map = getLiveDoc().getMap('planDocs');
    const key = `${milestoneId}|${path}`;
    if (snapshot) map.set(key, snapshot);
    else map.delete(key);
  },

  async listDividers() {
    const meta = readRoomMeta(getLiveDoc());
    try {
      return normalizeDividers(JSON.parse(meta.dividers || '[]'));
    } catch {
      return [];
    }
  },

  async createDivider(input) {
    const doc = getLiveDoc();
    const current = await backend.listDividers();
    const { divider, dividers } = createDividerEntry(current, input);
    doc.transact(() => {
      doc.getMap('meta').set('dividers', JSON.stringify(dividers));
    });
    return { divider, dividers };
  },

  async updateDivider(id, patch) {
    const doc = getLiveDoc();
    const current = await backend.listDividers();
    const { divider, dividers } = updateDividerEntry(current, id, patch);
    doc.transact(() => {
      doc.getMap('meta').set('dividers', JSON.stringify(dividers));
    });
    return { divider, dividers };
  },

  async deleteDivider(id) {
    const doc = getLiveDoc();
    const current = await backend.listDividers();
    const { deletedId, dividers } = deleteDividerEntry(current, id);
    doc.transact(() => {
      doc.getMap('meta').set('dividers', JSON.stringify(dividers));
    });
    return { deletedId, dividers };
  },

  async getBriefingMarkdown() {
    const cfg = loadIntegrationSecrets();
    const milestones = getMilestones();
    const meta = readRoomMeta(getLiveDoc());
    const dividers = await backend.listDividers();
    return generateProjectBriefingMarkdown(
      meta.name || cfg.projectName,
      milestones,
      meta.targetLaunchDate || cfg.targetLaunchDate || undefined,
      dividers
    );
  },

  async createMilestone(input) {
    const milestones = getMilestones();
    assertValidStage(input.stage);
    assertValidPhase(input.phase);
    const phasePrefix = { prototype: 'P', alpha: 'A', beta: 'B', release: 'R' }[input.phase] || 'M';
    const prefixRe = new RegExp(`^${phasePrefix}(\\d+)$`, 'i');
    const maxNum = milestones.reduce((max, m) => {
      const match = prefixRe.exec(String(m.id).trim());
      const n = match ? parseInt(match[1], 10) : NaN;
      return Number.isNaN(n) ? max : Math.max(max, n);
    }, 0);
    const requestedId = typeof input.id === 'string' ? input.id.trim() : '';
    if (requestedId && (/[\s|/\\]/.test(requestedId) || requestedId.length > 40)) {
      throw new Error('유효하지 않은 마일스톤 ID입니다. (공백, |, /, \\ 불가, 40자 이하)');
    }
    const id = requestedId && !milestones.some(m => m.id === requestedId) ? requestedId : `${phasePrefix}${maxNum + 1}`;
    const preds = input.predecessors || [];
    for (const pId of preds) {
      if (!milestones.some(m => m.id === pId)) {
        throw new Error(`선행 마일스톤 '${pId}'가 존재하지 않습니다. 현재 마일스톤 ID 목록: ${milestones.map(m => m.id).join(', ') || '없음'}`);
      }
      const cycle = findCyclePath(milestones, id, pId);
      if (cycle) {
        throw new Error(`순환 의존성 오류: '${pId} -> ${id}' 연결 시 순환(${cycle.join(' -> ')})이 발생합니다. predecessors에서 '${pId}'를 제외하고 다시 시도하세요.`);
      }
    }
    const now = new Date().toISOString();
    const fallbackOwner = loadIntegrationSecrets().currentUserName || '미지정';
    const rawOwners =
      Array.isArray(input.owners) && input.owners.length > 0
        ? input.owners
        : [input.owner || fallbackOwner];
    const ownerFields = buildOwnersFields(rawOwners, Array.isArray(input.owners) && input.owners.length > 1);
    const created = {
      id,
      title: input.title.trim(),
      owner: ownerFields.owner,
      ...(ownerFields.owners ? { owners: ownerFields.owners } : {}),
      status: input.status || 'on_track',
      startDate: input.startDate,
      endDate: input.isDiamond ? input.startDate : input.endDate,
      isDiamond: Boolean(input.isDiamond),
      predecessors: preds,
      ...(input.stage ? { stage: input.stage } : {}),
      ...(input.phase ? { phase: input.phase } : {}),
      ...(typeof input.category === 'string' && input.category.trim() ? { category: input.category.trim() } : {}),
      ...(typeof input.ganttOrder === 'number' && Number.isFinite(input.ganttOrder) ? { ganttOrder: input.ganttOrder } : {}),
      briefing: input.briefing || '',
      subtasks: [{ id: `st-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, title: '세부 실행 계획 수립', done: false }],
      blockers: [],
      updatedAt: now
    };
    const next = [...milestones, created];
    const preDates = {};
    milestones.forEach(m => { preDates[m.id] = { startDate: m.startDate, endDate: m.endDate }; });
    if (preds.length > 0) propagateCascade(next, preds, preDates);
    let finalMilestone = next.find(m => m.id === id) || created;
    const syncWarnings = [];

    if (input.syncToGitHub) {
      const cfg = loadIntegrationSecrets();
      if (cfg.github.token && cfg.github.repo) {
        try {
          const ghRes = await pushMilestoneToGitHubOnServer(cfg.github.token, cfg.github.repo, finalMilestone, next);
          finalMilestone = {
            ...finalMilestone,
            githubIssueNumber: ghRes.issueNumber,
            githubIssueUrl: ghRes.issueUrl,
            githubUpdatedAt: ghRes.updatedAt || new Date().toISOString(),
            githubSyncedHash: ghRes.syncedHash,
            externalSyncSource: 'github'
          };
          finalMilestone.baseSnapshot = createBaseSnapshot(finalMilestone);
        } catch (err) {
          syncWarnings.push(`GitHub 반영 실패: ${err.message}`);
        }
      } else {
        syncWarnings.push('GitHub 연동 설정이 없어 반영을 건너뛰었습니다.');
      }
    }

    if (input.syncToNotion) {
      const cfg = loadIntegrationSecrets();
      if (cfg.notion.token && cfg.notion.databaseId) {
        try {
          const ntRes = await pushMilestoneToNotionOnServer(cfg.notion.token, cfg.notion.databaseId, finalMilestone);
          finalMilestone = {
            ...finalMilestone,
            notionPageId: ntRes.pageId,
            notionPageUrl: ntRes.pageUrl,
            notionLastEditedTime: ntRes.lastEditedTime,
            notionSyncedHash: ntRes.syncedHash,
            externalSyncSource: finalMilestone.externalSyncSource || 'notion'
          };
          finalMilestone.baseSnapshot = createBaseSnapshot(finalMilestone);
        } catch (err) {
          syncWarnings.push(`Notion 반영 실패: ${err.message}`);
        }
      } else {
        syncWarnings.push('Notion 연동 설정이 없어 반영을 건너뛰었습니다.');
      }
    }

    const finalNext = next.map(m => (m.id === finalMilestone.id ? finalMilestone : m));
    replaceMilestonesInDoc(finalNext);
    return syncWarnings.length > 0 ? { ...finalMilestone, syncWarnings } : finalMilestone;
  },

  async simulateShift(milestoneId, deltaDays, mode = 'move') {
    const milestones = getMilestones();
    const cloned = JSON.parse(JSON.stringify(milestones));
    const target = cloned.find(m => m.id === milestoneId);
    if (!target) {
      throw new Error(`마일스톤 '${milestoneId}'를 찾을 수 없습니다. 유효한 ID: ${milestones.map(m => m.id).join(', ')}`);
    }
    const preDates = {};
    cloned.forEach(m => { preDates[m.id] = { startDate: m.startDate, endDate: m.endDate }; });
    if (mode === 'resize') {
      target.endDate = addDays(target.endDate, deltaDays);
      if (target.endDate < target.startDate) target.endDate = target.startDate;
    } else {
      target.startDate = addDays(target.startDate, deltaDays);
      target.endDate = addDays(target.endDate, deltaDays);
    }
    const cascadeEffects = propagateCascade(cloned, [milestoneId], preDates);
    return {
      milestoneId,
      shiftedTarget: target,
      cascadeEffects,
      affectedMilestones: cloned.filter(m => m.id === milestoneId || cascadeEffects[m.id])
    };
  },

  async updateMilestone(milestoneId, patch) {
    const milestones = getMilestones();
    const cloned = JSON.parse(JSON.stringify(milestones));
    const idx = cloned.findIndex(m => m.id === milestoneId);
    if (idx === -1) {
      throw new Error(`마일스톤 '${milestoneId}'를 찾을 수 없습니다. 유효한 ID: ${milestones.map(m => m.id).join(', ')}`);
    }

    assertValidStage(patch.stage);
    assertValidPhase(patch.phase);

    if ('id' in patch && patch.id !== undefined && String(patch.id).trim() !== milestoneId) {
      throw new Error('마일스톤 ID는 update_milestone으로 변경할 수 없습니다. rename_milestone(또는 POST /api/milestones/:id/rename)을 사용하세요.');
    }

    if (patch.predecessors) {
      for (const pId of patch.predecessors) {
        if (!cloned.some(m => m.id === pId)) {
          throw new Error(`선행 마일스톤 '${pId}'가 존재하지 않습니다.`);
        }
        const cycle = findCyclePath(cloned, milestoneId, pId);
        if (cycle) {
          throw new Error(`${pId} -> ${milestoneId} 추가 시 ${cycle.join(' -> ')} 순환 의존성이 발생합니다. '${pId}' 대신 선행 관계가 없는 마일스톤을 지정하세요.`);
        }
      }
    }

    const preDates = {};
    cloned.forEach(m => { preDates[m.id] = { startDate: m.startDate, endDate: m.endDate }; });

    const { autoCascade = true, id: _ignoredId, ...fields } = patch;
    const cleanPatch = Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== undefined));
    const clearPhase = cleanPatch.phase === null;
    if (clearPhase) delete cleanPatch.phase;
    const clearCategory = cleanPatch.category === null || (typeof cleanPatch.category === 'string' && !cleanPatch.category.trim());
    if (clearCategory) delete cleanPatch.category;
    else if (typeof cleanPatch.category === 'string') cleanPatch.category = cleanPatch.category.trim();
    const resolvedOwners = resolveOwnersPatch(cloned[idx], cleanPatch);
    let nextMilestone = {
      ...cloned[idx],
      ...cleanPatch,
      updatedAt: new Date().toISOString()
    };
    if (clearPhase) delete nextMilestone.phase;
    if (clearCategory) delete nextMilestone.category;
    if (resolvedOwners) nextMilestone = applyOwnersFields(nextMilestone, resolvedOwners);
    cloned[idx] = nextMilestone;

    let cascadeEffects = {};
    if (autoCascade && (cleanPatch.startDate || cleanPatch.endDate || cleanPatch.predecessors)) {
      cascadeEffects = propagateCascade(cloned, [milestoneId], preDates);
    }
    const saved = replaceMilestonesInDoc(cloned);
    return { milestone: saved.find(m => m.id === milestoneId) || cloned[idx], cascadeEffects };
  },

  async reorderMilestones({ milestoneId, beforeId, targetIndex, deltaRows, orderedIds } = {}) {
    const milestones = getMilestones();
    const now = new Date().toISOString();

    if (Array.isArray(orderedIds)) {
      if (milestoneId !== undefined || beforeId !== undefined || targetIndex !== undefined || deltaRows !== undefined) {
        throw new Error('orderedIds는 milestoneId/beforeId/targetIndex/deltaRows와 함께 지정할 수 없습니다.');
      }
      if (orderedIds.length === 0) {
        throw new Error('orderedIds는 비어 있을 수 없습니다.');
      }
      const seen = new Set();
      const byId = new Map(milestones.map(m => [m.id, m]));
      for (const id of orderedIds) {
        if (!byId.has(id)) {
          throw new Error(`마일스톤 '${id}'를 찾을 수 없습니다. 유효한 ID: ${milestones.map(m => m.id).join(', ')}`);
        }
        if (seen.has(id)) {
          throw new Error(`orderedIds에 중복된 ID '${id}'가 있습니다.`);
        }
        seen.add(id);
      }
      const arranged = [
        ...orderedIds.map(id => byId.get(id)),
        ...milestones.filter(m => !seen.has(m.id))
      ];
      let anyChanged = false;
      const next = arranged.map((m, i) => {
        const nextOrder = (i + 1) * GANTT_ORDER_STEP;
        const prevIdx = milestones.findIndex(item => item.id === m.id);
        const changed = prevIdx !== i || m.ganttOrder !== nextOrder;
        if (changed) anyChanged = true;
        return changed ? { ...m, ganttOrder: nextOrder, updatedAt: now } : m;
      });
      if (!anyChanged) {
        return { changed: false, milestones };
      }
      const saved = replaceMilestonesInDoc(next);
      return { changed: true, milestones: saved };
    }

    if (!milestoneId) {
      throw new Error('milestoneId 또는 orderedIds를 지정해야 합니다.');
    }
    if (!milestones.some(m => m.id === milestoneId)) {
      throw new Error(`마일스톤 '${milestoneId}'를 찾을 수 없습니다. 유효한 ID: ${milestones.map(m => m.id).join(', ')}`);
    }

    let resolvedBeforeId;
    if (beforeId !== undefined) {
      if (beforeId !== null && !milestones.some(m => m.id === beforeId)) {
        throw new Error(`대상 beforeId '${beforeId}'를 찾을 수 없습니다.`);
      }
      resolvedBeforeId = beforeId;
    } else if (typeof targetIndex === 'number' && Number.isFinite(targetIndex)) {
      const others = milestones.filter(m => m.id !== milestoneId);
      const clamped = Math.max(0, Math.min(others.length, Math.trunc(targetIndex)));
      resolvedBeforeId = clamped < others.length ? others[clamped].id : null;
    } else if (typeof deltaRows === 'number' && Number.isFinite(deltaRows)) {
      const curIdx = milestones.findIndex(m => m.id === milestoneId);
      const others = milestones.filter(m => m.id !== milestoneId);
      const nextIdx = Math.max(0, Math.min(others.length, curIdx + Math.trunc(deltaRows)));
      resolvedBeforeId = nextIdx < others.length ? others[nextIdx].id : null;
    } else {
      throw new Error('beforeId, targetIndex, deltaRows 또는 orderedIds 중 하나를 지정해야 합니다.');
    }

    const reordered = planGanttMove(milestones, milestoneId, resolvedBeforeId, now);
    if (!reordered) {
      return { changed: false, milestones };
    }
    const saved = replaceMilestonesInDoc(reordered);
    return { changed: true, milestones: saved };
  },

  async renameMilestone(oldId, newId) {
    const milestones = getMilestones();
    const target = milestones.find(m => m.id === oldId);
    if (!target) {
      throw new Error(`마일스톤 '${oldId}'를 찾을 수 없습니다. 유효한 ID: ${milestones.map(m => m.id).join(', ') || '없음'}`);
    }
    const trimmed = String(newId ?? '').trim();
    const validationError = validateMilestoneId(trimmed, milestones.map(m => m.id), oldId);
    if (validationError) {
      throw new Error(validationError);
    }
    if (trimmed === oldId) {
      return { changed: false, oldId, newId: oldId, milestone: target, updatedPredecessorCount: 0, movedPlanDocCount: 0 };
    }

    const now = new Date().toISOString();
    const changedMilestones = [];
    let updatedPredecessorCount = 0;
    for (const m of milestones) {
      const preds = m.predecessors || [];
      const hasRef = preds.includes(oldId);
      const nextPreds = hasRef ? preds.map(p => (p === oldId ? trimmed : p)) : preds;
      if (m.id === oldId) {
        changedMilestones.push({ ...m, id: trimmed, predecessors: nextPreds, updatedAt: now });
      } else if (hasRef) {
        updatedPredecessorCount += 1;
        changedMilestones.push({ ...m, predecessors: nextPreds, updatedAt: now });
      }
    }

    const doc = getLiveDoc();
    const yMilestones = doc.getMap('milestones');
    const yPlanDocs = doc.getMap('planDocs');
    const oldPrefix = `${oldId}|`;
    let movedPlanDocCount = 0;

    doc.transact(() => {
      yMilestones.delete(oldId);
      writeMilestones(Y, yMilestones, changedMilestones, { removeMissing: false });
      const moves = [];
      yPlanDocs.forEach((value, key) => {
        if (key.startsWith(oldPrefix)) moves.push([key, value]);
      });
      for (const [key, value] of moves) {
        yPlanDocs.delete(key);
        yPlanDocs.set(`${trimmed}|${key.slice(oldPrefix.length)}`, value);
        movedPlanDocCount += 1;
      }
    });
    persistYDoc(currentRoom(), doc);

    const saved = getMilestones();
    return {
      changed: true,
      oldId,
      newId: trimmed,
      milestone: saved.find(m => m.id === trimmed) || changedMilestones.find(m => m.id === trimmed),
      updatedPredecessorCount,
      movedPlanDocCount
    };
  },

  async deleteMilestone(milestoneId) {
    const milestones = getMilestones();
    if (!milestones.some(m => m.id === milestoneId)) {
      throw new Error(`마일스톤 '${milestoneId}'를 찾을 수 없습니다. 유효한 ID: ${milestones.map(m => m.id).join(', ') || '없음'}`);
    }
    const now = new Date().toISOString();
    const updatedPredecessors = [];
    for (const m of milestones) {
      if (m.id === milestoneId) continue;
      const preds = m.predecessors || [];
      if (preds.includes(milestoneId)) {
        updatedPredecessors.push({ ...m, predecessors: preds.filter(p => p !== milestoneId), updatedAt: now });
      }
    }

    const doc = getLiveDoc();
    const yMilestones = doc.getMap('milestones');
    const yPlanDocs = doc.getMap('planDocs');
    const prefix = `${milestoneId}|`;
    let removedPlanDocCount = 0;

    doc.transact(() => {
      yMilestones.delete(milestoneId);
      if (updatedPredecessors.length > 0) {
        writeMilestones(Y, yMilestones, updatedPredecessors, { removeMissing: false });
      }
      const keysToDelete = [];
      yPlanDocs.forEach((_, key) => {
        if (key.startsWith(prefix)) keysToDelete.push(key);
      });
      for (const key of keysToDelete) {
        yPlanDocs.delete(key);
        removedPlanDocCount += 1;
      }
    });
    persistYDoc(currentRoom(), doc);

    return {
      deletedId: milestoneId,
      remaining: getMilestones().length,
      updatedPredecessorCount: updatedPredecessors.length,
      removedPlanDocCount
    };
  },

  async manageSubtask({ milestoneId, action, subtaskId, title, done }) {
    const milestones = getMilestones();
    const idx = milestones.findIndex(m => m.id === milestoneId);
    if (idx === -1) throw new Error(`마일스톤 '${milestoneId}'를 찾을 수 없습니다.`);
    const target = { ...milestones[idx], subtasks: [...(milestones[idx].subtasks || [])] };
    if (action === 'add') {
      if (!title) throw new Error('서브태스크 추가 시 title이 필요합니다.');
      target.subtasks.push({
        id: `st-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        title: title.trim(),
        done: Boolean(done)
      });
    } else if (action === 'toggle') {
      target.subtasks = target.subtasks.map(s => (s.id === subtaskId ? { ...s, done: done ?? !s.done } : s));
    } else if (action === 'delete') {
      target.subtasks = target.subtasks.filter(s => s.id !== subtaskId);
    }
    target.updatedAt = new Date().toISOString();
    milestones[idx] = target;
    replaceMilestonesInDoc(milestones);
    return target;
  },

  async manageBlocker({ milestoneId, action, blockerId, tag, category, mention, author, message }) {
    const milestones = getMilestones();
    const idx = milestones.findIndex(m => m.id === milestoneId);
    if (idx === -1) throw new Error(`마일스톤 '${milestoneId}'를 찾을 수 없습니다.`);
    const target = { ...milestones[idx], blockers: [...(milestones[idx].blockers || [])] };
    if (action === 'add') {
      if (!message) throw new Error('블로커 등록 시 message가 필요합니다.');
      target.blockers.unshift({
        id: `b-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        tag: tag || '블로커 발생',
        category: category || '일반',
        mention: mention || 'PM',
        author: author || loadIntegrationSecrets().currentUserName || '알 수 없음',
        message,
        createdAt: new Date().toISOString(),
        resolved: false
      });
      if ((tag || '블로커 발생') === '블로커 발생' && target.status === 'on_track') {
        target.status = 'at_risk';
      }
    } else if (action === 'resolve') {
      target.blockers = target.blockers.map(b => (b.id === blockerId ? { ...b, resolved: true } : b));
    }
    target.updatedAt = new Date().toISOString();
    milestones[idx] = target;
    replaceMilestonesInDoc(milestones);
    return target;
  },

  async manageGitHubIssueLinks({ milestoneId, action, issue }) {
    const cfg = loadIntegrationSecrets();
    const findTarget = () => {
      const milestones = getMilestones();
      const idx = milestones.findIndex(m => m.id === milestoneId);
      if (idx === -1) throw new Error(`마일스톤 '${milestoneId}'를 찾을 수 없습니다.`);
      return { milestones, idx, target: milestones[idx] };
    };
    const sameIssue = (ref) => (i) => i.number === ref.number && i.repo.toLowerCase() === ref.repo.toLowerCase();

    const save = (linkedGitHubIssues) => {
      // Re-read so a GitHub request in flight does not overwrite edits made meanwhile.
      const { milestones, idx, target } = findTarget();
      const next = { ...target, linkedGitHubIssues, updatedAt: new Date().toISOString() };
      milestones[idx] = next;
      replaceMilestonesInDoc(milestones);
      return next;
    };

    if (action === 'refresh') {
      const linked = findTarget().target.linkedGitHubIssues || [];
      const results = await Promise.allSettled(
        linked.map(i => fetchLinkedGitHubIssueOnServer(cfg.github.token, i.repo, i.number))
      );
      const fresh = new Map();
      for (const r of results) {
        if (r.status === 'fulfilled') fresh.set(`${r.value.repo.toLowerCase()}#${r.value.number}`, r.value);
      }
      const current = findTarget().target.linkedGitHubIssues || [];
      return save(current.map(i => {
        const next = fresh.get(`${i.repo.toLowerCase()}#${i.number}`);
        return next ? { ...i, title: next.title, state: next.state, url: next.url, refreshedAt: next.refreshedAt } : i;
      }));
    }

    const ref = parseGitHubIssueRef(issue, cfg.github.repo);
    if (!ref) {
      throw new Error('issue에는 이슈 번호(#12), owner/repo#12 또는 이슈 URL이 필요합니다. 번호만 쓰려면 GitHub 저장소가 설정되어 있어야 합니다.');
    }

    if (action === 'unlink') {
      const current = findTarget().target.linkedGitHubIssues || [];
      if (!current.some(sameIssue(ref))) throw new Error(`${ref.repo}#${ref.number}은 연결되어 있지 않습니다.`);
      return save(current.filter(i => !sameIssue(ref)(i)));
    }

    if (action !== 'link') throw new Error(`지원하지 않는 action입니다: ${action}`);
    const before = findTarget().target;
    if (before.githubIssueNumber === ref.number && cleanRepo(cfg.github.repo || '').toLowerCase() === ref.repo.toLowerCase()) {
      throw new Error(`#${ref.number}은 이미 이 태스크와 동기화 중인 대표 이슈입니다.`);
    }
    if ((before.linkedGitHubIssues || []).some(sameIssue(ref))) {
      throw new Error(`${ref.repo}#${ref.number}은 이미 연결되어 있습니다.`);
    }
    const fetched = await fetchLinkedGitHubIssueOnServer(cfg.github.token, ref.repo, ref.number);
    const current = findTarget().target.linkedGitHubIssues || [];
    if (current.some(sameIssue(ref))) throw new Error(`${ref.repo}#${ref.number}은 이미 연결되어 있습니다.`);
    return save([
      ...current,
      { ...fetched, linkedBy: cfg.currentUserName || undefined, linkedAt: new Date().toISOString() }
    ]);
  },

  async syncGitHub({ mode = 'bidirectional', selectedIds, policy = 'latest', pushLocalChanges = true } = {}) {
    const cfg = loadIntegrationSecrets();
    if (!cfg.github.token || !cfg.github.repo) {
      throw new Error('GitHub 토큰 또는 저장소가 설정되지 않았습니다. 앱 설정 또는 secrets.local.json/환경변수를 확인하세요.');
    }
    const milestones = getMilestones();
    if (mode === 'preview') {
      return previewGitHubOnServer(cfg.github.token, cfg.github.repo, milestones, 'Hotaru', policy);
    }
    if (mode === 'pull') {
      const preview = await previewGitHubOnServer(cfg.github.token, cfg.github.repo, milestones, 'Hotaru', policy);
      const selectedSet = selectedIds && selectedIds.length > 0 ? new Set(selectedIds) : null;
      const toApply = preview.pullItems.filter(item => !selectedSet || selectedSet.has(item.id));
      const working = JSON.parse(JSON.stringify(milestones));
      for (const item of toApply) {
        if (!item.proposedMilestone) continue;
        const stamped = {
          ...item.proposedMilestone,
          githubSyncedHash: computeMilestoneSyncHash(item.proposedMilestone),
          baseSnapshot: createBaseSnapshot(item.proposedMilestone),
          updatedAt: new Date().toISOString()
        };
        const idx = working.findIndex(m => m.id === stamped.id || (stamped.githubIssueNumber && m.githubIssueNumber === stamped.githubIssueNumber));
        if (idx !== -1) working[idx] = stamped;
        else working.push(stamped);
      }
      replaceMilestonesInDoc(working);
      return { mergedMilestones: working, importedCount: toApply.filter(i => i.action === 'create').length, updatedCount: toApply.filter(i => i.action !== 'create').length, pushedCount: 0 };
    }
    if (mode === 'push') {
      const res = await pushSelectedToGitHubOnServer(cfg.github.token, cfg.github.repo, milestones, selectedIds);
      replaceMilestonesInDoc(res.mergedMilestones);
      return { ...res, importedCount: 0, updatedCount: 0 };
    }
    const res = await syncGitHubOnServer(cfg.github.token, cfg.github.repo, milestones, 'Hotaru', policy, pushLocalChanges);
    replaceMilestonesInDoc(res.mergedMilestones);
    return res;
  },

  async syncNotion({ mode, selectedIds, policy = 'latest' }) {
    const cfg = loadIntegrationSecrets();
    if (!cfg.notion.token || !cfg.notion.databaseId) {
      throw new Error('Notion 토큰 또는 Database ID가 설정되지 않았습니다.');
    }
    const milestones = getMilestones();
    if (mode === 'preview_pull') {
      lastNotionPreview = await previewNotionOnServer(cfg.notion.token, cfg.notion.databaseId, milestones, 'Hotaru', policy);
      return lastNotionPreview;
    }
    if (mode === 'apply_pull') {
      if (!lastNotionPreview) {
        lastNotionPreview = await previewNotionOnServer(cfg.notion.token, cfg.notion.databaseId, milestones, 'Hotaru', policy);
      }
      const toApply = lastNotionPreview.items.filter(item => {
        if (item.validationErrors.length > 0 || item.action === 'unchanged') return false;
        return !selectedIds || selectedIds.length === 0 || selectedIds.includes(item.id);
      });
      const working = JSON.parse(JSON.stringify(milestones));
      const preDates = {};
      working.forEach(m => { preDates[m.id] = { startDate: m.startDate, endDate: m.endDate }; });
      const changedIds = [];
      for (const item of toApply) {
        const stamped = {
          ...item.proposedMilestone,
          notionSyncedHash: computeMilestoneSyncHash(item.proposedMilestone),
          baseSnapshot: createBaseSnapshot(item.proposedMilestone),
          updatedAt: new Date().toISOString()
        };
        const idx = working.findIndex(m => m.id === stamped.id || (stamped.notionPageId && m.notionPageId === stamped.notionPageId));
        if (idx !== -1) working[idx] = stamped;
        else working.push(stamped);
        changedIds.push(stamped.id);
      }
      const cascadeInfo = changedIds.length > 0 ? propagateCascade(working, changedIds, preDates) : {};
      replaceMilestonesInDoc(working);
      return { appliedCount: changedIds.length, cascadeInfo };
    }
    if (mode === 'push_app') {
      const res = selectedIds && selectedIds.length > 0
        ? await pushSelectedToNotionOnServer(cfg.notion.token, cfg.notion.databaseId, milestones, selectedIds)
        : await pushAllToNotionOnServer(cfg.notion.token, cfg.notion.databaseId, milestones);
      replaceMilestonesInDoc(res.updatedMilestones);
      return { pushedCount: res.pushedCount };
    }
    throw new Error(`지원하지 않는 Notion sync mode: ${mode}`);
  }
};

// --- HTTP Helpers ---
function tokenMatches(candidate) {
  if (!candidate) return false;
  const a = Buffer.from(String(candidate));
  const b = Buffer.from(SYNC_API_TOKEN);
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * HTTP requests must use `Authorization: Bearer <token>`.
 * The `?token=` query form is accepted only for WebSocket upgrades, because browsers cannot set headers there.
 */
// Requests that arrive through a tunnel/reverse proxy (Cloudflare Tunnel) reach a loopback-bound server
// as local connections, so a missing token must not turn into open access for them.
function isProxiedRequest(req) {
  return Boolean(req.headers['cf-connecting-ip'] || req.headers['cf-ray'] || req.headers['x-forwarded-for']);
}

const AUTH_FAIL_LIMIT = 20;
const AUTH_FAIL_WINDOW_MS = 60_000;
const authFailures = new Map();

function clientKey(req) {
  const remote = req.socket?.remoteAddress || '';
  const forwarded = req.headers['cf-connecting-ip'];
  return isLoopbackAddress(remote) && forwarded ? String(forwarded) : remote;
}

function isLoopbackAddress(address) {
  return address === '127.0.0.1' || address === '::1' || address === '::ffff:127.0.0.1';
}

function isAuthRateLimited(req) {
  const entry = authFailures.get(clientKey(req));
  if (!entry) return false;
  if (Date.now() > entry.resetAt) {
    authFailures.delete(clientKey(req));
    return false;
  }
  return entry.count >= AUTH_FAIL_LIMIT;
}

function recordAuthFailure(req) {
  const key = clientKey(req);
  const now = Date.now();
  const entry = authFailures.get(key);
  if (!entry || now > entry.resetAt) {
    authFailures.set(key, { count: 1, resetAt: now + AUTH_FAIL_WINDOW_MS });
  } else {
    entry.count += 1;
  }
  if (authFailures.size > 1000) {
    for (const [k, v] of authFailures) if (now > v.resetAt) authFailures.delete(k);
  }
}

function isAuthorized(req, { allowQueryToken = false } = {}) {
  if (!SYNC_API_TOKEN) return !isProxiedRequest(req);
  const auth = req.headers.authorization || '';
  if (auth.startsWith('Bearer ') && tokenMatches(auth.slice('Bearer '.length).trim())) return true;
  if (allowQueryToken) {
    try {
      const url = new URL(req.url || '/', 'http://localhost');
      if (tokenMatches(url.searchParams.get('token'))) return true;
    } catch {}
  }
  return false;
}

function isAllowedOrigin(req) {
  const origin = req.headers.origin;
  return !origin || ALLOWED_ORIGINS.has(origin);
}

function applyCorsHeaders(req, res) {
  const origin = req.headers.origin;
  if (!origin || !ALLOWED_ORIGINS.has(origin)) return;
  res.setHeader('Access-Control-Allow-Origin', origin);
  res.setHeader('Vary', 'Origin');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, Mcp-Session-Id, X-Hotaru-Room');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, DELETE, OPTIONS');
}

function sendJson(res, status, payload) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(payload));
}

async function readJsonBody(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  return raw ? JSON.parse(raw) : {};
}

// --- Streamable HTTP MCP Session Store ---
const mcpTransports = new Map();
// The room a session was opened for; later requests of the session keep acting on it.
const mcpSessionRooms = new Map();

async function handleMcpRequest(req, res, hasExplicitRoom = false) {
  const sessionId = req.headers['mcp-session-id'];
  if (sessionId && mcpTransports.has(sessionId)) {
    const transport = mcpTransports.get(sessionId);
    const body = req.method === 'POST' ? await readJsonBody(req) : undefined;
    await roomContext.run(mcpSessionRooms.get(sessionId) || ROOM_NAME, () => transport.handleRequest(req, res, body));
    return;
  }

  if (req.method === 'POST') {
    const body = await readJsonBody(req);
    const sessionRoom = hasExplicitRoom ? currentRoom() : resolveDefaultMcpRoom();
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: () => randomUUID(),
      onsessioninitialized: (sid) => {
        mcpTransports.set(sid, transport);
        mcpSessionRooms.set(sid, sessionRoom);
      }
    });
    transport.onclose = () => {
      if (transport.sessionId) {
        mcpTransports.delete(transport.sessionId);
        mcpSessionRooms.delete(transport.sessionId);
      }
    };
    const mcpServer = new McpServer({ name: 'hotaru-mcp', version: '1.0.0' });
    registerHotaruMcpTools(mcpServer, backend);
    await mcpServer.connect(transport);
    await roomContext.run(sessionRoom, () => transport.handleRequest(req, res, body));
    return;
  }

  sendJson(res, 400, { error: '유효한 MCP 세션 ID가 없거나 초기화되지 않았습니다.' });
}

// --- HTTP Server ---
const server = http.createServer(async (req, res) => {
  // Block drive-by requests from arbitrary web pages (incl. DNS rebinding) before doing anything else.
  if (!isAllowedOrigin(req)) {
    return sendJson(res, 403, { error: 'Origin not allowed' });
  }
  applyCorsHeaders(req, res);

  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  const pathname = url.pathname;

  if (pathname === '/' || pathname === '/api/health') {
    return sendJson(res, 200, {
      ok: true,
      service: 'Hotaru Tailscale Sync & MCP Host',
      authEnabled: Boolean(SYNC_API_TOKEN),
      mcpEndpoint: '/mcp'
    });
  }

  if (pathname.startsWith('/api/') || pathname === '/mcp') {
    if (isAuthRateLimited(req)) {
      return sendJson(res, 429, { error: '인증 실패가 너무 많습니다. 잠시 후 다시 시도하세요.' });
    }
    if (!isAuthorized(req)) {
      recordAuthFailure(req);
      return sendJson(res, 401, { error: 'Bearer SYNC_API_TOKEN 인증이 필요합니다.' });
    }
  }

  try {
    roomContext.enterWith(resolveRequestRoom(req, url));

    if (pathname === '/api/projects' && req.method === 'GET') {
      return sendJson(res, 200, { defaultRoom: ROOM_NAME, projects: listProjectRooms() });
    }

    const deleteProjectMatch = pathname.match(/^\/api\/projects\/([^/]+)$/);
    if (deleteProjectMatch && req.method === 'DELETE') {
      const targetRoom = decodeURIComponent(deleteProjectMatch[1]);
      if (!ROOM_NAME_PATTERN.test(targetRoom)) {
        return sendJson(res, 400, { error: '유효하지 않은 room 이름입니다.' });
      }
      const confirm = (url.searchParams.get('confirm') || '').trim();
      if (confirm !== targetRoom) {
        return sendJson(res, 400, { error: '삭제 확인을 위해 confirm 쿼리에 방 이름을 정확히 입력하세요.' });
      }
      deleteRoomData(targetRoom);
      return sendJson(res, 200, { ok: true, deletedRoom: targetRoom });
    }

    if (pathname === '/api/room/file-link' && req.method === 'GET') {
      return sendJson(res, 200, inspectRoomFileLink(currentRoom()));
    }

    if (pathname === '/api/room/file-link' && req.method === 'POST') {
      const body = await readJsonBody(req);
      if (body.clear) {
        saveRoomFileLink(currentRoom(), null);
      } else {
        saveRoomFileLink(currentRoom(), body);
      }
      return sendJson(res, 200, inspectRoomFileLink(currentRoom()));
    }

    if (pathname === '/api/room/replace' && req.method === 'POST') {
      const body = await readJsonBody(req);
      if (!Array.isArray(body.milestones)) {
        return sendJson(res, 400, { error: 'milestones 배열이 필요합니다.' });
      }
      const result = replaceRoomSnapshot(currentRoom(), body);
      return sendJson(res, 200, result);
    }

    if (pathname === '/mcp') {
      const hasExplicitRoom = Boolean((url && url.searchParams.get('room')) || req.headers['x-hotaru-room']);
      await handleMcpRequest(req, res, hasExplicitRoom);
      return;
    }

    if (pathname === '/api/discord/config' && req.method === 'GET') {
      return sendJson(res, 200, await backend.getDiscordConfig());
    }

    if (pathname === '/api/discord/config' && req.method === 'POST') {
      return sendJson(res, 200, await backend.saveDiscordConfig(await readJsonBody(req)));
    }

    if (pathname === '/api/discord/test' && req.method === 'POST') {
      return sendJson(res, 200, await backend.testDiscord());
    }

    if (pathname === '/api/discord/notify' && req.method === 'POST') {
      return sendJson(res, 200, await backend.notifyDiscord(await readJsonBody(req)));
    }

    if (pathname === '/api/discord/task-setting' && req.method === 'POST') {
      return sendJson(res, 200, { milestone: await backend.setTaskNotification(await readJsonBody(req)) });
    }

    if (pathname === '/api/briefing' && req.method === 'GET') {
      const markdown = await backend.getBriefingMarkdown();
      const dividers = await backend.listDividers();
      return sendJson(res, 200, { markdown, dividers });
    }

    if (pathname === '/api/dividers' && req.method === 'GET') {
      const dividers = await backend.listDividers();
      return sendJson(res, 200, { dividers });
    }

    if (pathname === '/api/dividers' && req.method === 'POST') {
      const result = await backend.createDivider(await readJsonBody(req));
      return sendJson(res, 201, result);
    }

    if (pathname.startsWith('/api/dividers/') && req.method === 'PATCH') {
      const id = decodeURIComponent(pathname.slice('/api/dividers/'.length));
      const result = await backend.updateDivider(id, await readJsonBody(req));
      return sendJson(res, 200, result);
    }

    if (pathname.startsWith('/api/dividers/') && req.method === 'DELETE') {
      const id = decodeURIComponent(pathname.slice('/api/dividers/'.length));
      const result = await backend.deleteDivider(id);
      return sendJson(res, 200, result);
    }

    if (pathname === '/api/plan-doc-snapshot' && req.method === 'POST') {
      const { milestoneId, path: docPath, snapshot } = await readJsonBody(req);
      if (typeof milestoneId !== 'string' || typeof docPath !== 'string' ||
          (snapshot !== null && (!snapshot || snapshot.path !== docPath || typeof snapshot.body !== 'string' || snapshot.body.length > 200000))) {
        return sendJson(res, 400, { error: '유효하지 않은 계획 문서 스냅샷입니다.' });
      }
      await backend.setPlanDocSnapshot(milestoneId, docPath, snapshot);
      return sendJson(res, 200, { ok: true });
    }

    if (pathname === '/api/milestones' && req.method === 'GET') {
      let items = getMilestones();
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
      return sendJson(res, 200, { milestones: items });
    }

    if (pathname === '/api/milestones/reorder' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const result = await backend.reorderMilestones(body);
      return sendJson(res, 200, result);
    }

    if (pathname === '/api/milestones' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const created = await backend.createMilestone(body);
      return sendJson(res, 201, { milestone: created });
    }

    if (pathname === '/api/simulate' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const sim = await backend.simulateShift(body.milestoneId, Number(body.deltaDays || 0), body.mode || 'move');
      return sendJson(res, 200, sim);
    }

    const renameMatch = pathname.match(/^\/api\/milestones\/([^/]+)\/rename$/);
    if (renameMatch && req.method === 'POST') {
      const oldId = decodeURIComponent(renameMatch[1]);
      const body = await readJsonBody(req);
      const result = await backend.renameMilestone(oldId, body.newId);
      return sendJson(res, 200, result);
    }

    const milestoneMatch = pathname.match(/^\/api\/milestones\/([^/]+)$/);
    if (milestoneMatch) {
      const id = decodeURIComponent(milestoneMatch[1]);
      if (req.method === 'PATCH') {
        const body = await readJsonBody(req);
        const updated = await backend.updateMilestone(id, body);
        return sendJson(res, 200, updated);
      }
      if (req.method === 'DELETE') {
        const deleted = await backend.deleteMilestone(id);
        return sendJson(res, 200, deleted);
      }
    }

    if (pathname === '/api/subtasks' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const updated = await backend.manageSubtask(body);
      return sendJson(res, 200, { milestone: updated });
    }

    if (pathname === '/api/blockers' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const updated = await backend.manageBlocker(body);
      return sendJson(res, 200, { milestone: updated });
    }

    if (pathname === '/api/github-issue-links' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const updated = await backend.manageGitHubIssueLinks(body);
      return sendJson(res, 200, { milestone: updated });
    }

    if (pathname === '/api/integrations/config' && req.method === 'POST') {
      const body = await readJsonBody(req);
      saveIntegrationSecrets(body);
      return sendJson(res, 200, { ok: true, saved: true });
    }

    if (pathname === '/api/integrations/status' && req.method === 'GET') {
      const cfg = loadIntegrationSecrets();
      return sendJson(res, 200, {
        ok: true,
        githubConfigured: Boolean(cfg.github.token && cfg.github.repo),
        githubRepo: cfg.github.repo || '',
        notionConfigured: Boolean(cfg.notion.token && cfg.notion.databaseId),
        projectName: cfg.projectName,
        currentUserName: cfg.currentUserName
      });
    }

    if (pathname === '/api/sync/github' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const result = await backend.syncGitHub(body);
      return sendJson(res, 200, result);
    }

    if (pathname === '/api/sync/notion/preview' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const result = await backend.syncNotion({ mode: 'preview_pull', policy: body.policy });
      return sendJson(res, 200, result);
    }

    if (pathname === '/api/sync/notion/apply' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const result = await backend.syncNotion({ mode: 'apply_pull', selectedIds: body.selectedIds, policy: body.policy });
      return sendJson(res, 200, result);
    }

    if (pathname === '/api/sync/notion/push' && req.method === 'POST') {
      const result = await backend.syncNotion({ mode: 'push_app' });
      return sendJson(res, 200, result);
    }

    sendJson(res, 404, { error: 'Not Found' });
  } catch (err) {
    sendJson(res, 400, { error: err?.message || 'Bad Request' });
  }
});

// --- WebSocket CRDT Server ---
const wss = new WebSocketServer({ noServer: true });

server.on('upgrade', (request, socket, head) => {
  if (!isAllowedOrigin(request)) {
    socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
    socket.destroy();
    return;
  }
  if (isAuthRateLimited(request)) {
    socket.write('HTTP/1.1 429 Too Many Requests\r\n\r\n');
    socket.destroy();
    return;
  }
  if (!isAuthorized(request, { allowQueryToken: true })) {
    recordAuthFailure(request);
    socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
    socket.destroy();
    return;
  }
  wss.handleUpgrade(request, socket, head, (ws) => {
    wss.emit('connection', ws, request);
  });
});

wss.on('connection', (conn, req) => {
  const originalOn = conn.on.bind(conn);
  conn.on = (event, listener) => {
    if (event === 'message') {
      return originalOn('message', (data, isBinary) => {
        if (!isBinary && data.toString() === 'ping') {
          if (conn.readyState === WebSocket.OPEN) conn.send('pong');
          return;
        }
        listener(data, isBinary);
      });
    }
    return originalOn(event, listener);
  };
  wsUtils.setupWSConnection(conn, req, { gc: true });
  const docName = (req.url || '').slice(1).split('?')[0];
  const liveDoc = docName ? wsUtils.docs?.get(docName) : null;
  if (liveDoc?.awareness?._checkInterval) {
    clearInterval(liveDoc.awareness._checkInterval);
    liveDoc.awareness._checkInterval = null;
  }
});

// Pre-bind default room on boot so persistence loads immediately
getLiveDoc(ROOM_NAME);

server.listen(PORT, HOST, () => {
  console.log(`[Hotaru Sync & MCP Server] listening on http://${HOST}:${PORT}`);
  console.log(`  - WebSocket CRDT : ws://${HOST}:${PORT}/${ROOM_NAME}`);
  console.log(`  - MCP Streamable : http://${HOST}:${PORT}/mcp`);
  console.log(`  - Data Directory : ${DATA_DIR}`);
  if (!SYNC_API_TOKEN) {
    console.log('  - Auth           : disabled (loopback only)');
  } else if (SYNC_TOKEN_GENERATED) {
    console.log(`  - Auth           : Bearer token required (generated, see ${TOKEN_FILE})`);
  } else {
    console.log('  - Auth           : Bearer token required (SYNC_API_TOKEN)');
  }
});
