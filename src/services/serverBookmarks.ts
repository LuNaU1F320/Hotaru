import type { ServerBookmark } from '../types/milestone';
import { getCurrentSyncUrl, getStoredSyncToken } from '../crdt/provider';

/** The server bundled with this app. It is not stored as a bookmark; its URL and token live in the sync settings. */
export const LOCAL_SERVER_ID = 'local';
export const LOCAL_SERVER_NAME = '이 PC (내장 서버)';
/** Local-only mode: keeps the project on this PC (IndexedDB) without connecting to any sync server. */
export const NONE_SERVER_ID = 'none';
export const NONE_SERVER_NAME = '연결 안 함 (이 PC에서만)';

const STORAGE_KEY_BOOKMARKS = 'hotaru_server_bookmarks_v1';
const ROOM_PREFIX = 'hotaru-p-';

export function loadServerBookmarks(): ServerBookmark[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_BOOKMARKS);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed)
      ? parsed.filter((b) => b && typeof b.id === 'string' && typeof b.url === 'string')
      : [];
  } catch {
    return [];
  }
}

export function saveServerBookmarks(bookmarks: ServerBookmark[]): void {
  try {
    localStorage.setItem(STORAGE_KEY_BOOKMARKS, JSON.stringify(bookmarks));
  } catch {}
}

export interface ResolvedServer {
  id: string;
  name: string;
  url: string;
  token: string;
}

export function resolveServer(serverId: string, bookmarks: ServerBookmark[], localToken?: string): ResolvedServer | null {
  if (serverId === NONE_SERVER_ID) return null;
  if (serverId === LOCAL_SERVER_ID) {
    return {
      id: LOCAL_SERVER_ID,
      name: LOCAL_SERVER_NAME,
      url: getCurrentSyncUrl(),
      token: localToken || getStoredSyncToken()
    };
  }
  const found = bookmarks.find((b) => b.id === serverId);
  return found ? { id: found.id, name: found.name, url: found.url, token: found.token } : null;
}

/** Normalized key used to recognise the same server entered twice. */
export function serverKey(url: string): string {
  return url
    .trim()
    .toLowerCase()
    .replace(/^(wss?|https?):\/\//, '')
    .replace(/\/+$/, '');
}

export function roomForProject(projectId: string): string {
  return `${ROOM_PREFIX}${projectId.replace(/[^a-zA-Z0-9_-]/g, '_')}`.slice(0, 80);
}

/** Project id a joined room is stored under locally. */
export function projectIdFromRoom(room: string): string {
  return room.startsWith(ROOM_PREFIX) ? room.slice(ROOM_PREFIX.length) : `srv-${room}`;
}
