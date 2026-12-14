export type SyncProbeResult =
  | { ok: true }
  | { ok: false; reason: 'invalid_url' | 'unreachable' | 'unauthorized' | 'forbidden' | 'error'; message: string };

export function toHttpBase(wsUrl: string): string | null {
  const trimmed = wsUrl.trim().replace(/\/+$/, '');
  if (!trimmed) return null;
  const withScheme = /^(wss?|https?):\/\//i.test(trimmed) ? trimmed : `ws://${trimmed}`;
  try {
    const url = new URL(withScheme.replace(/^wss:\/\//i, 'https://').replace(/^ws:\/\//i, 'http://'));
    return url.origin;
  } catch {
    return null;
  }
}

export async function fetchWithTimeout(input: string, init: RequestInit, timeoutMs = 6000): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(input, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

/** Checks that the Sync server is reachable and accepts the token, before connecting to it. */
export async function probeSyncServer(wsUrl: string, token: string): Promise<SyncProbeResult> {
  const base = toHttpBase(wsUrl);
  if (!base) return { ok: false, reason: 'invalid_url', message: '서버 주소 형식이 올바르지 않습니다. 예: ws://100.x.y.z:38124' };

  try {
    const health = await fetchWithTimeout(`${base}/api/health`, {});
    if (!health.ok) {
      return { ok: false, reason: 'error', message: `서버가 오류를 반환했습니다 (HTTP ${health.status}).` };
    }
  } catch {
    return {
      ok: false,
      reason: 'unreachable',
      message: '서버에 연결할 수 없습니다. 주소, Tailscale 연결, 호스트의 "네트워크에 공개" 설정과 방화벽을 확인하세요.'
    };
  }

  try {
    const res = await fetchWithTimeout(`${base}/api/integrations/status`, {
      headers: token.trim() ? { Authorization: `Bearer ${token.trim()}` } : {}
    });
    if (res.status === 401) {
      return { ok: false, reason: 'unauthorized', message: 'API Token이 서버와 일치하지 않습니다. 호스트의 토큰을 다시 복사해 입력하세요.' };
    }
    if (res.status === 403) {
      return { ok: false, reason: 'forbidden', message: '서버가 이 앱의 접속을 허용하지 않습니다 (Origin 거부).' };
    }
    if (!res.ok) {
      return { ok: false, reason: 'error', message: `서버가 오류를 반환했습니다 (HTTP ${res.status}).` };
    }
    return { ok: true };
  } catch {
    return { ok: false, reason: 'error', message: '서버 응답을 확인하지 못했습니다. 다시 시도하세요.' };
  }
}
