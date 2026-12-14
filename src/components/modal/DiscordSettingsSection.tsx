import React, { useState } from 'react';
import { Bell, Eye, EyeOff } from 'lucide-react';
import { useDiscordConfig } from '../common/useDiscordConfig';
import { saveDiscordConfig, sendDiscordTest } from '../../services/discordNotify';

const TOGGLES = [
  { key: 'notifyCreate', label: '태스크 등록', hint: '새 태스크가 만들어질 때' },
  { key: 'notifyUpdate', label: '태스크 수정 (기본값)', hint: '꺼 두고 필요한 태스크에서만 켤 수 있습니다' },
  { key: 'notifyBlocker', label: '블로커 발생 (기본값)', hint: '꺼 두고 필요한 태스크에서만 켤 수 있습니다' }
] as const;

/** Discord notification settings of the open project. Only the host (this PC's server) can edit them. */
export const DiscordSettingsSection: React.FC = () => {
  const { config, error, target, isHost, reload } = useDiscordConfig();
  const [webhook, setWebhook] = useState('');
  const [showWebhook, setShowWebhook] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  if (!target) return null;

  const run = async (action: () => Promise<unknown>, success: string) => {
    setBusy(true);
    setMessage(null);
    try {
      await action();
      setMessage({ ok: true, text: success });
      await reload();
    } catch (err: any) {
      setMessage({ ok: false, text: err?.message || '요청에 실패했습니다.' });
    } finally {
      setBusy(false);
    }
  };

  if (!isHost) {
    return (
      <div className="p-4 bg-slate-50 border border-slate-200 rounded-2xl text-[11px] text-slate-600 flex items-center gap-2">
        <Bell className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
        <span>
          {error
            ? error
            : `디스코드 알림은 호스트 서버가 보냅니다.${config ? (config.enabled ? ' 이 프로젝트는 알림이 켜져 있습니다.' : ' 이 프로젝트는 알림이 꺼져 있습니다.') : ''}`}
        </span>
      </div>
    );
  }

  return (
    <div className="p-4 bg-slate-50 border border-slate-200 rounded-2xl space-y-3">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-1.5 text-xs font-bold text-slate-800">
          <Bell className="w-3.5 h-3.5 text-indigo-600" />
          디스코드 알림
        </div>
        <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
          <input
            type="checkbox"
            checked={Boolean(config?.enabled)}
            disabled={busy || !config}
            onChange={(e) => void run(() => saveDiscordConfig(target, { enabled: e.target.checked }), e.target.checked ? '알림을 켰습니다.' : '알림을 껐습니다.')}
            className="rounded border-slate-300 text-indigo-600"
          />
          사용
        </label>
      </div>

      {error && <p className="text-[11px] text-rose-600">{error}</p>}

      <div className="space-y-1">
        <label className="block text-[11px] font-semibold text-slate-600">웹훅 주소</label>
        <div className="flex gap-2">
          <div className="relative flex-1 min-w-0">
            <input
              type={showWebhook ? 'text' : 'password'}
              value={webhook}
              onChange={(e) => setWebhook(e.target.value)}
              placeholder={config?.webhookConfigured ? '설정됨 · 바꾸려면 새 주소를 입력' : 'https://discord.com/api/webhooks/...'}
              autoComplete="off"
              spellCheck={false}
              className="w-full pl-3 pr-9 py-2 text-xs font-mono bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
            />
            <button
              type="button"
              onClick={() => setShowWebhook(!showWebhook)}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
              aria-label="웹훅 주소 보기"
            >
              {showWebhook ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          </div>
          <button
            type="button"
            disabled={busy || !webhook.trim()}
            onClick={() =>
              void run(async () => {
                await saveDiscordConfig(target, { webhookUrl: webhook.trim() });
                setWebhook('');
              }, '웹훅 주소를 저장했습니다.')
            }
            className="px-3 py-2 rounded-xl text-xs font-bold bg-slate-900 hover:bg-black disabled:opacity-40 text-white cursor-pointer shrink-0"
          >
            저장
          </button>
          <button
            type="button"
            disabled={busy || !config?.webhookConfigured}
            onClick={() => void run(() => sendDiscordTest(target), '테스트 메시지를 보냈습니다. 디스코드를 확인하세요.')}
            className="px-3 py-2 rounded-xl text-xs font-bold bg-white border border-slate-300 hover:bg-slate-100 disabled:opacity-40 text-slate-700 cursor-pointer shrink-0"
          >
            연결 테스트
          </button>
        </div>
        <p className="text-[11px] text-slate-500">주소는 이 서버에만 저장되고 팀원에게는 전달되지 않습니다.</p>
      </div>

      <div className="space-y-1.5">
        {TOGGLES.map(({ key, label, hint }) => (
          <label
            key={key}
            className={`flex items-start gap-2 text-xs ${config?.enabled ? 'text-slate-700' : 'text-slate-400'}`}
          >
            <input
              type="checkbox"
              checked={Boolean(config?.[key])}
              disabled={busy || !config?.enabled}
              onChange={(e) => void run(() => saveDiscordConfig(target, { [key]: e.target.checked }), '저장했습니다.')}
              className="mt-0.5 rounded border-slate-300 text-indigo-600"
            />
            <span>
              <span className="font-semibold">{label}</span>
              <span className="block text-[11px] text-slate-500">{hint}</span>
            </span>
          </label>
        ))}
      </div>

      {message && <p className={`text-[11px] ${message.ok ? 'text-emerald-700' : 'text-rose-600'}`}>{message.text}</p>}
    </div>
  );
};
