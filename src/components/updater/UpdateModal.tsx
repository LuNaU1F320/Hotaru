import React from 'react';
import { Download, RefreshCw, Sparkles, X, CheckCircle2, AlertCircle } from 'lucide-react';
import type { AppUpdateInfo, UpdateDownloadProgress } from '../../services/updater';

interface UpdateModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentVersion: string;
  updateInfo: AppUpdateInfo | null;
  checking: boolean;
  installing: boolean;
  progress: UpdateDownloadProgress | null;
  statusMessage: string | null;
  errorMessage: string | null;
  onCheckNow: () => void;
  onInstallNow: () => void;
}

export const UpdateModal: React.FC<UpdateModalProps> = ({
  isOpen,
  onClose,
  currentVersion,
  updateInfo,
  checking,
  installing,
  progress,
  statusMessage,
  errorMessage,
  onCheckNow,
  onInstallNow
}) => {
  if (!isOpen) return null;

  const percent =
    progress && progress.contentLength && progress.contentLength > 0
      ? Math.min(100, Math.round((progress.downloaded / progress.contentLength) * 100))
      : null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs select-none">
      <div className="bg-white rounded-3xl border border-slate-200 shadow-2xl w-full max-w-md overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between bg-slate-50/80">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-xl bg-indigo-600 text-white flex items-center justify-center">
              <Sparkles className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-slate-900">Hotaru 업데이트</h2>
              <p className="text-[11px] text-slate-500">현재 버전: v{currentVersion}</p>
            </div>
          </div>
          <button
            type="button"
            disabled={installing}
            onClick={onClose}
            className="p-1.5 rounded-xl text-slate-400 hover:text-slate-600 hover:bg-slate-200/60 disabled:opacity-40"
            aria-label="닫기"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-4">
          {updateInfo?.available ? (
            <div className="space-y-3">
              <div className="p-3.5 rounded-2xl bg-indigo-50 border border-indigo-200">
                <p className="text-xs font-bold text-indigo-900">
                  새 버전 v{updateInfo.version} 을 설치할 수 있습니다.
                </p>
                {updateInfo.date && (
                  <p className="text-[11px] text-indigo-700 mt-0.5">배포일: {updateInfo.date}</p>
                )}
              </div>

              {updateInfo.body && (
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 max-h-40 overflow-y-auto">
                  <p className="text-[11px] font-bold text-slate-700 mb-1">릴리스 노트</p>
                  <pre className="text-[11px] text-slate-600 whitespace-pre-wrap font-sans leading-relaxed">
                    {updateInfo.body}
                  </pre>
                </div>
              )}

              {installing && (
                <div className="space-y-1.5">
                  <div className="flex justify-between text-[11px] font-semibold text-slate-600">
                    <span>
                      {progress?.phase === 'installing'
                        ? '업데이트 설치 실행 중...'
                        : '업데이트 다운로드 중...'}
                    </span>
                    <span>{percent !== null ? `${percent}%` : '진행 중'}</span>
                  </div>
                  <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-indigo-600 transition-all duration-200"
                      style={{ width: `${percent ?? 60}%` }}
                    />
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 flex items-start gap-2.5">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 mt-0.5 shrink-0" />
              <div className="text-xs text-slate-700">
                {statusMessage || '최신 버전을 사용 중인지 확인하려면 아래 버튼을 눌러주세요.'}
              </div>
            </div>
          )}

          {errorMessage && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 flex items-start gap-2 text-xs text-rose-700">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorMessage}</span>
            </div>
          )}
        </div>

        <div className="px-6 py-4 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2">
          <button
            type="button"
            disabled={installing}
            onClick={onClose}
            className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-200 disabled:opacity-40"
          >
            나중에
          </button>

          {updateInfo?.available ? (
            <button
              type="button"
              disabled={installing}
              onClick={onInstallNow}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold bg-indigo-600 hover:bg-indigo-700 text-white disabled:opacity-50"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{installing ? '설치 중...' : '업데이트 및 재시작'}</span>
            </button>
          ) : (
            <button
              type="button"
              disabled={checking || installing}
              onClick={onCheckNow}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold bg-slate-900 hover:bg-black text-white disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${checking ? 'animate-spin' : ''}`} />
              <span>{checking ? '확인 중...' : '업데이트 확인'}</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
