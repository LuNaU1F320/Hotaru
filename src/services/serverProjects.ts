import { fetchWithTimeout, toHttpBase } from './syncProbe';

export interface ServerProjectSummary {
  room: string;
  name: string;
  description: string;
  targetLaunchDate: string;
  memberCount: number;
  milestoneCount: number;
  updatedAt: string;
}

export interface ServerProjectList {
  defaultRoom: string;
  projects: ServerProjectSummary[];
}

/** Lists the projects (rooms) a Sync server holds. Throws a readable message on failure. */
export async function fetchServerProjects(serverUrl: string, token: string): Promise<ServerProjectList> {
  const base = toHttpBase(serverUrl);
  if (!base) throw new Error('서버 주소 형식이 올바르지 않습니다.');
  let res: Response;
  try {
    res = await fetchWithTimeout(`${base}/api/projects`, {
      headers: token.trim() ? { Authorization: `Bearer ${token.trim()}` } : {}
    });
  } catch {
    throw new Error('서버에 연결할 수 없습니다.');
  }
  if (res.status === 401) throw new Error('API Token이 서버와 일치하지 않습니다.');
  if (res.status === 404) throw new Error('이 서버는 프로젝트 목록을 지원하지 않습니다. 호스트 앱을 최신 버전으로 업데이트하세요.');
  if (!res.ok) throw new Error(`서버가 오류를 반환했습니다 (HTTP ${res.status}).`);
  const body = await res.json();
  const projects = Array.isArray(body?.projects) ? (body.projects as ServerProjectSummary[]) : [];
  return { defaultRoom: String(body?.defaultRoom || ''), projects };
}

/** Deletes a project's room on the server. The room name is sent as confirmation, so it cannot happen by accident. */
export async function deleteServerProject(serverUrl: string, token: string, room: string): Promise<void> {
  const base = toHttpBase(serverUrl);
  if (!base) throw new Error('서버 주소 형식이 올바르지 않습니다.');
  let res: Response;
  try {
    res = await fetchWithTimeout(`${base}/api/projects/${encodeURIComponent(room)}?confirm=${encodeURIComponent(room)}`, {
      method: 'DELETE',
      headers: token.trim() ? { Authorization: `Bearer ${token.trim()}` } : {}
    });
  } catch {
    throw new Error('서버에 연결할 수 없습니다.');
  }
  if (res.status === 401) throw new Error('API Token이 서버와 일치하지 않습니다.');
  if (res.status === 404) throw new Error('이 서버는 프로젝트 삭제를 지원하지 않습니다.');
  if (!res.ok) throw new Error(`삭제하지 못했습니다 (HTTP ${res.status}).`);
}

export interface ReplaceRoomResult {
  ok: boolean;
  room: string;
  roomEpoch: string;
  milestoneCount: number;
}

/** Replaces a room on the server with a brand-new Y.Doc snapshot and fresh roomEpoch. */
export async function replaceServerRoomSnapshot(
  serverUrl: string,
  token: string,
  room: string,
  payload: {
    milestones: unknown[];
    meta?: Record<string, string>;
    ganttFileLink?: { ganttPath: string; contentHash: string; syncedAt: string };
  }
): Promise<ReplaceRoomResult> {
  const base = toHttpBase(serverUrl);
  if (!base) throw new Error('서버 주소 형식이 올바르지 않습니다.');
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-Hotaru-Room': room
  };
  if (token.trim()) headers.Authorization = `Bearer ${token.trim()}`;

  let res: Response;
  try {
    res = await fetchWithTimeout(`${base}/api/room/replace`, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload)
    }, 10000);
  } catch {
    throw new Error('서버에 연결할 수 없습니다.');
  }
  if (res.status === 401) throw new Error('API Token이 서버와 일치하지 않습니다.');
  if (res.status === 404) throw new Error('이 서버는 방 교체(/api/room/replace)를 지원하지 않습니다.');
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body?.error || `서버 방 교체에 실패했습니다 (HTTP ${res.status}).`);
  }
  return res.json() as Promise<ReplaceRoomResult>;
}

/** Reports linked .gantt file path, last synced hash/time, and connection status to the local sync server. */
export async function reportServerRoomFileLink(
  serverUrl: string,
  token: string,
  room: string,
  patch: {
    ganttPath?: string;
    lastSyncedHash?: string;
    lastSyncedAt?: string;
    appConnected?: boolean;
    clear?: boolean;
  }
): Promise<void> {
  const base = toHttpBase(serverUrl);
  if (!base) return;
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-Hotaru-Room': room
  };
  if (token.trim()) headers.Authorization = `Bearer ${token.trim()}`;
  try {
    await fetchWithTimeout(`${base}/api/room/file-link`, {
      method: 'POST',
      headers,
      body: JSON.stringify(patch)
    }, 5000);
  } catch {
    // Local server may be offline or older; ignore gracefully
  }
}
