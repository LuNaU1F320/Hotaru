import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockIsTauri = vi.fn(() => true);
const mockCheck = vi.fn();
const mockStopBundledSyncServer = vi.fn();
const mockRelaunch = vi.fn();

vi.mock('@tauri-apps/api/core', () => ({
  isTauri: () => mockIsTauri()
}));

vi.mock('@tauri-apps/plugin-updater', () => ({
  check: () => mockCheck()
}));

vi.mock('@tauri-apps/plugin-process', () => ({
  relaunch: () => mockRelaunch()
}));

vi.mock('../syncServer', () => ({
  stopBundledSyncServer: () => mockStopBundledSyncServer()
}));

import { checkForAppUpdate, installAppUpdate } from '../updater';

describe('updater service', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockIsTauri.mockReturnValue(true);
    mockStopBundledSyncServer.mockResolvedValue({ running: false, managedByApp: false });
    mockRelaunch.mockResolvedValue(undefined);
  });

  it('downloads the update, stops the bundled sync server, and then installs', async () => {
    const callOrder: string[] = [];
    const mockUpdate = {
      currentVersion: '1.1.3',
      version: '1.1.4',
      download: vi.fn(async (onEvent: (event: any) => void) => {
        callOrder.push('download');
        onEvent({ event: 'Started', data: { contentLength: 100 } });
        onEvent({ event: 'Progress', data: { chunkLength: 60 } });
        onEvent({ event: 'Finished' });
      }),
      install: vi.fn(async () => {
        callOrder.push('install');
      }),
      close: vi.fn(async () => undefined)
    };
    mockStopBundledSyncServer.mockImplementation(async () => {
      callOrder.push('stopSyncServer');
      return { running: false, managedByApp: false };
    });
    mockCheck.mockResolvedValueOnce(mockUpdate);

    const info = await checkForAppUpdate();
    expect(info.available).toBe(true);
    expect(info.version).toBe('1.1.4');

    const phases: Array<string | undefined> = [];
    await installAppUpdate((progress) => {
      phases.push(progress.phase);
    });

    expect(callOrder).toEqual(['download', 'stopSyncServer', 'install']);
    expect(mockUpdate.install).toHaveBeenCalledWith({ restartAfterInstall: true });
    expect(phases).toEqual(['downloading', 'downloading', 'downloading', 'installing']);
    expect(mockRelaunch).toHaveBeenCalledTimes(1);
  });

  it('does not stop the sync server when download fails and re-checks on retry', async () => {
    const firstUpdate = {
      currentVersion: '1.1.3',
      version: '1.1.4',
      download: vi.fn(async () => {
        throw new Error('network error');
      }),
      install: vi.fn(),
      close: vi.fn(async () => undefined)
    };
    const secondUpdate = {
      currentVersion: '1.1.3',
      version: '1.1.4',
      download: vi.fn(async () => undefined),
      install: vi.fn(async () => undefined),
      close: vi.fn(async () => undefined)
    };

    mockCheck.mockResolvedValueOnce(firstUpdate).mockResolvedValueOnce(secondUpdate);

    await checkForAppUpdate();
    await expect(installAppUpdate()).rejects.toThrow('network error');

    expect(mockStopBundledSyncServer).not.toHaveBeenCalled();
    expect(firstUpdate.install).not.toHaveBeenCalled();
    expect(firstUpdate.close).toHaveBeenCalledTimes(1);

    await installAppUpdate();
    expect(mockCheck).toHaveBeenCalledTimes(2);
    expect(secondUpdate.install).toHaveBeenCalledWith({ restartAfterInstall: true });
  });

  it('clears and closes the cached update if install fails so a retry fetches a fresh handle', async () => {
    const failedInstallUpdate = {
      currentVersion: '1.1.3',
      version: '1.1.4',
      download: vi.fn(async () => undefined),
      install: vi.fn(async () => {
        throw new Error('UAC cancelled');
      }),
      close: vi.fn(async () => undefined)
    };
    const retryUpdate = {
      currentVersion: '1.1.3',
      version: '1.1.4',
      download: vi.fn(async () => undefined),
      install: vi.fn(async () => undefined),
      close: vi.fn(async () => undefined)
    };

    mockCheck.mockResolvedValueOnce(failedInstallUpdate).mockResolvedValueOnce(retryUpdate);

    await expect(installAppUpdate()).rejects.toThrow('UAC cancelled');
    expect(failedInstallUpdate.close).toHaveBeenCalledTimes(1);

    await installAppUpdate();
    expect(mockCheck).toHaveBeenCalledTimes(2);
    expect(retryUpdate.install).toHaveBeenCalledTimes(1);
  });
});
