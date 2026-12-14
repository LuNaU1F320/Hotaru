import { fetchWithTimeout, toHttpBase } from './syncProbe';

export interface DiscordServerConfig {
  enabled: boolean;
  webhookConfigured: boolean;
  notifyCreate: boolean;
  notifyUpdate: boolean;
  notifyBlocker: boolean;
  lastStatus: { ok: boolean; status: number; at: string } | null;
}

export interface DiscordConfigInput {
  enabled?: boolean;
  /** Empty string clears the webhook; omit to keep the stored one. */
  webhookUrl?: string;
  notifyCreate?: boolean;
  notifyUpdate?: boolean;
  notifyBlocker?: boolean;
}

export interface DiscordNotifyRequest {
  event: 'create' | 'update' | 'blocker';
  milestoneId: string;
  actor?: string;
  changes?: string[];
  blockerId?: string;
}

export interface DiscordTarget {
  serverUrl: string;
  token: string;
  room: string;
}

async function request(target: DiscordTarget, route: string, method: 'GET' | 'POST', body?: unknown) {
  const base = toHttpBase(target.serverUrl);
  if (!base) throw new Error('서버 주소 형식이 올바르지 않습니다.');
  const res = await fetchWithTimeout(`${base}${route}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      'X-Hotaru-Room': target.room,
      ...(target.token.trim() ? { Authorization: `Bearer ${target.token.trim()}` } : {})
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) })
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 404) throw new Error('이 서버는 디스코드 알림을 지원하지 않습니다. (이 PC의 내장 서버에서 지원합니다)');
  if (!res.ok) throw new Error(data?.error || `HTTP ${res.status}`);
  return data;
}

/** Asks the server to notify. Failures are ignored on purpose: a notification must never disturb editing. */
export function requestDiscordNotify(target: DiscordTarget, payload: DiscordNotifyRequest): void {
  void request(target, '/api/discord/notify', 'POST', payload).catch(() => {});
}

export function fetchDiscordConfig(target: DiscordTarget): Promise<DiscordServerConfig> {
  return request(target, '/api/discord/config', 'GET');
}

export function saveDiscordConfig(target: DiscordTarget, input: DiscordConfigInput): Promise<DiscordServerConfig> {
  return request(target, '/api/discord/config', 'POST', input);
}

export async function sendDiscordTest(target: DiscordTarget): Promise<void> {
  await request(target, '/api/discord/test', 'POST', {});
}
