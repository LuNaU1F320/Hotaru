import { IndexeddbPersistence } from 'y-indexeddb';
import { WebsocketProvider } from 'y-websocket';
import { ydoc } from './ydoc';

// v3: field-level milestone storage (server/milestone-ydoc.mjs). Also names the IndexedDB cache.
const ROOM_NAME = 'hotaru-v3';
const DEFAULT_SERVER_URL = 'ws://localhost:38124';
const STORAGE_KEY_SYNC_URL = 'hotaru_sync_url';
const STORAGE_KEY_SYNC_TOKEN = 'hotaru_sync_api_token';

function normalizeWsUrl(raw: string): string {
  const trimmed = (raw || '').trim().replace(/\/+$/, '');
  if (!trimmed) return DEFAULT_SERVER_URL;
  if (trimmed.startsWith('http://')) return trimmed.replace(/^http:\/\//, 'ws://');
  if (trimmed.startsWith('https://')) return trimmed.replace(/^https:\/\//, 'wss://');
  if (!trimmed.startsWith('ws://') && !trimmed.startsWith('wss://')) {
    return `ws://${trimmed}`;
  }
  return trimmed;
}

export function getCurrentSyncUrl(): string {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const custom =
        window.localStorage.getItem(STORAGE_KEY_SYNC_URL) ??
        window.localStorage.getItem('horizon_sync_url');
      if (custom) return normalizeWsUrl(custom);
    }
  } catch {}
  return DEFAULT_SERVER_URL;
}

export function getStoredSyncToken(): string {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage.getItem(STORAGE_KEY_SYNC_TOKEN) || '';
    }
  } catch {}
  return '';
}

export function getSyncHttpBaseUrl(wsUrl?: string): string {
  const target = normalizeWsUrl(wsUrl || getCurrentSyncUrl());
  return target
    .replace(/^wss:\/\//, 'https://')
    .replace(/^ws:\/\//, 'http://');
}

function buildProviderOptions(apiToken?: string) {
  const token = apiToken !== undefined ? apiToken.trim() : getStoredSyncToken();
  return token ? { connect: true, params: { token } } : { connect: true };
}

/**
 * IndexedDB local offline-first persistence
 */
export const indexeddbProvider = new IndexeddbPersistence(ROOM_NAME, ydoc);

/**
 * Local & network synchronization provider (WebSocket)
 */
export let websocketProvider = new WebsocketProvider(
  getCurrentSyncUrl(),
  ROOM_NAME,
  ydoc,
  buildProviderOptions()
);

export let awareness = websocketProvider.awareness;

export function getAwareness() {
  return websocketProvider.awareness;
}

const statusCallbacks = new Set<(status: 'connected' | 'connecting' | 'disconnected') => void>();
const awarenessCallbacks = new Set<() => void>();

function attachProviderListeners(provider: WebsocketProvider) {
  provider.on('status', (event: { status: 'connected' | 'connecting' | 'disconnected' }) => {
    statusCallbacks.forEach(cb => cb(event.status));
  });
  provider.awareness.on('change', () => {
    awarenessCallbacks.forEach(cb => cb());
  });
}

attachProviderListeners(websocketProvider);

export function onSyncStatusChange(
  callback: (status: 'connected' | 'connecting' | 'disconnected') => void
): void {
  statusCallbacks.add(callback);
}

export function onAwarenessChange(callback: () => void): void {
  awarenessCallbacks.add(callback);
}

export function reconnectSyncServer(newUrl: string, apiToken?: string): string {
  const normalized = normalizeWsUrl(newUrl);
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(STORAGE_KEY_SYNC_URL, normalized);
      if (apiToken !== undefined) {
        window.localStorage.setItem(STORAGE_KEY_SYNC_TOKEN, apiToken.trim());
      }
    }
  } catch {}

  const localState = websocketProvider.awareness.getLocalState();
  try {
    websocketProvider.disconnect();
    websocketProvider.destroy();
  } catch {}

  statusCallbacks.forEach(cb => cb('connecting'));

  websocketProvider = new WebsocketProvider(
    normalized,
    ROOM_NAME,
    ydoc,
    buildProviderOptions(apiToken)
  );
  awareness = websocketProvider.awareness;
  if (localState) {
    websocketProvider.awareness.setLocalState(localState);
  }
  attachProviderListeners(websocketProvider);

  return normalized;
}
