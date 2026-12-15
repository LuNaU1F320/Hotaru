import {
  DISCORD_EVENTS,
  buildDiscordPayload,
  decideNotify,
  isValidWebhookUrl,
  normalizeDiscordConfig,
  sanitizeText
} from './shared/discord-notify.mjs';

const STORAGE_KEY_CONFIG = 'discord:config';
const STORAGE_KEY_LAST_STATUS = 'discord:lastStatus';
const STORAGE_KEY_PENDING = 'discord:pendingUpdates';
const DEFAULT_COALESCE_MS = 4000;

export function getCoalesceMs(env) {
  const raw = Number(env?.HOTARU_DISCORD_COALESCE_MS);
  return Number.isFinite(raw) && raw >= 0 ? raw : DEFAULT_COALESCE_MS;
}

export async function loadDiscordConfig(storage) {
  const raw = await storage.get(STORAGE_KEY_CONFIG);
  return normalizeDiscordConfig(raw);
}

export async function saveDiscordConfig(storage, config) {
  await storage.put(STORAGE_KEY_CONFIG, config);
}

export async function describeDiscordConfig(storage) {
  const [config, lastStatus] = await Promise.all([
    loadDiscordConfig(storage),
    storage.get(STORAGE_KEY_LAST_STATUS)
  ]);
  return {
    enabled: config.enabled,
    webhookConfigured: Boolean(config.webhookUrl),
    notifyCreate: config.notifyCreate,
    notifyUpdate: config.notifyUpdate,
    notifyBlocker: config.notifyBlocker,
    lastStatus: lastStatus || null
  };
}

export async function sendWebhookPayload(storage, webhookUrl, payload, attempt = 0) {
  try {
    const res = await fetch(webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    if (res.status === 429 && attempt < 1) {
      const body = await res.json().catch(() => ({}));
      const waitMs = Math.min(Math.max(Number(body?.retry_after) * 1000 || 2200, 500), 10000);
      await new Promise(r => setTimeout(r, waitMs));
      return sendWebhookPayload(storage, webhookUrl, payload, attempt + 1);
    }
    const status = { ok: res.ok, status: res.status, at: new Date().toISOString() };
    await storage.put(STORAGE_KEY_LAST_STATUS, status);
    return status;
  } catch {
    const status = { ok: false, status: 0, at: new Date().toISOString() };
    await storage.put(STORAGE_KEY_LAST_STATUS, status);
    return status;
  }
}

export async function updateDiscordConfig(storage, env, input = {}) {
  const current = await loadDiscordConfig(storage);
  const next = { ...current };
  if (typeof input.enabled === 'boolean') next.enabled = input.enabled;
  for (const key of ['notifyCreate', 'notifyUpdate', 'notifyBlocker']) {
    if (typeof input[key] === 'boolean') next[key] = input[key];
  }
  if (typeof input.webhookUrl === 'string') {
    const url = input.webhookUrl.trim();
    const extraPrefix = String(env?.HOTARU_DISCORD_URL_PREFIX || '');
    if (url && !isValidWebhookUrl(url, extraPrefix)) {
      throw new Error('디스코드 웹훅 주소 형식이 올바르지 않습니다. https://discord.com/api/webhooks/... 형식이어야 합니다.');
    }
    next.webhookUrl = url;
  }
  if (next.enabled && !next.webhookUrl) {
    throw new Error('웹훅 주소를 입력해야 디스코드 알림을 켤 수 있습니다.');
  }
  await saveDiscordConfig(storage, next);
  return describeDiscordConfig(storage);
}

export async function sendTestDiscord(storage, ctx, projectName) {
  const config = await loadDiscordConfig(storage);
  if (!config.webhookUrl) throw new Error('웹훅 주소가 설정되지 않았습니다.');
  const payload = {
    username: 'Hotaru',
    allowed_mentions: { parse: [] },
    embeds: [
      {
        title: '연결 테스트',
        description: `${sanitizeText(projectName || 'Hotaru', 80)} 프로젝트의 디스코드 알림이 연결되었습니다.`,
        color: 0x059669
      }
    ]
  };
  ctx.waitUntil(sendWebhookPayload(storage, config.webhookUrl, payload));
  return { queued: true };
}

export async function deliverDiscord(storage, ctx, { event, milestone, projectName, actor, changes, blockerId, note, source, force }) {
  const config = await loadDiscordConfig(storage);
  const decision = force
    ? config.enabled && config.webhookUrl
      ? { send: true }
      : { send: false, reason: 'disabled' }
    : decideNotify(config, event, milestone);
  if (!decision.send) return { queued: false, reason: decision.reason };

  let blocker;
  if (event === 'blocker') {
    const list = milestone.blockers || [];
    blocker = list.find(b => b.id === blockerId) || list.find(b => b.tag === '블로커 발생' && !b.resolved) || list[0];
  }
  const payload = buildDiscordPayload(event, milestone, {
    projectName: projectName || 'Hotaru',
    actor,
    changes,
    blocker,
    note,
    source
  });
  ctx.waitUntil(sendWebhookPayload(storage, config.webhookUrl, payload));
  return { queued: true };
}

export async function queueCoalescedUpdate(storage, env, scheduleAlarm, milestoneId, { actor, changes }) {
  const pending = (await storage.get(STORAGE_KEY_PENDING)) || {};
  const existing = pending[milestoneId] || { changes: [], actor: '', flushAt: 0 };
  for (const change of changes) {
    if (!existing.changes.includes(change)) existing.changes.push(change);
  }
  if (actor) existing.actor = actor;
  existing.flushAt = Date.now() + getCoalesceMs(env);
  pending[milestoneId] = existing;
  await storage.put(STORAGE_KEY_PENDING, pending);
  await scheduleAlarm(existing.flushAt);
}

/** Flushes all pending coalesced updates whose flushAt <= now. Returns the next earliest flushAt (or null). */
export async function flushDueDiscordUpdates(storage, ctx, getMilestoneById, projectName) {
  const pending = (await storage.get(STORAGE_KEY_PENDING)) || {};
  const keys = Object.keys(pending);
  if (keys.length === 0) return null;

  const now = Date.now();
  const remaining = {};
  let nextFlushAt = null;

  for (const milestoneId of keys) {
    const entry = pending[milestoneId];
    if (entry.flushAt <= now + 50) {
      const milestone = getMilestoneById(milestoneId);
      if (milestone) {
        await deliverDiscord(storage, ctx, {
          event: 'update',
          milestone,
          projectName,
          actor: entry.actor,
          changes: entry.changes,
          source: 'app',
          force: false
        });
      }
    } else {
      remaining[milestoneId] = entry;
      if (nextFlushAt === null || entry.flushAt < nextFlushAt) nextFlushAt = entry.flushAt;
    }
  }

  if (Object.keys(remaining).length === 0) {
    await storage.delete(STORAGE_KEY_PENDING);
  } else {
    await storage.put(STORAGE_KEY_PENDING, remaining);
  }
  return nextFlushAt;
}

export { DISCORD_EVENTS, decideNotify, sanitizeText };
