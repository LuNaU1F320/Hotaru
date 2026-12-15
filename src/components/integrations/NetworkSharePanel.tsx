import React, { useState } from 'react';
import { Check, ClipboardPaste, Cloud, Copy, ExternalLink, Eye, EyeOff, Globe, Network, Rocket, Server } from 'lucide-react';
import {
  CLOUDFLARE_CREATE_TOKEN_URL,
  CloudflareAccountInfo,
  CloudflareDeployResult,
  deployCloudflareWorker,
  generateRandomApiToken,
  isTauriDesktop,
  listCloudflareAccounts
} from '../../services/cloudflareDeploy';
import { openExternalUrl } from '../../utils/externalLink';
import { useMilestoneStore } from '../../store/useMilestoneStore';

interface NetworkSharePanelProps {
  port: string;
  publicUrl: string;
  onPublicUrlChange: (value: string) => void;
  copiedKey: string | null;
  onCopy: (key: string, text: string) => void;
}

const INSTALL_COMMAND = 'winget install --id Cloudflare.cloudflared';
const SETUP_COMMAND = 'npm run cloudflare:setup';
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
    summary: '호스트 PC 없이 상시 접속 · 디스코드·MCP·웹 관리 지원',
    limit: '무료 계정 1개 (일 10만 요청)'
  }
];

function readMode(): HostMode {
  const saved = localStorage.getItem(MODE_KEY);
  return saved === 'tailscale' || saved === 'workers' ? saved : 'tunnel';
}

/** Host-side guide for sharing the bundled server or deploying the Cloudflare Workers sync server. */
export const NetworkSharePanel: React.FC<NetworkSharePanelProps> = ({
  port,
  publicUrl,
  onPublicUrlChange,
  copiedKey,
  onCopy
}) => {
  const addServerBookmark = useMilestoneStore(s => s.addServerBookmark);
  const [mode, setMode] = useState<HostMode>(readMode);

  // Direct Cloudflare deploy state (in-memory only; CF API token is never persisted)
  const [cfToken, setCfToken] = useState('');
  const [showCfToken, setShowCfToken] = useState(false);
  const [accounts, setAccounts] = useState<CloudflareAccountInfo[]>([]);
  const [selectedAccountId, setSelectedAccountId] = useState('');
  const [workerName, setWorkerName] = useState('hotaru-sync');
  const [registerSubdomain, setRegisterSubdomain] = useState('');
  const [cfBusy, setCfBusy] = useState<'accounts' | 'deploy' | null>(null);
  const [cfError, setCfError] = useState<string | null>(null);
  const [deployResult, setDeployResult] = useState<CloudflareDeployResult | null>(null);
  const [bookmarked, setBookmarked] = useState(false);

  const runCommand = `cloudflared tunnel --url http://localhost:${port}`;
  const trimmed = publicUrl.trim();
  const looksValid =
    !trimmed || (mode === 'tailscale' ? /^(ws|http)s?:\/\/[^\s/]+/i.test(trimmed) : /^https:\/\/[^\s/]+/i.test(trimmed));

  const chooseMode = (next: HostMode) => {
    setMode(next);
    localStorage.setItem(MODE_KEY, next);
  };

  const selectedAccount = accounts.find(a => a.id === selectedAccountId) || null;
  const desktopAvailable = isTauriDesktop();

  const handleLoadAccounts = async (overrideToken?: string) => {
    const tokenToUse = (overrideToken ?? cfToken).trim();
    if (!tokenToUse) return;
    setCfError(null);
    setDeployResult(null);
    setBookmarked(false);
    setCfBusy('accounts');
    try {
      const list = await listCloudflareAccounts(tokenToUse);
      setAccounts(list);
      setSelectedAccountId(list[0]?.id || '');
    } catch (err: any) {
      setAccounts([]);
      setSelectedAccountId('');
      setCfError(typeof err === 'string' ? err : err?.message || 'Cloudflare 계정 조회에 실패했습니다.');
    } finally {
      setCfBusy(null);
    }
  };

  const handlePasteAndCheck = async () => {
    try {
      const text = (await navigator.clipboard.readText()).trim();
      if (!text) {
        setCfError('클립보드가 비어 있습니다. Cloudflare에서 생성한 토큰을 먼저 복사하세요.');
        return;
      }
      setCfToken(text);
      if (desktopAvailable) {
        await handleLoadAccounts(text);
      }
    } catch {
      setCfError('클립보드를 읽지 못했습니다. 입력 칸에 직접 붙여넣어 주세요.');
    }
  };

  const handleDirectDeploy = async () => {
    if (!selectedAccountId) return;
    setCfError(null);
    setBookmarked(false);
    setCfBusy('deploy');
    try {
      const apiToken = generateRandomApiToken();
      const result = await deployCloudflareWorker({
        cfApiToken: cfToken,
        accountId: selectedAccountId,
        workerName: workerName.trim() || 'hotaru-sync',
        apiToken,
        registerSubdomain: selectedAccount?.subdomain ? undefined : registerSubdomain.trim()
      });
      setDeployResult(result);
      // Clear the privileged Cloudflare API token immediately after deployment.
      setCfToken('');
    } catch (err: any) {
      setCfError(typeof err === 'string' ? err : err?.message || 'Cloudflare 배포에 실패했습니다.');
    } finally {
      setCfBusy(null);
    }
  };

  const handleAddDeployedBookmark = () => {
    if (!deployResult) return;
    addServerBookmark(workerName.trim() || 'Hotaru Cloudflare', deployResult.url, deployResult.apiToken);
    setBookmarked(true);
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
        <div className="space-y-4">
          <p className="text-[11px] text-slate-600">
            서버가 Cloudflare에서 상시로 돌아가므로 호스트 PC가 꺼져도 팀원이 접속할 수 있습니다. 실시간 동기화, 디스코드 알림, MCP(<span className="font-mono">/mcp</span>), 서버 쪽 GitHub/Notion 동기화, 웹 관리 화면(<span className="font-mono">/admin</span>)을 모두 지원합니다.
          </p>

          {/* Option C: Direct deploy from desktop app */}
          <div className="p-3.5 rounded-xl bg-white border border-indigo-200 space-y-2.5 text-[11px]">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 font-bold text-slate-800">
                <Rocket className="w-3.5 h-3.5 text-indigo-600" />
                앱에서 바로 배포 (권장 · 터미널 불필요)
              </span>
              {!desktopAvailable && (
                <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-slate-100 text-slate-500">
                  데스크톱 앱 전용
                </span>
              )}
            </div>
            <p className="text-slate-500">
              아래 <b>토큰 만들기</b> 버튼을 누르면 필요한 권한(Workers 편집 · 계정 조회)이 미리 채워진 Cloudflare 화면이 열립니다. 토큰 생성 후 복사해 붙여넣으면 서버 배포와 접속 토큰(API_TOKEN) 생성·등록까지 한 번에 끝납니다. 입력한 Cloudflare 토큰은 저장되지 않고 배포 직후 즉시 삭제됩니다.
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void openExternalUrl(CLOUDFLARE_CREATE_TOKEN_URL)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold bg-indigo-50 border border-indigo-200 hover:bg-indigo-100 text-indigo-700 cursor-pointer"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                1. Cloudflare 토큰 만들기 (권한 자동 입력)
              </button>
              <button
                type="button"
                disabled={!desktopAvailable || cfBusy !== null}
                onClick={() => void handlePasteAndCheck()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-white border border-slate-300 hover:bg-slate-100 disabled:opacity-40 text-slate-700 cursor-pointer"
              >
                <ClipboardPaste className="w-3.5 h-3.5" />
                2. 클립보드 붙여넣기 &amp; 확인
              </button>
            </div>
            <div className="flex gap-2">
              <div className="relative flex-1 min-w-0">
                <input
                  type={showCfToken ? 'text' : 'password'}
                  value={cfToken}
                  onChange={(e) => setCfToken(e.target.value)}
                  placeholder="복사한 Cloudflare API Token 붙여넣기"
                  autoComplete="off"
                  disabled={!desktopAvailable || cfBusy !== null}
                  className="w-full pl-3 pr-9 py-2 text-xs font-mono bg-slate-50 border border-slate-300 rounded-xl disabled:opacity-50"
                />
                <button
                  type="button"
                  onClick={() => setShowCfToken(!showCfToken)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                  aria-label="토큰 보기"
                >
                  {showCfToken ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                </button>
              </div>
              <button
                type="button"
                disabled={!desktopAvailable || !cfToken.trim() || cfBusy !== null}
                onClick={() => void handleLoadAccounts()}
                className="px-3 py-2 rounded-xl text-xs font-bold bg-slate-900 hover:bg-black disabled:opacity-40 text-white cursor-pointer shrink-0"
              >
                {cfBusy === 'accounts' ? '확인 중...' : '계정 확인'}
              </button>
            </div>

            {accounts.length > 0 && (
              <div className="space-y-2 pt-1 border-t border-slate-100">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">Cloudflare 계정</label>
                    <select
                      value={selectedAccountId}
                      onChange={(e) => setSelectedAccountId(e.target.value)}
                      className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-xl"
                    >
                      {accounts.map(acc => (
                        <option key={acc.id} value={acc.id}>
                          {acc.name} {acc.subdomain ? `(${acc.subdomain}.workers.dev)` : '(서브도메인 미등록)'}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">Worker 이름</label>
                    <input
                      type="text"
                      value={workerName}
                      onChange={(e) => setWorkerName(e.target.value)}
                      placeholder="hotaru-sync"
                      className="w-full px-2.5 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded-xl"
                    />
                  </div>
                </div>

                {selectedAccount && !selectedAccount.subdomain && (
                  <div>
                    <label className="block text-[11px] font-semibold text-amber-700 mb-1">
                      새 workers.dev 서브도메인 이름 (처음 한 번)
                    </label>
                    <input
                      type="text"
                      value={registerSubdomain}
                      onChange={(e) => setRegisterSubdomain(e.target.value)}
                      placeholder="예: my-team-hotaru"
                      className="w-full px-2.5 py-1.5 text-xs font-mono bg-white border border-amber-300 rounded-xl"
                    />
                  </div>
                )}

                <button
                  type="button"
                  disabled={cfBusy !== null || (!selectedAccount?.subdomain && !registerSubdomain.trim())}
                  onClick={() => void handleDirectDeploy()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold bg-indigo-600 hover:bg-indigo-700 disabled:opacity-40 text-white cursor-pointer"
                >
                  <Rocket className="w-3.5 h-3.5" />
                  {cfBusy === 'deploy' ? '배포 중...' : 'Cloudflare에 바로 배포'}
                </button>
              </div>
            )}

            {cfError && <p className="text-rose-600 font-medium">{cfError}</p>}

            {deployResult && (
              <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 space-y-2 text-emerald-900">
                <p className="font-bold">
                  배포 완료! {deployResult.healthOk ? '서버 정상 응답을 확인했습니다.' : '새 서브도메인은 최대 5분 뒤 열릴 수 있습니다.'}
                </p>
                <div className="space-y-1">
                  <div className="font-semibold text-[11px]">서버 주소</div>
                  <CommandRow id="cf-deployed-url" text={deployResult.url} />
                </div>
                <div className="space-y-1">
                  <div className="font-semibold text-[11px]">생성된 API Token (꼭 따로 저장하세요)</div>
                  <CommandRow id="cf-deployed-token" text={deployResult.apiToken} />
                </div>
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    disabled={bookmarked}
                    onClick={handleAddDeployedBookmark}
                    className="px-3 py-1.5 rounded-lg text-xs font-bold bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 text-white cursor-pointer"
                  >
                    {bookmarked ? '저장된 서버 목록에 추가됨' : '저장된 서버 목록에 바로 추가'}
                  </button>
                  <span className="text-[11px] font-mono text-emerald-800">관리 화면: {deployResult.adminUrl}</span>
                </div>
              </div>
            )}
          </div>

          {/* Option A: 1-line terminal setup wizard */}
          <div className="space-y-1.5 text-[11px] text-slate-700">
            <p className="font-bold">터미널 원클릭 설치 마법사 (한 줄 실행)</p>
            <CommandRow id="cfw-setup" text={SETUP_COMMAND} />
            <p className="text-slate-500">
              로그인, 접속 토큰 생성·등록, 배포, 상태 확인까지 한 번에 진행합니다. 자세한 안내와 브라우저 Deploy 버튼은 <span className="font-mono">cloudflare/README.md</span>를 참고하세요.
            </p>
          </div>

          <ul className="list-disc pl-4 space-y-0.5 text-[11px] text-slate-500">
            <li>이 PC의 내장 서버는 이 방식에서 쓰지 않습니다. 위의 공유 주소 설정도 필요 없습니다.</li>
            <li>배포 후 프로젝트 설정 &gt; 서버 연결에서 서버를 변경하고 초대 링크를 팀원에게 전달하세요.</li>
          </ul>
        </div>
      )}
    </div>
  );
};
