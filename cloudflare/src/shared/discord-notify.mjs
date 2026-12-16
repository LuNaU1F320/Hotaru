/**
 * Discord webhook notifications for the Sync server.
 *
 * The webhook URL never leaves the server: clients only ask the server to notify, and the server
 * decides (master switch, project defaults, per-task setting) and sends. Nothing here logs the URL.
 */

export const DISCORD_EVENTS = ['create', 'update', 'blocker'];

const WEBHOOK_PATTERN =
  /^https:\/\/(?:(?:canary|ptb)\.)?(?:discord|discordapp)\.com\/api\/(?:v\d+\/)?webhooks\/\d+\/[A-Za-z0-9._-]+$/;

/** `extraPrefix` lets tests (and only the host's own environment) point the sender at a local mock. */
export function isValidWebhookUrl(url, extraPrefix = '') {
  if (typeof url !== 'string' || url.length > 300) return false;
  return WEBHOOK_PATTERN.test(url) || Boolean(extraPrefix && url.startsWith(extraPrefix));
}

export function defaultDiscordConfig() {
  return { enabled: false, webhookUrl: '', notifyCreate: true, notifyUpdate: false, notifyBlocker: false };
}

/** Keeps only known fields with the right types; the webhook URL is validated by the caller. */
export function normalizeDiscordConfig(raw) {
  const base = defaultDiscordConfig();
  if (!raw || typeof raw !== 'object') return base;
  return {
    enabled: raw.enabled === true,
    webhookUrl: typeof raw.webhookUrl === 'string' ? raw.webhookUrl : '',
    notifyCreate: typeof raw.notifyCreate === 'boolean' ? raw.notifyCreate : base.notifyCreate,
    notifyUpdate: typeof raw.notifyUpdate === 'boolean' ? raw.notifyUpdate : base.notifyUpdate,
    notifyBlocker: typeof raw.notifyBlocker === 'boolean' ? raw.notifyBlocker : base.notifyBlocker
  };
}

/**
 * Whether an event should be sent. Create follows the project default only (a task has no setting
 * before it exists); update and blocker use the task's own setting when it has one.
 */
export function decideNotify(config, event, milestone) {
  if (!config.enabled || !config.webhookUrl) return { send: false, reason: 'disabled' };
  if (event === 'create') {
    return config.notifyCreate ? { send: true } : { send: false, reason: 'event_off' };
  }
  const taskSetting = milestone?.discordNotify?.[event === 'update' ? 'update' : 'blocker'];
  if (typeof taskSetting === 'boolean') {
    return taskSetting ? { send: true } : { send: false, reason: 'task_off' };
  }
  const projectDefault = event === 'update' ? config.notifyUpdate : config.notifyBlocker;
  return projectDefault ? { send: true } : { send: false, reason: 'event_off' };
}

export function sanitizeText(value, max) {
  const text = String(value ?? '')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
    // A zero-width space stops @everyone / @here / role mentions from being rendered as pings.
    .replace(/@(?=everyone|here|&)/gi, '@​')
    .trim();
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

const COLORS = { create: 0x4f46e5, update: 0x0284c7, blocker: 0xe11d48 };
const TITLES = { create: '태스크 등록', update: '태스크 수정', blocker: '블로커 발생' };

/** Builds the webhook payload. `allowed_mentions` is empty so no message can ping anyone. */
export function buildDiscordPayload(event, milestone, context = {}) {
  const projectName = sanitizeText(context.projectName || 'Hotaru', 80);
  const actor = sanitizeText(context.actor || '', 60);
  const fields = [];
  const owners = Array.isArray(milestone.owners) && milestone.owners.length > 0
    ? milestone.owners.map(o => String(o || '').trim()).filter(Boolean)
    : milestone.owner
    ? [String(milestone.owner).trim()]
    : [];
  const ownerSummary = owners.filter((o, i) => owners.indexOf(o) === i).join(', ');
  if (ownerSummary) fields.push({ name: '담당자', value: sanitizeText(ownerSummary, 100), inline: true });
  if (milestone.startDate && milestone.endDate) {
    fields.push({
      name: '기간',
      value: milestone.startDate === milestone.endDate ? milestone.startDate : `${milestone.startDate} ~ ${milestone.endDate}`,
      inline: true
    });
  }

  let description = '';
  if (event === 'update') {
    const changes = (context.changes || []).slice(0, 10).map(c => `• ${sanitizeText(c, 200)}`);
    description = changes.join('\n');
  } else if (event === 'blocker') {
    const blocker = context.blocker;
    if (blocker) {
      description = sanitizeText(blocker.message, 1000);
      if (blocker.mention) fields.push({ name: '멘션', value: sanitizeText(blocker.mention, 100), inline: true });
      if (blocker.category) fields.push({ name: '분류', value: sanitizeText(blocker.category, 100), inline: true });
    }
  }
  if (context.note) {
    description = [description, sanitizeText(context.note, 500)].filter(Boolean).join('\n\n');
  }

  const footerParts = [projectName];
  if (context.source === 'mcp') footerParts.push('AI 에이전트 요청');
  else if (actor) footerParts.push(actor);

  return {
    username: 'Hotaru',
    allowed_mentions: { parse: [] },
    embeds: [
      {
        title: sanitizeText(`${TITLES[event]} · ${milestone.id} ${milestone.title}`, 250),
        ...(description ? { description } : {}),
        color: COLORS[event],
        fields,
        footer: { text: footerParts.join(' · ') },
        timestamp: new Date().toISOString()
      }
    ]
  };
}

/**
 * Sends payloads one by one per webhook, at most ~28 a minute (Discord allows 30), waiting out a 429.
 * Failures are recorded in `lastStatus` and never thrown to callers.
 */
export class DiscordSender {
  constructor({ fetchImpl = globalThis.fetch, minIntervalMs = 2200, maxQueue = 50 } = {}) {
    this.fetchImpl = fetchImpl;
    this.minIntervalMs = minIntervalMs;
    this.maxQueue = maxQueue;
    this.queues = new Map();
    this.lastStatus = new Map();
  }

  enqueue(webhookUrl, payload, statusKey = webhookUrl) {
    let queue = this.queues.get(webhookUrl);
    if (!queue) {
      queue = { items: [], running: false };
      this.queues.set(webhookUrl, queue);
    }
    queue.items.push({ payload, statusKey });
    while (queue.items.length > this.maxQueue) queue.items.shift();
    if (!queue.running) void this.drain(webhookUrl, queue);
  }

  async drain(webhookUrl, queue) {
    queue.running = true;
    try {
      while (queue.items.length > 0) {
        const { payload, statusKey } = queue.items.shift();
        await this.sendOne(webhookUrl, payload, statusKey);
        if (queue.items.length > 0) await new Promise(r => setTimeout(r, this.minIntervalMs));
      }
    } finally {
      queue.running = false;
    }
  }

  async sendOne(webhookUrl, payload, statusKey, attempt = 0) {
    try {
      const res = await this.fetchImpl(webhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      if (res.status === 429 && attempt < 1) {
        const body = await res.json().catch(() => ({}));
        const waitMs = Math.min(Math.max(Number(body?.retry_after) * 1000 || this.minIntervalMs, 500), 30000);
        await new Promise(r => setTimeout(r, waitMs));
        return this.sendOne(webhookUrl, payload, statusKey, attempt + 1);
      }
      this.lastStatus.set(statusKey, { ok: res.ok, status: res.status, at: new Date().toISOString() });
    } catch {
      this.lastStatus.set(statusKey, { ok: false, status: 0, at: new Date().toISOString() });
    }
  }
}
