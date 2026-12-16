import { IndexeddbPersistence } from 'y-indexeddb';
import { WebsocketProvider } from 'y-websocket';
import type { Doc } from 'yjs';
import { replaceYDoc, ydoc } from './ydoc';

const DEFAULT_SERVER_URL = 'ws://localhost:38124';
const STORAGE_KEY_SYNC_URL = 'hotaru_sync_url';
const STORAGE_KEY_SYNC_TOKEN = 'hotaru_sync_api_token';

/** Renew local awareness every 2 minutes instead of y-protocols' 15s default. */
export const AWARENESS_RENEW_MS = 120_000;
/** Remove unresponsive remote peers after 4 minutes without an awareness update. */
export const AWARENESS_OUTDATED_MS = 240_000;
const AWARENESS_CHECK_MS = 15_000;
/** Send lightweight text 'ping' keepalive before y-websocket's 30s reconnect timeout. */
export const KEEPALIVE_PING_MS = 20_000;
const KEEPALIVE_CHECK_MS = 5_000;
const KEEPALIVE_PONG_TIMEOUT_MS = 5_000;
/** Disconnect after the window stays hidden for 2 minutes; reconnect immediately on return. */
export const BACKGROUND_DISCONNECT_GRACE_MS = 120_000;

interface InternalAwareness {
  clientID: number;
  states: Map<number, Record<string, unknown>>;
  meta: Map<number, { clock: number; lastUpdated: number }>;
  _checkInterval?: ReturnType<typeof setInterval>;
  getLocalState(): Record<string, unknown> | null;
  setLocalState(state: Record<string, unknown> | null): void;
  emit(name: string, args: unknown[]): void;
}

interface InternalWebsocketProvider extends WebsocketProvider {
  ws: WebSocket | null;
  wsconnected: boolean;
  wsLastMessageReceived: number;
  shouldConnect: boolean;
}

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
let providerCleanup: (() => void) | null = null;
let activeRoom: string | null = null;

function configureRelaxedAwareness(rawAwareness: WebsocketProvider['awareness']): void {
  const awareness = rawAwareness as unknown as InternalAwareness;
  if (awareness._checkInterval) {
    clearInterval(awareness._checkInterval);
  }
  awareness._checkInterval = setInterval(() => {
    const now = Date.now();
    const localMeta = awareness.meta.get(awareness.clientID);
    if (awareness.getLocalState() !== null && localMeta && now - localMeta.lastUpdated >= AWARENESS_RENEW_MS) {
      awareness.setLocalState(awareness.getLocalState());
    }
    const staleIds: number[] = [];
    awareness.meta.forEach((meta, clientId) => {
      if (clientId !== awareness.clientID && now - meta.lastUpdated >= AWARENESS_OUTDATED_MS && awareness.states.has(clientId)) {
        staleIds.push(clientId);
      }
    });
    if (staleIds.length > 0) {
      staleIds.forEach(clientId => awareness.states.delete(clientId));
      const payload = { added: [], updated: [], removed: staleIds };
      awareness.emit('change', [payload, 'timeout']);
      awareness.emit('update', [payload, 'timeout']);
    }
  }, AWARENESS_CHECK_MS);
}

function createKeepaliveWebSocketClass(onPong: () => void): typeof WebSocket | undefined {
  if (typeof WebSocket === 'undefined') return undefined;
  const protoDesc = Object.getOwnPropertyDescriptor(WebSocket.prototype, 'onmessage');
  if (!protoDesc?.set) return undefined;
  return class KeepaliveWebSocket extends WebSocket {
    constructor(url: string | URL, protocols?: string | string[]) {
      super(url, protocols);
    }
    get onmessage(): ((this: WebSocket, ev: MessageEvent) => unknown) | null {
      return protoDesc.get ? protoDesc.get.call(this) : null;
    }
    set onmessage(handler: ((this: WebSocket, ev: MessageEvent) => unknown) | null) {
      const wrapped = handler
        ? (event: MessageEvent) => {
            if (event.data === 'pong') {
              onPong();
              return;
            }
            handler.call(this, event);
          }
        : null;
      protoDesc.set!.call(this, wrapped);
    }
  };
}

function attachNetworkOptimizations(provider: WebsocketProvider): {
  onPong: () => void;
  cleanup: () => void;
} {
  const internal = provider as InternalWebsocketProvider;
  let pongSupported = false;
  let pongTimer: ReturnType<typeof setTimeout> | null = null;
  let idleTimer: ReturnType<typeof setTimeout> | null = null;
  let pausedByVisibility = false;

  const clearPongTimer = () => {
    if (pongTimer !== null) {
      clearTimeout(pongTimer);
      pongTimer = null;
    }
  };

  const onPong = () => {
    pongSupported = true;
    clearPongTimer();
    internal.wsLastMessageReceived = Date.now();
  };

  const keepaliveInterval = setInterval(() => {
    if (provider !== websocketProvider) return;
    const ws = internal.ws;
    if (!internal.wsconnected || !ws || ws.readyState !== ws.OPEN) return;
    if (Date.now() - internal.wsLastMessageReceived < KEEPALIVE_PING_MS) return;
    try {
      ws.send('ping');
    } catch {
      return;
    }
    clearPongTimer();
    pongTimer = setTimeout(() => {
      pongTimer = null;
      if (provider !== websocketProvider || !internal.wsconnected) return;
      // Backward compatibility: if an older server ignored 'ping', fall back to an awareness renew
      // so y-websocket's 30s reconnect timeout does not trigger a reconnect loop.
      if (!pongSupported && Date.now() - internal.wsLastMessageReceived >= KEEPALIVE_PING_MS) {
        const state = provider.awareness.getLocalState();
        if (state !== null) provider.awareness.setLocalState(state);
      }
    }, KEEPALIVE_PONG_TIMEOUT_MS);
  }, KEEPALIVE_CHECK_MS);

  const clearIdleTimer = () => {
    if (idleTimer !== null) {
      clearTimeout(idleTimer);
      idleTimer = null;
    }
  };

  const scheduleDisconnectIfHidden = () => {
    if (typeof document === 'undefined' || document.visibilityState !== 'hidden') return;
    if (pausedByVisibility || !internal.shouldConnect) return;
    clearIdleTimer();
    idleTimer = setTimeout(() => {
      idleTimer = null;
      if (provider !== websocketProvider) return;
      if (document.visibilityState === 'hidden' && internal.shouldConnect) {
        pausedByVisibility = true;
        clearPongTimer();
        provider.disconnect();
      }
    }, BACKGROUND_DISCONNECT_GRACE_MS);
  };

  const resumeIfPaused = () => {
    clearIdleTimer();
    if (pausedByVisibility && provider === websocketProvider) {
      pausedByVisibility = false;
      provider.connect();
    }
  };

  const onVisibilityChange = () => {
    if (typeof document === 'undefined') return;
    if (document.visibilityState === 'hidden') {
      scheduleDisconnectIfHidden();
    } else {
      resumeIfPaused();
    }
  };

  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', onVisibilityChange);
    if (document.visibilityState === 'hidden') {
      scheduleDisconnectIfHidden();
    }
  }
  if (typeof window !== 'undefined') {
    window.addEventListener('focus', resumeIfPaused);
  }

  return {
    onPong,
    cleanup: () => {
      clearInterval(keepaliveInterval);
      clearPongTimer();
      clearIdleTimer();
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', onVisibilityChange);
      }
      if (typeof window !== 'undefined') {
        window.removeEventListener('focus', resumeIfPaused);
      }
    }
  };
}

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
    providerCleanup?.();
  } catch {}
  providerCleanup = null;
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

  let handlePong: () => void = () => {};
  const WebSocketPolyfill = options.serverUrl
    ? createKeepaliveWebSocketClass(() => handlePong())
    : undefined;

  const provider = new WebsocketProvider(serverUrl, options.room, ydoc, {
    connect: Boolean(options.serverUrl),
    ...(token ? { params: { token } } : {}),
    ...(WebSocketPolyfill ? { WebSocketPolyfill } : {})
  });
  configureRelaxedAwareness(provider.awareness);
  websocketProvider = provider;
  if (options.serverUrl) {
    const net = attachNetworkOptimizations(provider);
    handlePong = net.onPong;
    providerCleanup = net.cleanup;
  }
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
