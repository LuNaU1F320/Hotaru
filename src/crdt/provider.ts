import { IndexeddbPersistence } from 'y-indexeddb';
import { WebsocketProvider } from 'y-websocket';
import type { Doc } from 'yjs';
import { replaceYDoc, ydoc } from './ydoc';

const DEFAULT_SERVER_URL = 'ws://localhost:38124';
const STORAGE_KEY_SYNC_URL = 'hotaru_sync_url';
const STORAGE_KEY_SYNC_TOKEN = 'hotaru_sync_api_token';

export type SyncStatus = 'connected' | 'connecting' | 'disconnected';

export function normalizeWsUrl(raw: string): string {
  const trimmed = (raw || '').trim().replace(/\/+$/, '');
  if (!trimmed) return DEFAULT_SERVER_URL;
  if (trimmed.startsWith('http://')) return trimmed.replace(/^http:\/\//, 'ws://');
  if (trimmed.startsWith('https://')) return trimmed.replace(/^https:\/\//, 'wss://');
  if (!trimmed.startsWith('ws://') && !trimmed.startsWith('wss://')) {
    return `ws://${trimmed}`;
  }
  return trimmed;
}

/** URL of the server bundled with this app (the "이 PC" server). */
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

export interface ActivateRoomOptions {
  room: string;
  /** Without a server URL the doc stays local (no network). */
  serverUrl?: string;
  token?: string;
  /** Cache the room in IndexedDB so it opens instantly and survives offline. */
  persist?: boolean;
}

let indexeddbProvider: IndexeddbPersistence | null = null;
let websocketProvider: WebsocketProvider | null = null;
let activeRoom: string | null = null;

const statusCallbacks = new Set<(status: SyncStatus) => void>();
const awarenessCallbacks = new Set<() => void>();
const docReplacedCallbacks = new Set<() => void>();
const syncedCallbacks = new Set<(room: string) => void>();

function attachProviderListeners(provider: WebsocketProvider, room: string) {
  provider.on('status', (event: { status: SyncStatus }) => {
    if (provider !== websocketProvider) return;
    statusCallbacks.forEach(cb => cb(event.status));
  });
  provider.on('sync', (isSynced: boolean) => {
    if (provider !== websocketProvider || !isSynced) return;
    syncedCallbacks.forEach(cb => cb(room));
  });
  provider.awareness.on('change', () => {
    if (provider !== websocketProvider) return;
    awarenessCallbacks.forEach(cb => cb());
  });
}

function teardownRoom(): void {
  const oldDoc: Doc = ydoc;
  try {
    websocketProvider?.disconnect();
    websocketProvider?.destroy();
  } catch {}
  try {
    void indexeddbProvider?.destroy();
  } catch {}
  websocketProvider = null;
  indexeddbProvider = null;
  activeRoom = null;
  oldDoc.destroy();
}

/**
 * Opens a project room: replaces the shared doc with a fresh one, then connects it to the server
 * (when `serverUrl` is given) and caches it in IndexedDB. Local state such as awareness is not carried over.
 */
export function activateRoom(options: ActivateRoomOptions): void {
  teardownRoom();
  replaceYDoc();

  const serverUrl = options.serverUrl ? normalizeWsUrl(options.serverUrl) : DEFAULT_SERVER_URL;
  const token = (options.token || '').trim();
  activeRoom = options.room;

  if (options.persist !== false) {
    indexeddbProvider = new IndexeddbPersistence(options.room, ydoc);
  }
  const provider = new WebsocketProvider(serverUrl, options.room, ydoc, {
    connect: Boolean(options.serverUrl),
    ...(token ? { params: { token } } : {})
  });
  websocketProvider = provider;
  attachProviderListeners(provider, options.room);

  statusCallbacks.forEach(cb => cb(options.serverUrl ? 'connecting' : 'disconnected'));
  docReplacedCallbacks.forEach(cb => cb());
}

/** Closes the open room and leaves an empty, unconnected doc behind. */
export function deactivateRoom(): void {
  teardownRoom();
  replaceYDoc();
  const provider = new WebsocketProvider(DEFAULT_SERVER_URL, 'hotaru-idle', ydoc, { connect: false });
  websocketProvider = provider;
  attachProviderListeners(provider, 'hotaru-idle');
  statusCallbacks.forEach(cb => cb('disconnected'));
  docReplacedCallbacks.forEach(cb => cb());
}

export function getActiveRoom(): string | null {
  return activeRoom;
}

export function getAwareness() {
  if (!websocketProvider) deactivateRoom();
  return websocketProvider!.awareness;
}

export function onSyncStatusChange(callback: (status: SyncStatus) => void): void {
  statusCallbacks.add(callback);
}

export function onAwarenessChange(callback: () => void): void {
  awarenessCallbacks.add(callback);
}

/** Fires after `activateRoom` / `deactivateRoom` swapped the doc; observers must be attached again. */
export function onDocReplaced(callback: () => void): void {
  docReplacedCallbacks.add(callback);
}

/** Fires whenever the open room finished its initial sync with the server. */
export function onRoomSynced(callback: (room: string) => void): void {
  syncedCallbacks.add(callback);
}

/** Remembers the URL and token of the server bundled with this app. Reconnecting is up to the caller. */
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
  return normalized;
}
