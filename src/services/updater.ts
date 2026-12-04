import { isTauri } from '@tauri-apps/api/core';
import { stopBundledSyncServer } from './syncServer';

export interface AppUpdateInfo {
  available: boolean;
  currentVersion: string;
  version?: string;
  date?: string;
  body?: string;
}

export interface UpdateDownloadProgress {
  downloaded: number;
  contentLength: number | null;
  phase?: 'downloading' | 'installing';
}

let cachedUpdate: any = null;

async function clearCachedUpdate(target?: any): Promise<void> {
  const update = target ?? cachedUpdate;
  if (cachedUpdate === update || !target) {
    cachedUpdate = null;
  }
  await update?.close?.().catch(() => undefined);
}

export async function getCurrentAppVersion(): Promise<string> {
  if (!isTauri()) {
    return '1.0.0-web';
  }
  try {
    const { getVersion } = await import('@tauri-apps/api/app');
    return await getVersion();
  } catch {
    return '1.0.0';
  }
}

export async function checkForAppUpdate(): Promise<AppUpdateInfo> {
  const currentVersion = await getCurrentAppVersion();
  if (!isTauri()) {
    return { available: false, currentVersion };
  }

  const { check } = await import('@tauri-apps/plugin-updater');
  const update = await check();
  await clearCachedUpdate();
  if (!update) {
    return { available: false, currentVersion };
  }

  cachedUpdate = update;
  return {
    available: true,
    currentVersion: update.currentVersion || currentVersion,
    version: update.version,
    date: update.date,
    body: update.body
  };
}

export async function installAppUpdate(
  onProgress?: (progress: UpdateDownloadProgress) => void
): Promise<void> {
  if (!isTauri()) {
    throw new Error('웹 모드에서는 자동 업데이트를 지원하지 않습니다.');
  }

  let update = cachedUpdate;
  if (!update) {
    const { check } = await import('@tauri-apps/plugin-updater');
    update = await check();
  }
  if (!update) {
    throw new Error('설치할 업데이트를 찾을 수 없습니다.');
  }

  let downloaded = 0;
  let contentLength: number | null = null;

  try {
    await update.download((event: any) => {
      if (event.event === 'Started') {
        contentLength = event.data?.contentLength ?? null;
        downloaded = 0;
        onProgress?.({ downloaded, contentLength, phase: 'downloading' });
      } else if (event.event === 'Progress') {
        downloaded += event.data?.chunkLength ?? 0;
        onProgress?.({ downloaded, contentLength, phase: 'downloading' });
      } else if (event.event === 'Finished') {
        if (contentLength !== null) {
          downloaded = contentLength;
        }
        onProgress?.({ downloaded, contentLength, phase: 'downloading' });
      }
    });

    onProgress?.({ downloaded, contentLength, phase: 'installing' });
    // Release file locks held by the bundled Node Sync/MCP server before the NSIS updater exits the app.
    await stopBundledSyncServer().catch(() => undefined);
    await update.install({ restartAfterInstall: true });
    cachedUpdate = null;
  } catch (err) {
    await clearCachedUpdate(update);
    throw err;
  }

  const { relaunch } = await import('@tauri-apps/plugin-process');
  await relaunch();
}
