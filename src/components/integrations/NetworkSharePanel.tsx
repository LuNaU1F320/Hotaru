import React, { useState } from 'react';
import { Check, Cloud, Copy, Globe, Network, Server } from 'lucide-react';

interface NetworkSharePanelProps {
  port: string;
  publicUrl: string;
  onPublicUrlChange: (value: string) => void;
  copiedKey: string | null;
  onCopy: (key: string, text: string) => void;
}

const INSTALL_COMMAND = 'winget install --id Cloudflare.cloudflared';
const MODE_KEY = 'hotaru_host_mode_v1';

type HostMode = 'tailscale' | 'tunnel' | 'workers';

const MODES: { id: HostMode; title: string; icon: React.ReactNode; summary: string; limit: string }[] = [
  {
    id: 'tailscale',
    title: '이 PC + Tailscale',
    icon: <Network className="w-3.5 h-3.5" />,
    summary: '팀원 모두 Tailscale에 가입해 같은 네트워크로 접속',
    limit: '호스트 PC가 켜져 있어야 함'
  },
  {
    id: 'tunnel',
    title: '이 PC + Cloudflare Tunnel',
    icon: <Globe className="w-3.5 h-3.5" />,
    summary: '팀원은 설치 없이 주소와 토큰만으로 접속',
    limit: '호스트 PC와 터널 창이 켜져 있어야 함'
  },
  {
    id: 'workers',
    title: 'Cloudflare 서버',
    icon: <Cloud className="w-3.5 h-3.5" />,
    summary: '호스트 PC 없이 상시 접속 (무료 계정 1개)',
    limit: '디스코드 알림, MCP, 서버 쪽 GitHub/Notion은 아직 없음'
  }
];

const DEPLOY_COMMANDS = [
  'cd <Hotaru 폴더>\\cloudflare',
  'npm install',
  'npx wrangler login',
  'npx wrangler secret put API_TOKEN',
  'npx wrangler deploy'
];

function readMode(): HostMode {
  const saved = localStorage.getItem(MODE_KEY);
  return saved === 'tailscale' || saved === 'workers' ? saved : 'tunnel';
}

/** Host-side guide for sharing the bundled server through a Cloudflare Tunnel (no account needed for quick tunnels). */
export const NetworkSharePanel: React.FC<NetworkSharePanelProps> = ({
  port,
  publicUrl,
  onPublicUrlChange,
  copiedKey,
  onCopy
}) => {
  const [mode, setMode] = useState<HostMode>(readMode);
  const runCommand = `cloudflared tunnel --url http://localhost:${port}`;
  const trimmed = publicUrl.trim();
  const looksValid =
    !trimmed || (mode === 'tailscale' ? /^(ws|http)s?:\/\/[^\s/]+/i.test(trimmed) : /^https:\/\/[^\s/]+/i.test(trimmed));

  const chooseMode = (next: HostMode) => {
    setMode(next);
    localStorage.setItem(MODE_KEY, next);
  };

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

  const active = MODES.find(m => m.id === mode)!;
  const addressInput = (placeholder: string, error: string) => (
    <>
      <input
        type="text"
        value={publicUrl}
        onChange={(e) => onPublicUrlChange(e.target.value)}
        placeholder={placeholder}
        className={`w-full px-3 py-2 rounded-xl border bg-white text-xs font-mono ${
          looksValid ? 'border-slate-300' : 'border-rose-400'
        }`}
      />
      {!looksValid && <p className="text-rose-600">{error}</p>}
    </>
  );

  return (
    <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-3">
      <div className="flex items-center gap-1.5 text-xs font-bold text-slate-800">
        <Server className="w-3.5 h-3.5 text-indigo-600" />
        팀원과 공유하는 방식
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
        {MODES.map(m => (
          <button
            key={m.id}
            type="button"
            onClick={() => chooseMode(m.id)}
            className={`text-left p-3 rounded-xl border text-[11px] space-y-1 cursor-pointer transition-colors ${
              mode === m.id ? 'border-indigo-500 bg-indigo-50' : 'border-slate-200 bg-white hover:bg-slate-100'
            }`}
          >
            <span className="flex items-center gap-1.5 font-bold text-slate-800">
              {m.icon}
              {m.title}
            </span>
            <span className="block text-slate-600">{m.summary}</span>
            <span className="block text-slate-500">{m.limit}</span>
          </button>
        ))}
      </div>

      <p className="text-[11px] font-bold text-slate-800">{active.title}</p>

      {mode === 'tailscale' && (
        <ol className="space-y-3 text-[11px] text-slate-700">
          <li className="space-y-1">
            <p className="font-bold">1. 호스트와 팀원 모두 Tailscale 설치 후 같은 네트워크에 로그인</p>
          </li>
          <li className="space-y-1">
            <p className="font-bold">2. 위의 &quot;네트워크에 공개&quot;를 켜고 내장 서버를 다시 시작</p>
          </li>
          <li className="space-y-1.5">
            <p className="font-bold">3. 호스트의 Tailscale 주소 입력</p>
            {addressInput(`ws://100.x.y.z:${port}`, "ws:// 또는 http:// 로 시작하는 주소를 입력하세요.")}
          </li>
          <li className="space-y-1">
            <p className="font-bold">4. 초대 링크 전달</p>
            <p className="text-slate-500">프로젝트 설정의 <b>초대 링크 복사</b>를 팀원에게 보냅니다.</p>
          </li>
        </ol>
      )}

      {mode === 'tunnel' && (
        <>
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
              {addressInput("https://xxxx.trycloudflare.com", "https:// 로 시작하는 주소를 입력하세요.")}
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
        </>
      )}

      {mode === 'workers' && (
        <>
          <p className="text-[11px] text-slate-600">
            서버가 Cloudflare에서 상시로 돌아가므로 호스트 PC가 꺼져도 팀원이 접속할 수 있습니다. 서버를 올리는 호스트만 무료 Cloudflare 계정(카드 불필요)이 필요합니다. 처음이라면 저장소의 <span className="font-mono">cloudflare/README.md</span> 가이드를 먼저 읽어 보세요.
          </p>
          <ol className="space-y-3 text-[11px] text-slate-700">
            <li className="space-y-1">
              <p className="font-bold">0. 준비 (처음 한 번)</p>
              <p className="text-slate-500">
                Node.js 설치, Cloudflare 가입, 대시보드의 Workers &amp; Pages를 한 번 열어 <span className="font-mono">workers.dev</span> 서브도메인 등록. 터미널은 관리자 권한이 아닌 일반 PowerShell로 여세요.
              </p>
            </li>
            <li className="space-y-1.5">
              <p className="font-bold">1. cloudflare 폴더에서 배포</p>
              {DEPLOY_COMMANDS.map((c, i) => (
                <CommandRow key={c} id={`cfw-${i}`} text={c} />
              ))}
              <p className="text-slate-500">
                <span className="font-mono">secret put</span> 에서 입력하는 길고 무작위인 값이 API Token입니다. Cloudflare는 이 값을 다시 보여 주지 않으니 따로 저장해 두세요. 배포가 끝나면{' '}
                <span className="font-mono">https://hotaru-sync.&lt;계정&gt;.workers.dev</span> 주소가 나옵니다.
              </p>
            </li>
            <li className="space-y-1">
              <p className="font-bold">2. 허브의 서버 접속에 그 주소와 토큰 추가</p>
            </li>
            <li className="space-y-1">
              <p className="font-bold">3. 프로젝트 설정 &gt; 서버 연결에서 서버를 방금 추가한 서버로 바꾸고 초대 링크 전달</p>
            </li>
          </ol>
          <ul className="list-disc pl-4 space-y-0.5 text-[11px] text-slate-500">
            <li>이 PC의 내장 서버는 이 방식에서 쓰지 않습니다. 위의 공유 주소 설정도 필요 없습니다.</li>
            <li>디스코드 알림, MCP, 서버 쪽 GitHub/Notion 동기화는 이 서버에서 아직 동작하지 않습니다.</li>
          </ul>
        </>
      )}
    </div>
  );
};
