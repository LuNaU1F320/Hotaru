import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  AWARENESS_RENEW_MS,
  BACKGROUND_DISCONNECT_GRACE_MS,
  KEEPALIVE_PING_MS,
  activateRoom,
  deactivateRoom,
  getAwareness,
  onRoomDeleted
} from '../provider';

class FakeWebSocket {
  static CONNECTING = 0;
  static OPEN = 1;
  static CLOSING = 2;
  static CLOSED = 3;
  static instances: FakeWebSocket[] = [];
  static autoPong = true;

  CONNECTING = 0;
  OPEN = 1;
  CLOSING = 2;
  CLOSED = 3;
  readyState = FakeWebSocket.CONNECTING;
  binaryType = 'arraybuffer';
  sent: Array<string | Uint8Array> = [];
  private _onmessage: ((ev: MessageEvent) => void) | null = null;
  onopen: ((ev: Event) => void) | null = null;
  onclose: ((ev: CloseEvent) => void) | null = null;
  onerror: ((ev: Event) => void) | null = null;
  url: string;

  constructor(url: string) {
    this.url = url;
    FakeWebSocket.instances.push(this);
  }

  get onmessage() {
    return this._onmessage;
  }

  set onmessage(fn: ((ev: MessageEvent) => void) | null) {
    this._onmessage = fn;
  }

  open() {
    this.readyState = FakeWebSocket.OPEN;
    this.onopen?.({} as Event);
  }

  send(data: string | Uint8Array) {
    this.sent.push(data);
    if (data === 'ping' && FakeWebSocket.autoPong) {
      this._onmessage?.({ data: 'pong' } as MessageEvent);
    }
  }

  close(code = 1000, reason = '') {
    if (this.readyState === FakeWebSocket.CLOSED) return;
    this.readyState = FakeWebSocket.CLOSED;
    this.onclose?.({ code, reason } as CloseEvent);
  }
}

function createFakeDocument(initialState: 'visible' | 'hidden' = 'visible') {
  const listeners = new Map<string, Set<() => void>>();
  let visibilityState = initialState;
  return {
    get visibilityState() {
      return visibilityState;
    },
    setVisibility(next: 'visible' | 'hidden') {
      visibilityState = next;
      listeners.get('visibilitychange')?.forEach(fn => fn());
    },
    addEventListener(type: string, fn: () => void) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type)!.add(fn);
    },
    removeEventListener(type: string, fn: () => void) {
      listeners.get(type)?.delete(fn);
    }
  };
}

describe('provider keepalive, relaxed awareness, and background pause', () => {
  const originalWebSocket = globalThis.WebSocket;
  const originalDocument = (globalThis as { document?: unknown }).document;

  beforeEach(() => {
    vi.useFakeTimers();
    FakeWebSocket.instances = [];
    FakeWebSocket.autoPong = true;
    (globalThis as { WebSocket?: unknown }).WebSocket = FakeWebSocket;
  });

  afterEach(() => {
    deactivateRoom();
    vi.useRealTimers();
    (globalThis as { WebSocket?: unknown }).WebSocket = originalWebSocket;
    (globalThis as { document?: unknown }).document = originalDocument;
  });

  it('keeps the socket alive past 30s using text ping/pong and relaxes awareness renewal to 2 minutes', () => {
    const fakeDoc = createFakeDocument('visible');
    (globalThis as { document?: unknown }).document = fakeDoc;

    activateRoom({ room: 'test-room', serverUrl: 'wss://example.workers.dev', persist: false });
    expect(FakeWebSocket.instances).toHaveLength(1);
    const ws = FakeWebSocket.instances[0];
    ws.open();

    // Set initial local awareness state and reset counters after handshake.
    getAwareness().setLocalState({ user: { name: 'Alice' } });
    const awarenessUpdates: number[] = [];
    getAwareness().on('update', () => awarenessUpdates.push(Date.now()));
    ws.sent = [];

    // Advance 90 seconds: text 'ping' should keep the socket alive past y-websocket's 30s timeout,
    // without reconnecting and without any 15s awareness re-broadcasts.
    vi.advanceTimersByTime(90_000);
    expect(FakeWebSocket.instances).toHaveLength(1);
    expect(ws.readyState).toBe(FakeWebSocket.OPEN);
    expect(ws.sent.filter(m => m === 'ping').length).toBeGreaterThanOrEqual(4);
    expect(awarenessUpdates).toHaveLength(0);

    // Advance past 2 minutes (AWARENESS_RENEW_MS): awareness should renew once.
    vi.advanceTimersByTime(AWARENESS_RENEW_MS - 90_000 + 15_000);
    expect(awarenessUpdates).toHaveLength(1);
  });

  it('disconnects after 2 minutes hidden and reconnects immediately when visible again', () => {
    const fakeDoc = createFakeDocument('visible');
    (globalThis as { document?: unknown }).document = fakeDoc;

    activateRoom({ room: 'test-room', serverUrl: 'wss://example.workers.dev', persist: false });
    const firstWs = FakeWebSocket.instances[0];
    firstWs.open();

    // Briefly hide for 60s (< grace period) then return: should NOT disconnect.
    fakeDoc.setVisibility('hidden');
    vi.advanceTimersByTime(60_000);
    expect(firstWs.readyState).toBe(FakeWebSocket.OPEN);
    fakeDoc.setVisibility('visible');
    vi.advanceTimersByTime(BACKGROUND_DISCONNECT_GRACE_MS);
    expect(firstWs.readyState).toBe(FakeWebSocket.OPEN);

    // Hide for the full 2-minute grace period: should disconnect cleanly.
    fakeDoc.setVisibility('hidden');
    vi.advanceTimersByTime(BACKGROUND_DISCONNECT_GRACE_MS);
    expect(firstWs.readyState).toBe(FakeWebSocket.CLOSED);

    // Stay hidden: no pings and no reconnects.
    const countWhileHidden = FakeWebSocket.instances.length;
    vi.advanceTimersByTime(KEEPALIVE_PING_MS * 3);
    expect(FakeWebSocket.instances).toHaveLength(countWhileHidden);

    // Return to visible: should immediately open a fresh WebSocket.
    fakeDoc.setVisibility('visible');
    expect(FakeWebSocket.instances).toHaveLength(countWhileHidden + 1);
  });

  it('stops reconnecting and emits onRoomDeleted when closed with project deleted reason', () => {
    const fakeDoc = createFakeDocument('visible');
    (globalThis as { document?: unknown }).document = fakeDoc;

    const deletedRooms: string[] = [];
    onRoomDeleted(room => deletedRooms.push(room));

    activateRoom({ room: 'deleted-room', serverUrl: 'wss://example.workers.dev', persist: false });
    expect(FakeWebSocket.instances).toHaveLength(1);
    const ws = FakeWebSocket.instances[0];
    ws.open();

    // Server closes room due to project deletion.
    ws.close(1000, 'project deleted');
    expect(deletedRooms).toEqual(['deleted-room']);

    // y-websocket must not auto-reconnect even after backoff timers elapse.
    vi.advanceTimersByTime(60_000);
    expect(FakeWebSocket.instances).toHaveLength(1);
  });
});
