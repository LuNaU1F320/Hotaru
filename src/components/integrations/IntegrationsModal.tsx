import React, { useEffect, useMemo, useState } from 'react';
import { isTauri } from '@tauri-apps/api/core';
import { useMilestoneStore } from '../../store/useMilestoneStore';
import { testGitHubConnection } from '../../integrations/githubClient';
import { testNotionConnection } from '../../integrations/notionClient';
import { generateProjectBriefingMarkdown } from '../../integrations/briefingFormatter';
import { openExternalUrl } from '../../utils/externalLink';
import { getSyncHttpBaseUrl, reconnectSyncServer } from '../../crdt/provider';
import { LOCAL_SERVER_ID, NONE_SERVER_ID, resolveServer } from '../../services/serverBookmarks';
import { NetworkSharePanel } from './NetworkSharePanel';
import { DiscordSettingsSection } from '../modal/DiscordSettingsSection';
import {
  BundledMcpInfo,
  SyncServerStatus,
  generateSyncApiToken,
  isValidSyncApiToken,
  getBundledMcpInfo,
  getSyncServerStatus,
  startBundledSyncServer,
  stopBundledSyncServer
} from '../../services/syncServer';
import { SyncConflictPolicy } from '../../types/milestone';
import {
  X,
  ExternalLink,
  CheckCircle2,
  AlertCircle,
  AlertTriangle,
  RefreshCw,
  Eye,
  EyeOff,
  Bell,
  Database,
  GitBranch,
  Network,
  Copy,
  Check,
  UploadCloud,
  DownloadCloud,
  Unlink,
  Play,
  Square
} from 'lucide-react';

export const IntegrationsModal: React.FC = () => {
  const {
    isIntegrationsModalOpen,
    closeIntegrationsModal,
    integrationSettings,
    saveIntegrationSettings,
    pushIntegrationsToRemoteServer,
    disconnectGitHub,
    disconnectNotion,
    previewGitHubSync,
    applyGitHubPull,
    applyGitHubPush,
    clearGitHubPreview,
    githubPreviewResult,
    previewNotionSync,
    applyNotionSync,
    pushSelectedToNotion,
    clearNotionPreview,
    notionPreviewItems,
    notionPreviewResult,
    isSyncingExternal,
    isSyncConnected,
    syncServerUrl,
    setSyncServerUrl,
    milestones,
    currentProject,
    serverBookmarks
  } = useMilestoneStore();

  const [activeTab, setActiveTab] = useState<'github' | 'notion' | 'discord' | 'tailscale'>('github');

  // GitHub Form State
  const [ghToken, setGhToken] = useState(integrationSettings.github.token);
  const [ghRepo, setGhRepo] = useState(integrationSettings.github.repo);
  const [ghUser, setGhUser] = useState(integrationSettings.github.authenticatedUser || '');
  const [ghPolicy, setGhPolicy] = useState<SyncConflictPolicy>(
    integrationSettings.github.conflictPolicy || 'latest'
  );
  const [autoSyncGh, setAutoSyncGh] = useState(
    integrationSettings.syncNetwork?.autoSyncGitHub ?? false
  );
  const [showGhToken, setShowGhToken] = useState(false);
  const [ghTesting, setGhTesting] = useState(false);
  const [ghTestResult, setGhTestResult] = useState<{ success?: boolean; message?: string } | null>(null);
  const [remotePushBusy, setRemotePushBusy] = useState(false);
  const [remotePushMsg, setRemotePushMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [selectedGhPullIds, setSelectedGhPullIds] = useState<string[]>([]);
  const [selectedGhPushIds, setSelectedGhPushIds] = useState<string[]>([]);

  // Notion Form State
  const [notionToken, setNotionToken] = useState(integrationSettings.notion.token);
  const [notionDbId, setNotionDbId] = useState(integrationSettings.notion.databaseId);
  const [showNotionToken, setShowNotionToken] = useState(false);
  const [notionTesting, setNotionTesting] = useState(false);
  const [notionTestResult, setNotionTestResult] = useState<{ success?: boolean; message?: string } | null>(null);
  const [selectedNotionPullIds, setSelectedNotionPullIds] = useState<string[]>([]);
  const [selectedNotionPushIds, setSelectedNotionPushIds] = useState<string[]>([]);

  // Tailscale & MCP State
  const [networkUrl, setNetworkUrl] = useState(
    integrationSettings.syncNetwork?.serverUrl || syncServerUrl || 'ws://localhost:38124'
  );
  const [apiToken, setApiToken] = useState(integrationSettings.syncNetwork?.apiToken || '');
  const [exposeToNetwork, setExposeToNetwork] = useState(
    integrationSettings.syncNetwork?.exposeToNetwork ?? false
  );
  const [publicUrl, setPublicUrl] = useState(integrationSettings.syncNetwork?.publicUrl || '');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [syncStatusMsg, setSyncStatusMsg] = useState<string | null>(null);
  const [bundledSyncStatus, setBundledSyncStatus] = useState<SyncServerStatus | null>(null);
  const [bundledSyncBusy, setBundledSyncBusy] = useState(false);
  const [showSyncToken, setShowSyncToken] = useState(false);
  const [bundledMcpInfo, setBundledMcpInfo] = useState<BundledMcpInfo | null>(null);

  useEffect(() => {
    if (!isIntegrationsModalOpen || !isTauri()) return;
    getSyncServerStatus().then(setBundledSyncStatus);
    getBundledMcpInfo().then(setBundledMcpInfo);
  }, [isIntegrationsModalOpen, activeTab]);

  const handleToggleBundledSyncServer = async () => {
    setBundledSyncBusy(true);
    try {
      const stopping = Boolean(bundledSyncStatus?.running && bundledSyncStatus?.managedByApp);
      // The bundled server always requires a token; generate one on first start.
      const token = isValidSyncApiToken(apiToken) ? apiToken.trim() : generateSyncApiToken();
      if (!stopping && token !== apiToken) setApiToken(token);
      const nextStatus = stopping
        ? await stopBundledSyncServer()
        : await startBundledSyncServer(token, exposeToNetwork);
      setBundledSyncStatus(nextStatus);
      if (nextStatus.running) {
        const nextUrl = networkUrl.trim() || 'ws://127.0.0.1:38124';
        reconnectSyncServer(nextUrl, token);
        setSyncServerUrl(nextUrl, token);
      }
      if (nextStatus.message) {
        setSyncStatusMsg(nextStatus.message);
        setTimeout(() => setSyncStatusMsg(null), 3500);
      }
    } catch (err: any) {
      // Tauri command errors arrive as plain strings
      setSyncStatusMsg(
        (typeof err === 'string' ? err : err?.message) || '내장 Sync 서버 제어 중 오류가 발생했습니다.'
      );
      getSyncServerStatus().then(setBundledSyncStatus);
    } finally {
      setBundledSyncBusy(false);
    }
  };

  const projectBriefing = useMemo(
    () =>
      generateProjectBriefingMarkdown(
        currentProject?.name || 'Hotaru Project',
        milestones,
        currentProject?.targetLaunchDate
      ),
    [currentProject?.name, currentProject?.targetLaunchDate, milestones]
  );

  if (!isIntegrationsModalOpen) return null;

  const httpOrigin = networkUrl
    .trim()
    .replace(/^wss:\/\//, 'https://')
    .replace(/^ws:\/\//, 'http://')
    .replace(/\/+$/, '');

  const localServerPort = (() => {
    try {
      return new URL(httpOrigin || 'http://127.0.0.1:38124').port || '38124';
    } catch {
      return '38124';
    }
  })();
  // Each project is its own room on the server; the MCP clients below are pinned to the open project's server & room.
  const projectSyncLink = currentProject?.sync;
  const isMcpLocalOnly = projectSyncLink?.serverId === NONE_SERVER_ID;
  const isRemoteTeamServer = Boolean(
    projectSyncLink && projectSyncLink.serverId !== LOCAL_SERVER_ID && projectSyncLink.serverId !== NONE_SERVER_ID
  );
  const resolvedMcpServer = projectSyncLink
    ? resolveServer(projectSyncLink.serverId, serverBookmarks, apiToken.trim())
    : null;
  const mcpHttpOrigin = resolvedMcpServer
    ? getSyncHttpBaseUrl(resolvedMcpServer.url).replace(/\/+$/, '')
    : httpOrigin || 'http://127.0.0.1:38124';
  const mcpToken = resolvedMcpServer ? resolvedMcpServer.token.trim() : apiToken.trim();
  const mcpRoom = projectSyncLink?.room || '';
  const mcpServerLabel = resolvedMcpServer?.name || '이 PC (내장 서버)';

  const mcpCommand = bundledMcpInfo?.nodeCommand || 'node';
  const mcpArgsPath =
    bundledMcpInfo?.mcpScriptPath || '<HOTARU_INSTALL_DIR>/resources/server/hotaru-mcp-server.cjs';

  const mcpSnippet = JSON.stringify(
    {
      mcpServers: {
        'hotaru-tailscale-http': {
          type: 'streamable-http',
          url: `${mcpHttpOrigin}/mcp`,
          ...(mcpToken || mcpRoom
            ? {
                headers: {
                  ...(mcpToken ? { Authorization: `Bearer ${mcpToken}` } : {}),
                  ...(mcpRoom ? { 'X-Hotaru-Room': mcpRoom } : {})
                }
              }
            : {})
        },
        'hotaru-local': {
          command: mcpCommand,
          args: [mcpArgsPath],
          env: {
            HOTARU_SERVER_URL: mcpHttpOrigin,
            ...(mcpToken ? { HOTARU_API_TOKEN: mcpToken } : {}),
            ...(mcpRoom ? { HOTARU_ROOM: mcpRoom } : {})
          }
        }
      }
    },
    null,
    2
  );

  const buildCurrentSettings = (overrideUser?: string) => ({
    github: {
      ...integrationSettings.github,
      enabled: Boolean(ghToken.trim() && ghRepo.trim()),
      token: ghToken.trim(),
      repo: ghRepo.trim(),
      authenticatedUser: (overrideUser ?? ghUser).trim() || undefined,
      conflictPolicy: ghPolicy
    },
    notion: {
      ...integrationSettings.notion,
      enabled: Boolean(notionToken.trim() && notionDbId.trim()),
      token: notionToken.trim(),
      databaseId: notionDbId.trim()
    },
    syncNetwork: {
      serverUrl: networkUrl.trim() || 'ws://localhost:38124',
      apiToken: apiToken.trim(),
      autoSyncGitHub: autoSyncGh,
      exposeToNetwork,
      publicUrl: publicUrl.trim() || undefined
    }
  });

  const handleSave = () => {
    saveIntegrationSettings(buildCurrentSettings());
    setSyncStatusMsg('설정이 저장되었습니다.');
    setTimeout(() => setSyncStatusMsg(null), 3000);
  };

  const handlePushIntegrationsToServer = async () => {
    saveIntegrationSettings(buildCurrentSettings());
    setRemotePushBusy(true);
    setRemotePushMsg(null);
    try {
      const res = await pushIntegrationsToRemoteServer();
      setRemotePushMsg({ ok: res.ok, text: res.message });
    } finally {
      setRemotePushBusy(false);
    }
  };

  const handleTestGitHub = async () => {
    if (!ghRepo.trim()) {
      setGhTestResult({ success: false, message: '저장소(owner/repo)를 입력해주세요.' });
      return;
    }
    setGhTesting(true);
    setGhTestResult(null);
    try {
      const res = await testGitHubConnection(ghToken, ghRepo);
      if (res.success) {
        const login = res.authenticatedUser?.login || '';
        if (login) {
          setGhUser(login);
          saveIntegrationSettings(buildCurrentSettings(login));
        }
        setGhTestResult({
          success: true,
          message: `${res.repoFullName}${login ? ` (@${login})` : ''} · 이슈 ${res.openIssuesCount}개`
        });
      } else {
        setGhTestResult({ success: false, message: res.error || '연결 실패' });
      }
    } catch (err: any) {
      setGhTestResult({ success: false, message: err?.message || '연결 오류' });
    } finally {
      setGhTesting(false);
    }
  };

  const handleDisconnectGitHub = () => {
    disconnectGitHub();
    setGhToken('');
    setGhRepo('');
    setGhUser('');
    setGhTestResult(null);
    setSelectedGhPullIds([]);
    setSelectedGhPushIds([]);
    setSyncStatusMsg('GitHub 연동이 해제되었습니다.');
  };

  const handleCheckGitHub = async () => {
    saveIntegrationSettings(buildCurrentSettings());
    const res = await previewGitHubSync();
    if (res.result) {
      if (res.result.authenticatedUser?.login) {
        setGhUser(res.result.authenticatedUser.login);
      }
      setSelectedGhPullIds(res.result.pullItems.map(i => i.id));
      setSelectedGhPushIds(res.result.pushItems.map(i => i.id));
    }
    setSyncStatusMsg(res.message);
  };

  const handleApplyGitHubPull = async () => {
    const res = await applyGitHubPull(selectedGhPullIds);
    setSelectedGhPullIds([]);
    setSyncStatusMsg(res.message);
  };

  const handleApplyGitHubPush = async () => {
    const res = await applyGitHubPush(selectedGhPushIds);
    setSelectedGhPushIds([]);
    setSyncStatusMsg(res.message);
  };

  const handleTestNotion = async () => {
    if (!notionToken.trim() || !notionDbId.trim()) {
      setNotionTestResult({ success: false, message: '토큰과 데이터베이스 ID를 모두 입력해주세요.' });
      return;
    }
    setNotionTesting(true);
    setNotionTestResult(null);
    try {
      const res = await testNotionConnection(notionToken, notionDbId);
      if (res.success) {
        setNotionTestResult({ success: true, message: `"${res.databaseTitle}" 연결됨` });
      } else {
        setNotionTestResult({ success: false, message: res.error || '연결 실패' });
      }
    } catch (err: any) {
      setNotionTestResult({ success: false, message: err?.message || '연결 오류' });
    } finally {
      setNotionTesting(false);
    }
  };

  const handleDisconnectNotion = () => {
    disconnectNotion();
    setNotionToken('');
    setNotionDbId('');
    setNotionTestResult(null);
    setSelectedNotionPullIds([]);
    setSelectedNotionPushIds([]);
    setSyncStatusMsg('Notion 연동이 해제되었습니다.');
  };

  const handleCheckNotion = async () => {
    saveIntegrationSettings(buildCurrentSettings());
    const res = await previewNotionSync();
    if (res.result) {
      setSelectedNotionPullIds(
        res.result.items
          .filter(item => item.action !== 'unchanged' && item.validationErrors.length === 0)
          .map(item => item.id)
      );
      setSelectedNotionPushIds(
        (res.result.pushItems || [])
          .filter(item => item.action !== 'unchanged')
          .map(item => item.id)
      );
    }
    setSyncStatusMsg(res.message);
  };

  const handleApplyNotionPull = async () => {
    const res = await applyNotionSync(selectedNotionPullIds);
    setSelectedNotionPullIds([]);
    setSyncStatusMsg(res.message);
  };

  const handleApplyNotionPush = async () => {
    const res = await pushSelectedToNotion(selectedNotionPushIds);
    setSelectedNotionPushIds([]);
    setSyncStatusMsg(res.message);
  };

  const handleReconnectNetwork = () => {
    saveIntegrationSettings(buildCurrentSettings());
    setSyncServerUrl(networkUrl, apiToken);
    setSyncStatusMsg(`Sync 서버(${networkUrl}) 재연결 시작`);
  };

  const handleCopy = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 2000);
    } catch {}
  };

  const toggleId = (list: string[], setter: React.Dispatch<React.SetStateAction<string[]>>, id: string) => {
    setter(list.includes(id) ? list.filter(x => x !== id) : [...list, id]);
  };

  const notionPushChanges = (notionPreviewResult?.pushItems || []).filter(i => i.action !== 'unchanged');
  const notionPullChanges = notionPreviewItems.filter(i => i.action !== 'unchanged');

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs select-none animate-in fade-in duration-150">
      <div className="bg-white rounded-3xl shadow-2xl border border-slate-200 w-full max-w-3xl overflow-hidden flex flex-col max-h-[92vh]">
        {/* Modal Header */}
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between bg-slate-50/70">
          <h2 className="text-base font-bold text-slate-900">외부 서비스 연동</h2>
          <button
            onClick={closeIntegrationsModal}
            className="p-2 text-slate-400 hover:text-slate-600 rounded-xl hover:bg-slate-100 transition-colors"
            aria-label="닫기"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Tab Selection */}
        <div className="flex border-b border-slate-200 bg-white px-6 pt-3 gap-2">
          <button
            onClick={() => setActiveTab('github')}
            className={`flex items-center gap-2 pb-3 px-3 text-xs font-bold border-b-2 transition-all ${
              activeTab === 'github'
                ? 'border-indigo-600 text-indigo-600'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <GitBranch className="w-4 h-4" />
            <span>GitHub</span>
            {integrationSettings.github.enabled && (
              <span className="w-2 h-2 rounded-full bg-emerald-500" />
            )}
          </button>

          <button
            onClick={() => setActiveTab('notion')}
            className={`flex items-center gap-2 pb-3 px-3 text-xs font-bold border-b-2 transition-all ${
              activeTab === 'notion'
                ? 'border-indigo-600 text-indigo-600'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <Database className="w-4 h-4" />
            <span>Notion</span>
            {integrationSettings.notion.enabled && (
              <span className="w-2 h-2 rounded-full bg-emerald-500" />
            )}
          </button>

          <button
            onClick={() => setActiveTab('discord')}
            className={`flex items-center gap-2 pb-3 px-3 text-xs font-bold border-b-2 transition-all ${
              activeTab === 'discord'
                ? 'border-indigo-600 text-indigo-600'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <Bell className="w-4 h-4" />
            <span>Discord</span>
          </button>

          <button
            onClick={() => setActiveTab('tailscale')}
            className={`flex items-center gap-2 pb-3 px-3 text-xs font-bold border-b-2 transition-all ${
              activeTab === 'tailscale'
                ? 'border-indigo-600 text-indigo-600'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <Network className="w-4 h-4" />
            <span>Sync & MCP</span>
            <span
              className={`w-2 h-2 rounded-full ${
                isSyncConnected ? 'bg-emerald-500 animate-pulse' : 'bg-slate-300'
              }`}
            />
          </button>
        </div>

        {/* Modal Body */}
        <div className="p-6 overflow-y-auto space-y-5 flex-1">
          {activeTab === 'github' && (
            <div className="space-y-4">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <label className="font-bold text-slate-700">저장소</label>
                  {ghUser && (
                    <span className="text-[11px] font-semibold text-indigo-600">@{ghUser}</span>
                  )}
                </div>
                <input
                  type="text"
                  placeholder="owner/repo 또는 https://github.com/owner/repo"
                  value={ghRepo}
                  onChange={(e) => setGhRepo(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 font-mono"
                />
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <label className="font-bold text-slate-700">Personal Access Token (PAT)</label>
                  <button
                    type="button"
                    onClick={() => openExternalUrl('https://github.com/settings/tokens')}
                    className="text-indigo-600 hover:text-indigo-700 inline-flex items-center gap-1 font-semibold text-[11px]"
                  >
                    <span>토큰 발급</span>
                    <ExternalLink className="w-3 h-3" />
                  </button>
                </div>
                <div className="relative">
                  <input
                    type={showGhToken ? 'text' : 'password'}
                    placeholder="ghp_... 또는 github_pat_..."
                    value={ghToken}
                    onChange={(e) => setGhToken(e.target.value)}
                    className="w-full pl-3.5 pr-10 py-2.5 rounded-xl border border-slate-300 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 font-mono"
                  />
                  <button
                    type="button"
                    onClick={() => setShowGhToken(!showGhToken)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                  >
                    {showGhToken ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-xs font-bold text-slate-700">충돌 해결</label>
                  <select
                    value={ghPolicy}
                    onChange={(e) => setGhPolicy(e.target.value as SyncConflictPolicy)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs bg-white"
                  >
                    <option value="latest">최신 수정 우선</option>
                    <option value="app">앱 우선</option>
                    <option value="remote">GitHub 우선</option>
                  </select>
                </div>
                <div className="flex items-end">
                  <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer bg-slate-50 border border-slate-200 px-3 py-2 rounded-xl w-full">
                    <input
                      type="checkbox"
                      checked={autoSyncGh}
                      onChange={(e) => setAutoSyncGh(e.target.checked)}
                      className="rounded border-slate-300 text-indigo-600"
                    />
                    <span>자동 동기화</span>
                  </label>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleTestGitHub}
                  disabled={ghTesting}
                  className="px-3.5 py-2 rounded-xl text-xs font-bold bg-slate-100 hover:bg-slate-200 text-slate-700 disabled:opacity-50"
                >
                  {ghTesting ? '확인 중...' : '연결 테스트'}
                </button>
                {(integrationSettings.github.enabled || ghToken.trim() || ghRepo.trim()) && (
                  <button
                    type="button"
                    onClick={handleDisconnectGitHub}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200"
                  >
                    <Unlink className="w-3.5 h-3.5" />
                    <span>연동 해제</span>
                  </button>
                )}
                {ghTestResult && (
                  <span
                    className={`inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-xl border ${
                      ghTestResult.success
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                        : 'bg-rose-50 text-rose-700 border-rose-200'
                    }`}
                  >
                    {ghTestResult.success ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                    ) : (
                      <AlertCircle className="w-4 h-4 text-rose-600" />
                    )}
                    <span>{ghTestResult.message}</span>
                  </span>
                )}
              </div>

              {isRemoteTeamServer && (
                <div className="p-3.5 rounded-2xl bg-indigo-50/70 border border-indigo-200/80 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-[11px] text-indigo-900 leading-relaxed">
                      팀 서버(<span className="font-semibold">{mcpServerLabel}</span>)의 MCP 동기화에서도 이 설정을 사용하려면 서버에 저장하세요.
                    </p>
                    <button
                      type="button"
                      disabled={remotePushBusy}
                      onClick={() => void handlePushIntegrationsToServer()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold bg-white border border-indigo-300 hover:bg-indigo-100 text-indigo-700 cursor-pointer disabled:opacity-50"
                    >
                      <UploadCloud className="w-3.5 h-3.5" />
                      <span>{remotePushBusy ? '저장 중...' : '이 서버에 저장'}</span>
                    </button>
                  </div>
                  {remotePushMsg && (
                    <p className={`text-[11px] font-medium ${remotePushMsg.ok ? 'text-emerald-700' : 'text-rose-600'}`}>
                      {remotePushMsg.text}
                    </p>
                  )}
                </div>
              )}

              {/* Pre-Sync Check & Pull / Push Selection */}
              <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <h3 className="text-xs font-bold text-slate-800">변경 사항 점검 및 선택 동기화</h3>
                  <button
                    type="button"
                    onClick={handleCheckGitHub}
                    disabled={isSyncingExternal || !ghRepo.trim()}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold bg-indigo-600 hover:bg-indigo-700 text-white shadow-xs disabled:opacity-50"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${isSyncingExternal ? 'animate-spin' : ''}`} />
                    <span>{isSyncingExternal ? '확인 중...' : '변경 사항 확인'}</span>
                  </button>
                </div>

                {githubPreviewResult && (
                  <div className="pt-3 border-t border-slate-200 space-y-3">
                    <div className="flex items-center justify-between text-[11px] font-bold">
                      <div className="flex items-center gap-1.5">
                        <span className="px-2 py-0.5 rounded-md bg-indigo-100 text-indigo-700">
                          가져오기 {githubPreviewResult.summary.pullCount}
                        </span>
                        <span className="px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-700">
                          올리기 {githubPreviewResult.summary.pushCount}
                        </span>
                        {githubPreviewResult.summary.conflictCount > 0 && (
                          <span className="px-2 py-0.5 rounded-md bg-amber-100 text-amber-700">
                            충돌 {githubPreviewResult.summary.conflictCount}
                          </span>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={clearGitHubPreview}
                        className="px-2 py-1 rounded-lg text-slate-500 hover:bg-slate-200"
                      >
                        닫기
                      </button>
                    </div>

                    {githubPreviewResult.pullItems.length === 0 && githubPreviewResult.pushItems.length === 0 ? (
                      <p className="text-xs text-slate-500 py-2">변경된 항목이 없습니다.</p>
                    ) : (
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        {/* Pull Column */}
                        <div className="p-3 rounded-xl bg-white border border-slate-200 space-y-2">
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-bold text-slate-800 inline-flex items-center gap-1">
                              <DownloadCloud className="w-3.5 h-3.5 text-indigo-600" />
                              가져오기 ({githubPreviewResult.pullItems.length})
                            </span>
                            <button
                              type="button"
                              onClick={handleApplyGitHubPull}
                              disabled={selectedGhPullIds.length === 0 || isSyncingExternal}
                              className="px-2.5 py-1 rounded-lg text-[11px] font-bold bg-indigo-600 hover:bg-indigo-700 text-white disabled:opacity-40"
                            >
                              적용 ({selectedGhPullIds.length})
                            </button>
                          </div>
                          <div className="max-h-44 overflow-y-auto space-y-1.5">
                            {githubPreviewResult.pullItems.length === 0 ? (
                              <p className="text-[11px] text-slate-400">가져올 변경 없음</p>
                            ) : (
                              githubPreviewResult.pullItems.map(item => (
                                <label key={`pull-${item.id}`} className="flex items-start gap-2 text-xs p-1.5 rounded-lg hover:bg-slate-50 cursor-pointer">
                                  <input
                                    type="checkbox"
                                    checked={selectedGhPullIds.includes(item.id)}
                                    onChange={() => toggleId(selectedGhPullIds, setSelectedGhPullIds, item.id)}
                                    className="mt-0.5 rounded border-slate-300 text-indigo-600"
                                  />
                                  <div className="min-w-0">
                                    <p className="font-semibold text-slate-800 truncate">{item.title}</p>
                                    <p className="text-[10px] text-slate-500">
                                      [{item.id}] {item.action} · {item.changedFields.join(', ')}
                                    </p>
                                  </div>
                                </label>
                              ))
                            )}
                          </div>
                        </div>

                        {/* Push Column */}
                        <div className="p-3 rounded-xl bg-white border border-slate-200 space-y-2">
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-bold text-slate-800 inline-flex items-center gap-1">
                              <UploadCloud className="w-3.5 h-3.5 text-emerald-600" />
                              올리기 ({githubPreviewResult.pushItems.length})
                            </span>
                            <button
                              type="button"
                              onClick={handleApplyGitHubPush}
                              disabled={selectedGhPushIds.length === 0 || isSyncingExternal}
                              className="px-2.5 py-1 rounded-lg text-[11px] font-bold bg-slate-900 hover:bg-black text-white disabled:opacity-40"
                            >
                              적용 ({selectedGhPushIds.length})
                            </button>
                          </div>
                          <div className="max-h-44 overflow-y-auto space-y-1.5">
                            {githubPreviewResult.pushItems.length === 0 ? (
                              <p className="text-[11px] text-slate-400">올릴 변경 없음</p>
                            ) : (
                              githubPreviewResult.pushItems.map(item => (
                                <label key={`push-${item.id}`} className="flex items-start gap-2 text-xs p-1.5 rounded-lg hover:bg-slate-50 cursor-pointer">
                                  <input
                                    type="checkbox"
                                    checked={selectedGhPushIds.includes(item.id)}
                                    onChange={() => toggleId(selectedGhPushIds, setSelectedGhPushIds, item.id)}
                                    className="mt-0.5 rounded border-slate-300 text-emerald-600"
                                  />
                                  <div className="min-w-0">
                                    <p className="font-semibold text-slate-800 truncate">{item.title}</p>
                                    <p className="text-[10px] text-slate-500">
                                      [{item.id}] {item.issueNumber ? `#${item.issueNumber}` : '신규'} · {item.changedFields.join(', ')}
                                    </p>
                                  </div>
                                </label>
                              ))
                            )}
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}

          {activeTab === 'notion' && (
            <div className="space-y-4">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <label className="font-bold text-slate-700">통합 토큰 (API Key)</label>
                  <button
                    type="button"
                    onClick={() => openExternalUrl('https://www.notion.so/my-integrations')}
                    className="text-indigo-600 hover:text-indigo-700 inline-flex items-center gap-1 font-semibold text-[11px]"
                  >
                    <span>토큰 발급</span>
                    <ExternalLink className="w-3 h-3" />
                  </button>
                </div>
                <div className="relative">
                  <input
                    type={showNotionToken ? 'text' : 'password'}
                    placeholder="secret_... 또는 ntn_..."
                    value={notionToken}
                    onChange={(e) => setNotionToken(e.target.value)}
                    className="w-full pl-3.5 pr-10 py-2.5 rounded-xl border border-slate-300 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 font-mono"
                  />
                  <button
                    type="button"
                    onClick={() => setShowNotionToken(!showNotionToken)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                  >
                    {showNotionToken ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-bold text-slate-700">데이터베이스 ID / URL</label>
                <input
                  type="text"
                  placeholder="https://notion.so/... 또는 32자리 ID"
                  value={notionDbId}
                  onChange={(e) => setNotionDbId(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 font-mono"
                />
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleTestNotion}
                  disabled={notionTesting}
                  className="px-3.5 py-2 rounded-xl text-xs font-bold bg-slate-100 hover:bg-slate-200 text-slate-700 disabled:opacity-50"
                >
                  {notionTesting ? '확인 중...' : '연결 테스트'}
                </button>
                {(integrationSettings.notion.enabled || notionToken.trim() || notionDbId.trim()) && (
                  <button
                    type="button"
                    onClick={handleDisconnectNotion}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200"
                  >
                    <Unlink className="w-3.5 h-3.5" />
                    <span>연동 해제</span>
                  </button>
                )}
                {notionTestResult && (
                  <span
                    className={`inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-xl border ${
                      notionTestResult.success
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                        : 'bg-rose-50 text-rose-700 border-rose-200'
                    }`}
                  >
                    {notionTestResult.success ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                    ) : (
                      <AlertCircle className="w-4 h-4 text-rose-600" />
                    )}
                    <span>{notionTestResult.message}</span>
                  </span>
                )}
              </div>

              {isRemoteTeamServer && (
                <div className="p-3.5 rounded-2xl bg-indigo-50/70 border border-indigo-200/80 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-[11px] text-indigo-900 leading-relaxed">
                      팀 서버(<span className="font-semibold">{mcpServerLabel}</span>)의 MCP 동기화에서도 이 설정을 사용하려면 서버에 저장하세요.
                    </p>
                    <button
                      type="button"
                      disabled={remotePushBusy}
                      onClick={() => void handlePushIntegrationsToServer()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold bg-white border border-indigo-300 hover:bg-indigo-100 text-indigo-700 cursor-pointer disabled:opacity-50"
                    >
                      <UploadCloud className="w-3.5 h-3.5" />
                      <span>{remotePushBusy ? '저장 중...' : '이 서버에 저장'}</span>
                    </button>
                  </div>
                  {remotePushMsg && (
                    <p className={`text-[11px] font-medium ${remotePushMsg.ok ? 'text-emerald-700' : 'text-rose-600'}`}>
                      {remotePushMsg.text}
                    </p>
                  )}
                </div>
              )}

              {/* Pre-Sync Check & Pull / Push Selection */}
              <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-xs font-bold text-slate-800">변경 사항 점검 및 선택 동기화</h3>
                  <button
                    type="button"
                    onClick={handleCheckNotion}
                    disabled={isSyncingExternal || !notionDbId.trim()}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold bg-indigo-600 hover:bg-indigo-700 text-white shadow-xs disabled:opacity-50"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${isSyncingExternal ? 'animate-spin' : ''}`} />
                    <span>{isSyncingExternal ? '확인 중...' : '변경 사항 확인'}</span>
                  </button>
                </div>

                {notionPreviewResult && (
                  <div className="pt-3 border-t border-slate-200 space-y-3">
                    <div className="flex items-center justify-between text-[11px] font-bold">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="px-2 py-0.5 rounded-md bg-indigo-100 text-indigo-700">
                          가져오기 {notionPullChanges.length}
                        </span>
                        <span className="px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-700">
                          올리기 {notionPushChanges.length}
                        </span>
                        {notionPreviewResult.summary.errorCount > 0 && (
                          <span className="px-2 py-0.5 rounded-md bg-rose-100 text-rose-700">
                            오류 {notionPreviewResult.summary.errorCount}
                          </span>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={clearNotionPreview}
                        className="px-2 py-1 rounded-lg text-slate-500 hover:bg-slate-200"
                      >
                        닫기
                      </button>
                    </div>

                    {notionPullChanges.length === 0 && notionPushChanges.length === 0 ? (
                      <p className="text-xs text-slate-500 py-2">변경된 항목이 없습니다.</p>
                    ) : (
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        {/* Notion Pull */}
                        <div className="p-3 rounded-xl bg-white border border-slate-200 space-y-2">
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-bold text-slate-800 inline-flex items-center gap-1">
                              <DownloadCloud className="w-3.5 h-3.5 text-indigo-600" />
                              가져오기 ({notionPullChanges.length})
                            </span>
                            <button
                              type="button"
                              onClick={handleApplyNotionPull}
                              disabled={selectedNotionPullIds.length === 0 || isSyncingExternal}
                              className="px-2.5 py-1 rounded-lg text-[11px] font-bold bg-indigo-600 hover:bg-indigo-700 text-white disabled:opacity-40"
                            >
                              적용 ({selectedNotionPullIds.length})
                            </button>
                          </div>
                          <div className="max-h-48 overflow-y-auto space-y-1.5">
                            {notionPullChanges.length === 0 ? (
                              <p className="text-[11px] text-slate-400">가져올 변경 없음</p>
                            ) : (
                              notionPullChanges.map(item => {
                                const hasErrors = item.validationErrors.length > 0;
                                return (
                                  <label key={item.notionPageId} className="flex items-start gap-2 text-xs p-1.5 rounded-lg hover:bg-slate-50 cursor-pointer">
                                    <input
                                      type="checkbox"
                                      disabled={hasErrors}
                                      checked={selectedNotionPullIds.includes(item.id)}
                                      onChange={() => toggleId(selectedNotionPullIds, setSelectedNotionPullIds, item.id)}
                                      className="mt-0.5 rounded border-slate-300 text-indigo-600 disabled:opacity-40"
                                    />
                                    <div className="min-w-0">
                                      <p className="font-semibold text-slate-800 truncate">{item.proposedMilestone.title}</p>
                                      <p className="text-[10px] text-slate-500">
                                        [{item.id}] {item.action} · {item.changedFields.join(', ')}
                                      </p>
                                      {item.validationErrors.map((err, i) => (
                                        <p key={i} className="text-[10px] text-rose-600 flex items-center gap-1">
                                          <AlertCircle className="w-3 h-3 shrink-0" />
                                          {err}
                                        </p>
                                      ))}
                                      {item.validationWarnings.map((warn, i) => (
                                        <p key={i} className="text-[10px] text-amber-700 flex items-center gap-1">
                                          <AlertTriangle className="w-3 h-3 shrink-0" />
                                          {warn}
                                        </p>
                                      ))}
                                    </div>
                                  </label>
                                );
                              })
                            )}
                          </div>
                        </div>

                        {/* Notion Push */}
                        <div className="p-3 rounded-xl bg-white border border-slate-200 space-y-2">
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-bold text-slate-800 inline-flex items-center gap-1">
                              <UploadCloud className="w-3.5 h-3.5 text-emerald-600" />
                              올리기 ({notionPushChanges.length})
                            </span>
                            <button
                              type="button"
                              onClick={handleApplyNotionPush}
                              disabled={selectedNotionPushIds.length === 0 || isSyncingExternal}
                              className="px-2.5 py-1 rounded-lg text-[11px] font-bold bg-slate-900 hover:bg-black text-white disabled:opacity-40"
                            >
                              적용 ({selectedNotionPushIds.length})
                            </button>
                          </div>
                          <div className="max-h-48 overflow-y-auto space-y-1.5">
                            {notionPushChanges.length === 0 ? (
                              <p className="text-[11px] text-slate-400">올릴 변경 없음</p>
                            ) : (
                              notionPushChanges.map(item => (
                                <label key={`n-push-${item.id}`} className="flex items-start gap-2 text-xs p-1.5 rounded-lg hover:bg-slate-50 cursor-pointer">
                                  <input
                                    type="checkbox"
                                    checked={selectedNotionPushIds.includes(item.id)}
                                    onChange={() => toggleId(selectedNotionPushIds, setSelectedNotionPushIds, item.id)}
                                    className="mt-0.5 rounded border-slate-300 text-emerald-600"
                                  />
                                  <div className="min-w-0">
                                    <p className="font-semibold text-slate-800 truncate">{item.title}</p>
                                    <p className="text-[10px] text-slate-500">
                                      [{item.id}] {item.action} · {item.changedFields.join(', ')}
                                    </p>
                                  </div>
                                </label>
                              ))
                            )}
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}

          {activeTab === 'discord' &&
            (currentProject ? (
              <DiscordSettingsSection />
            ) : (
              <p className="text-xs text-slate-500">디스코드 알림은 프로젝트를 연 상태에서 설정합니다.</p>
            ))}

          {activeTab === 'tailscale' && (
            <div className="space-y-4">
              {isTauri() && (
                <div className="p-4 rounded-2xl bg-indigo-50/70 border border-indigo-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                  <div>
                    <h3 className="text-xs font-bold text-indigo-950">내장 Sync & MCP 서버 (:38124)</h3>
                    <p className="text-[11px] text-indigo-800 mt-0.5">
                      {bundledSyncStatus?.running
                        ? bundledSyncStatus.managedByApp
                          ? `실행 중 (PID ${bundledSyncStatus.pid ?? '-'}) · %LOCALAPPDATA%\\Hotaru\\sync-data`
                          : '외부 Sync 서버(:38124)가 이미 실행 중입니다.'
                        : bundledSyncStatus?.bundledReady
                          ? '별도 Node.js 설치 없이 앱 내장 서버를 바로 실행할 수 있습니다.'
                          : '번들 서버 준비 상태를 확인 중입니다.'}
                    </p>
                    <label className="mt-2 flex items-center gap-2 text-[11px] text-indigo-900">
                      <input
                        type="checkbox"
                        checked={exposeToNetwork}
                        disabled={bundledSyncBusy || Boolean(bundledSyncStatus?.running && bundledSyncStatus?.managedByApp)}
                        onChange={(e) => setExposeToNetwork(e.target.checked)}
                      />
                      <span>
                        Tailscale/네트워크에 공개 (끄면 이 PC에서만 접근 가능 · 토큰 인증 항상 적용)
                      </span>
                    </label>
                  </div>
                  <button
                    type="button"
                    disabled={bundledSyncBusy || (!bundledSyncStatus?.bundledReady && !bundledSyncStatus?.running)}
                    onClick={handleToggleBundledSyncServer}
                    className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold text-white shadow-xs shrink-0 disabled:opacity-50 ${
                      bundledSyncStatus?.running && bundledSyncStatus?.managedByApp
                        ? 'bg-rose-600 hover:bg-rose-700'
                        : 'bg-indigo-600 hover:bg-indigo-700'
                    }`}
                  >
                    {bundledSyncStatus?.running && bundledSyncStatus?.managedByApp ? (
                      <>
                        <Square className="w-3.5 h-3.5" />
                        <span>내장 서버 중지</span>
                      </>
                    ) : (
                      <>
                        <Play className="w-3.5 h-3.5" />
                        <span>{bundledSyncBusy ? '처리 중...' : '내장 서버 시작'}</span>
                      </>
                    )}
                  </button>
                </div>
              )}

              <NetworkSharePanel
                port={localServerPort}
                publicUrl={publicUrl}
                onPublicUrlChange={setPublicUrl}
                copiedKey={copiedKey}
                onCopy={handleCopy}
              />

              <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-bold text-slate-800">Sync 서버 연결</h3>
                  <span
                    className={`inline-flex items-center gap-1.5 text-[11px] font-bold px-2.5 py-1 rounded-full border ${
                      isSyncConnected
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                        : 'bg-slate-100 text-slate-600 border-slate-200'
                    }`}
                  >
                    <span className={`w-2 h-2 rounded-full ${isSyncConnected ? 'bg-emerald-500 animate-pulse' : 'bg-slate-400'}`} />
                    {isSyncConnected ? '연결됨' : '미연결'}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="text-[11px] font-bold text-slate-700">WebSocket URL</label>
                    <input
                      type="text"
                      value={networkUrl}
                      onChange={(e) => setNetworkUrl(e.target.value)}
                      placeholder="ws://localhost:38124"
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-mono"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[11px] font-bold text-slate-700">API Token</label>
                    <div className="relative">
                      <input
                        type={showSyncToken ? 'text' : 'password'}
                        value={apiToken}
                        onChange={(e) => setApiToken(e.target.value)}
                        placeholder="내장 서버 시작 시 자동 생성"
                        className="w-full pl-3 pr-16 py-2 rounded-xl border border-slate-300 bg-white text-xs font-mono"
                      />
                      <div className="absolute right-3 top-1/2 -translate-y-1/2 flex items-center gap-2 text-slate-400">
                        <button
                          type="button"
                          onClick={() => setShowSyncToken(!showSyncToken)}
                          className="hover:text-slate-600"
                        >
                          {showSyncToken ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                        <button
                          type="button"
                          disabled={!apiToken.trim()}
                          onClick={() => handleCopy('syncToken', apiToken.trim())}
                          className="hover:text-slate-600 disabled:opacity-40"
                        >
                          {copiedKey === 'syncToken' ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
                        </button>
                      </div>
                    </div>
                  </div>
                </div>

                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={handleReconnectNetwork}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold bg-indigo-600 hover:bg-indigo-700 text-white shadow-xs"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>재연결</span>
                  </button>
                </div>
              </div>

              {/* MCP Config Snippet */}
              <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h3 className="text-xs font-bold text-slate-800">MCP 설정</h3>
                    {!isMcpLocalOnly && (
                      <p className="text-[11px] text-slate-500 mt-0.5">
                        대상 서버: <span className="font-semibold text-slate-700">{mcpServerLabel}</span>
                        {mcpRoom && (
                          <>
                            {' '}· 방: <span className="font-mono text-slate-700">{mcpRoom}</span>
                          </>
                        )}
                      </p>
                    )}
                  </div>
                  {!isMcpLocalOnly && (
                    <button
                      type="button"
                      onClick={() => handleCopy('mcp', mcpSnippet)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-[11px] font-bold bg-white border border-slate-200 hover:bg-slate-100 text-slate-700 shrink-0"
                    >
                      {copiedKey === 'mcp' ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                      <span>{copiedKey === 'mcp' ? '복사됨' : '복사'}</span>
                    </button>
                  )}
                </div>
                {isMcpLocalOnly ? (
                  <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-xl p-3">
                    현재 프로젝트는 &quot;연결 안 함 (이 PC에서만)&quot; 상태라 MCP 서버와 동기화되지 않습니다. 프로젝트 설정 &gt; 서버 연결에서 내장 서버 또는 팀 서버를 선택하세요.
                  </p>
                ) : (
                  <pre className="p-3 rounded-xl bg-slate-900 text-slate-100 text-[11px] font-mono overflow-x-auto max-h-40">
                    {mcpSnippet}
                  </pre>
                )}
              </div>

              {/* AI Briefing Preview */}
              <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-2">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-bold text-slate-800">브리핑 미리보기</h3>
                  <button
                    type="button"
                    onClick={() => handleCopy('briefing', projectBriefing)}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-[11px] font-bold bg-white border border-slate-200 hover:bg-slate-100 text-slate-700"
                  >
                    {copiedKey === 'briefing' ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedKey === 'briefing' ? '복사됨' : '복사'}</span>
                  </button>
                </div>
                <pre className="p-3 rounded-xl bg-white border border-slate-200 text-slate-700 text-[11px] font-mono whitespace-pre-wrap max-h-40 overflow-y-auto">
                  {projectBriefing}
                </pre>
              </div>
            </div>
          )}

          {syncStatusMsg && (
            <div className="p-3 rounded-xl bg-indigo-50 border border-indigo-200 text-indigo-800 text-xs font-semibold flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-indigo-600 shrink-0" />
              <span>{syncStatusMsg}</span>
            </div>
          )}
        </div>

        {/* Modal Footer */}
        <div className="px-6 py-4 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2">
          <button
            onClick={closeIntegrationsModal}
            className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-200 transition-colors"
          >
            닫기
          </button>
          <button
            onClick={handleSave}
            className="px-5 py-2 rounded-xl text-xs font-bold bg-slate-900 hover:bg-black text-white shadow-xs transition-colors"
          >
            저장
          </button>
        </div>
      </div>
    </div>
  );
};
