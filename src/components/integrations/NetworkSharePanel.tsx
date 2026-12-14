import React from 'react';
import { Check, Copy, Globe } from 'lucide-react';

interface NetworkSharePanelProps {
  port: string;
  publicUrl: string;
  onPublicUrlChange: (value: string) => void;
  copiedKey: string | null;
  onCopy: (key: string, text: string) => void;
}

const INSTALL_COMMAND = 'winget install --id Cloudflare.cloudflared';

/** Host-side guide for sharing the bundled server through a Cloudflare Tunnel (no account needed for quick tunnels). */
export const NetworkSharePanel: React.FC<NetworkSharePanelProps> = ({
  port,
  publicUrl,
  onPublicUrlChange,
  copiedKey,
  onCopy
}) => {
  const runCommand = `cloudflared tunnel --url http://localhost:${port}`;
  const trimmed = publicUrl.trim();
  const looksValid = !trimmed || /^https:\/\/[^\s/]+/i.test(trimmed);

  const CommandRow = ({ id, text }: { id: string; text: string }) => (
    <div className="flex items-center gap-2">
      <code className="flex-1 min-w-0 px-3 py-2 rounded-xl bg-slate-900 text-slate-100 text-[11px] font-mono overflow-x-auto whitespace-nowrap">
        {text}
      </code>
      <button
        type="button"
        onClick={() => onCopy(id, text)}
        className="inline-flex items-center gap-1 px-2.5 py-2 rounded-lg text-[11px] font-bold bg-white border border-slate-200 hover:bg-slate-100 text-slate-700 shrink-0 cursor-pointer"
      >
        {copiedKey === id ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
        <span>{copiedKey === id ? '복사됨' : '복사'}</span>
      </button>
    </div>
  );

  return (
    <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-3">
      <div className="flex items-center gap-1.5 text-xs font-bold text-slate-800">
        <Globe className="w-3.5 h-3.5 text-indigo-600" />
        팀원과 공유하기 (Cloudflare Tunnel)
      </div>
      <p className="text-[11px] text-slate-600">
        팀원은 아무것도 설치하지 않고 주소와 토큰만으로 접속합니다. 호스트 PC에서만 아래 순서를 진행하세요.
      </p>

      <ol className="space-y-3 text-[11px] text-slate-700">
        <li className="space-y-1.5">
          <p className="font-bold">1. cloudflared 설치 (처음 한 번)</p>
          <CommandRow id="cf-install" text={INSTALL_COMMAND} />
        </li>
        <li className="space-y-1.5">
          <p className="font-bold">2. 터널 실행 (공유하는 동안 창을 켜 두세요)</p>
          <CommandRow id="cf-run" text={runCommand} />
          <p className="text-slate-500">
            출력에 나오는 <span className="font-mono">https://….trycloudflare.com</span> 주소를 복사합니다.
          </p>
        </li>
        <li className="space-y-1.5">
          <p className="font-bold">3. 공유 주소 입력</p>
          <input
            type="text"
            value={publicUrl}
            onChange={(e) => onPublicUrlChange(e.target.value)}
            placeholder="https://xxxx.trycloudflare.com"
            className={`w-full px-3 py-2 rounded-xl border bg-white text-xs font-mono ${
              looksValid ? 'border-slate-300' : 'border-rose-400'
            }`}
          />
          {!looksValid && <p className="text-rose-600">https:// 로 시작하는 주소를 입력하세요.</p>}
        </li>
        <li className="space-y-1">
          <p className="font-bold">4. 초대 링크 전달</p>
          <p className="text-slate-500">
            프로젝트 설정의 <b>초대 링크 복사</b>를 팀원에게 보내면 팀원이 서버 접속 창에 붙여넣어 바로 입장합니다.
          </p>
        </li>
      </ol>

      <ul className="list-disc pl-4 space-y-0.5 text-[11px] text-slate-500">
        <li>터널을 껐다 켜면 주소가 바뀝니다. 고정 주소는 Cloudflare 계정과 도메인이 있어야 합니다.</li>
        <li>이 방식에는 &quot;네트워크에 공개&quot;가 필요 없습니다. 서버는 이 PC에서만 열려 있고 토큰 인증이 항상 적용됩니다.</li>
        <li>토큰이 유출되면 인터넷에서 접속할 수 있으니 팀원에게만 전달하세요.</li>
      </ul>
    </div>
  );
};
