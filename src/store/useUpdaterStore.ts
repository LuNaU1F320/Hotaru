import { create } from 'zustand';
import {
  AppUpdateInfo,
  UpdateDownloadProgress,
  checkForAppUpdate,
  getCurrentAppVersion,
  installAppUpdate
} from '../services/updater';

interface UpdaterStoreState {
  isOpen: boolean;
  currentVersion: string;
  updateInfo: AppUpdateInfo | null;
  checking: boolean;
  installing: boolean;
  progress: UpdateDownloadProgress | null;
  statusMessage: string | null;
  errorMessage: string | null;
  hasCheckedOnBoot: boolean;
  initCheck: () => Promise<void>;
  openModal: () => void;
  closeModal: () => void;
  checkNow: (silent?: boolean) => Promise<void>;
  installNow: () => Promise<void>;
}

export const useUpdaterStore = create<UpdaterStoreState>((set, get) => ({
  isOpen: false,
  currentVersion: '1.0.0',
  updateInfo: null,
  checking: false,
  installing: false,
  progress: null,
  statusMessage: null,
  errorMessage: null,
  hasCheckedOnBoot: false,

  initCheck: async () => {
    const version = await getCurrentAppVersion();
    set({ currentVersion: version });
    if (get().hasCheckedOnBoot) return;
    set({ hasCheckedOnBoot: true });
    await get().checkNow(true);
  },

  openModal: () => set({ isOpen: true, errorMessage: null }),
  closeModal: () => {
    if (!get().installing) {
      set({ isOpen: false });
    }
  },

  checkNow: async (silent = false) => {
    if (get().checking || get().installing) return;
    set({ checking: true, errorMessage: null });
    try {
      const info = await checkForAppUpdate();
      set({
        currentVersion: info.currentVersion,
        updateInfo: info,
        checking: false,
        statusMessage: info.available
          ? `새 버전 v${info.version} 이 준비되었습니다.`
          : `현재 최신 버전(v${info.currentVersion})을 사용 중입니다.`,
        isOpen: info.available ? true : get().isOpen
      });
    } catch (err: any) {
      set({
        checking: false,
        errorMessage: silent
          ? null
          : err?.message || '업데이트 정보를 가져오지 못했습니다. 네트워크 또는 릴리스 설정을 확인하세요.'
      });
    }
  },

  installNow: async () => {
    if (get().installing) return;
    set({ installing: true, errorMessage: null, progress: { downloaded: 0, contentLength: null } });
    try {
      await installAppUpdate((progress) => set({ progress }));
    } catch (err: any) {
      set({
        installing: false,
        errorMessage: err?.message || '업데이트 설치 중 오류가 발생했습니다.'
      });
    }
  }
}));
