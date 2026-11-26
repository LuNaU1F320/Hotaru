import { invoke, isTauri } from '@tauri-apps/api/core';

export interface SyncServerStatus {
  running: boolean;
  managedByApp: boolean;
  pid: number | null;
  url: string;
  bundledReady: boolean;
  message?: string | null;
}

export interface BundledMcpInfo {
  nodeCommand: string;
  mcpScriptPath: string;
  syncScriptPath: string;
  bundled: boolean;
}

export async function getSyncServerStatus(): Promise<SyncServerStatus | null> {
  if (!isTauri()) return null;
  try {
    return await invoke<SyncServerStatus>('get_sync_server_status');
  } catch {
    return null;
  }
}

/** 32-byte random hex token for the bundled sync server (Web Crypto). */
export function generateSyncApiToken(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

/** Mirrors the Rust-side check in `is_valid_sync_token`. */
export function isValidSyncApiToken(token: string): boolean {
  return /^[A-Za-z0-9_-]{32,256}$/.test(token.trim());
}

/**
 * Starts the bundled server. It always requires `apiToken`, and binds to 0.0.0.0 only when
 * `exposeNetwork` is true (Tailscale/LAN sharing); otherwise it listens on 127.0.0.1 only.
 */
export async function startBundledSyncServer(
  apiToken: string,
  exposeNetwork: boolean
): Promise<SyncServerStatus> {
  if (!isTauri()) {
    throw new Error('웹 모드에서는 내장 Sync 서버를 제어할 수 없습니다.');
  }
  return invoke<SyncServerStatus>('start_sync_server', { apiToken, exposeNetwork });
}

export async function stopBundledSyncServer(): Promise<SyncServerStatus> {
  if (!isTauri()) {
    throw new Error('웹 모드에서는 내장 Sync 서버를 제어할 수 없습니다.');
  }
  return invoke<SyncServerStatus>('stop_sync_server');
}

export async function getBundledMcpInfo(): Promise<BundledMcpInfo | null> {
  if (!isTauri()) return null;
  try {
    return await invoke<BundledMcpInfo>('get_bundled_mcp_info');
  } catch {
    return null;
  }
}
