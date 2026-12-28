import React, { useEffect, useState } from 'react';
import { Copy, Check, Server, UserRound, Trash2, CloudUpload, ExternalLink, RefreshCw } from 'lucide-react';
import { useMilestoneStore } from '../../store/useMilestoneStore';
import { ColorPicker } from '../common/ColorPicker';
import { buildInviteLink } from '../../services/inviteLink';
import { deleteServerProject } from '../../services/serverProjects';
import {
  LOCAL_SERVER_ID,
  LOCAL_SERVER_NAME,
  NONE_SERVER_ID,
  NONE_SERVER_NAME,
  resolveServer
} from '../../services/serverBookmarks';
import { getStoredSyncToken, getSyncHttpBaseUrl } from '../../crdt/provider';
import { getEffectiveProfile } from '../../utils/projectProfile';
import { Avatar } from '../common/Avatar';
import { AvatarUploadButton } from '../common/AvatarUploadButton';

/** Server/room of the open project, invite links, and the user's name/role/color in this project. */
export const ProjectConnectionSection: React.FC = () => {
  const {
    currentProject,
    userProfile,
    serverBookmarks,
    integrationSettings,
    ganttFilePaths,
    setProjectServer,
    reseedServerFromGantt,
    pushIntegrationsToRemoteServer,
    updateProfile,
    updateProjectProfile
  } = useMilestoneStore();

  const [copied, setCopied] = useState<'with' | 'without' | null>(null);
  const [inviteError, setInviteError] = useState<string | null>(null);
  const [nickname, setNickname] = useState('');
  const [role, setRole] = useState('');
  const [color, setColor] = useState('#4f46e5');
  const [profileSaved, setProfileSaved] = useState(false);
  const [deleteConfirm, setDeleteConfirm] = useState('');
  const [deleteMessage, setDeleteMessage] = useState<string | null>(null);
  const [pendingMoveServerId, setPendingMoveServerId] = useState<string | null>(null);
  const [movingBusy, setMovingBusy] = useState(false);
  const [moveError, setMoveError] = useState<string | null>(null);
  const [remoteSyncBusy, setRemoteSyncBusy] = useState(false);
  const [remoteSyncMsg, setRemoteSyncMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [reseedBusy, setReseedBusy] = useState(false);
  const [reseedMsg, setReseedMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const projectId = currentProject?.id;
  useEffect(() => {
    if (!userProfile || !projectId) return;
    const effective = getEffectiveProfile(userProfile, projectId);
    setNickname(effective.nickname);
    setRole(effective.role);
    setColor(effective.color);
    setPendingMoveServerId(null);
    setMoveError(null);
    setRemoteSyncMsg(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId]);

  if (!currentProject || !userProfile) return null;
  const link = currentProject.sync;
  const localToken = integrationSettings.syncNetwork?.apiToken || getStoredSyncToken();
  const server = link ? resolveServer(link.serverId, serverBookmarks, localToken) : null;
  const isRemoteServer = Boolean(link && link.serverId !== LOCAL_SERVER_ID && link.serverId !== NONE_SERVER_ID);
  const isLocalServer = link?.serverId === LOCAL_SERVER_ID;
  const isDisconnected = link?.serverId === NONE_SERVER_ID;
  const hasLinkedGantt = Boolean(ganttFilePaths[currentProject.id]);

  const handleServerSelectChange = (nextServerId: string) => {
    if (!link || nextServerId === link.serverId) return;
    setMoveError(null);
    // Moving away from any active server (remote or local) asks whether to also delete the old copy on that server.
    if ((isRemoteServer || isLocalServer) && server) {
      setPendingMoveServerId(nextServerId);
      return;
    }
    setProjectServer(nextServerId);
  };

  const confirmServerMove = async (deletePrevious: boolean) => {
    if (!pendingMoveServerId || !link) return;
    setMovingBusy(true);
    setMoveError(null);
    try {
      if (deletePrevious && server && isRemoteServer) {
        await deleteServerProject(server.url, server.token, link.room);
      }
      setProjectServer(pendingMoveServerId, { deletePreviousLocalRoom: Boolean(deletePrevious && isLocalServer) });
      setPendingMoveServerId(null);
    } catch (err) {
      setMoveError(err instanceof Error ? err.message : '이전 서버 데이터 삭제에 실패했습니다.');
    } finally {
      setMovingBusy(false);
    }
  };

  const handleReseedServerFromGantt = async () => {
    setReseedBusy(true);
    setReseedMsg(null);
    try {
      const res = await reseedServerFromGantt();
      setReseedMsg({ ok: res.ok, text: res.message });
    } finally {
      setReseedBusy(false);
    }
  };

  const copyInvite = async (includeToken: boolean) => {
    if (!link || !server) return;
    const publicUrl =
      link.serverId === LOCAL_SERVER_ID ? integrationSettings.syncNetwork?.publicUrl?.trim() || '' : server.url;
    if (!publicUrl) {
      setInviteError('이 PC의 공유 주소가 없습니다. 연동 > 네트워크 공유에서 공유 주소를 먼저 설정하세요.');
      return;
    }
    setInviteError(null);
    const text = buildInviteLink({ server: publicUrl, room: link.room, token: includeToken ? server.token : undefined });
    try {
      await navigator.clipboard.writeText(text);
      setCopied(includeToken ? 'with' : 'without');
      setTimeout(() => setCopied(null), 1800);
    } catch {
      setInviteError('클립보드에 복사하지 못했습니다.');
    }
  };

  const deleteOnServer = async () => {
    if (!link || !server) return;
    try {
      await deleteServerProject(server.url, server.token, link.room);
      setDeleteMessage('서버에서 삭제했습니다. 이 PC의 사본은 그대로 남아 있습니다.');
      setDeleteConfirm('');
    } catch (err) {
      setDeleteMessage(err instanceof Error ? err.message : '삭제하지 못했습니다.');
    }
  };

  const handlePushIntegrations = async () => {
    setRemoteSyncBusy(true);
    setRemoteSyncMsg(null);
    try {
      const res = await pushIntegrationsToRemoteServer();
      setRemoteSyncMsg({ ok: res.ok, text: res.message });
    } finally {
      setRemoteSyncBusy(false);
    }
  };

  const saveProfile = () => {
    updateProjectProfile(currentProject.id, { nickname, role, color });
    setProfileSaved(true);
    setTimeout(() => setProfileSaved(false), 1800);
  };

  const adminUrl = isRemoteServer && server ? `${getSyncHttpBaseUrl(server.url)}/admin` : null;

  return (
    <div className="space-y-4">
      {link && (
        <div className="p-4 bg-slate-50 border border-slate-200 rounded-2xl space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs font-bold text-slate-800">
              <Server className="w-3.5 h-3.5 text-indigo-600" />
              서버 연결
            </div>
            {adminUrl && (
              <a
                href={adminUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-indigo-600 hover:underline"
              >
                웹 관리 화면 (/admin)
                <ExternalLink className="w-3 h-3" />
              </a>
            )}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="min-w-0">
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">서버</label>
              <select
                value={pendingMoveServerId ?? link.serverId}
                onChange={(e) => handleServerSelectChange(e.target.value)}
                disabled={movingBusy}
                className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-xl"
              >
                <option value={NONE_SERVER_ID}>{NONE_SERVER_NAME}</option>
                <option value={LOCAL_SERVER_ID}>{LOCAL_SERVER_NAME}</option>
                {serverBookmarks.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="min-w-0">
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">프로젝트 방 (MCP의 HOTARU_ROOM)</label>
              <input
                readOnly
                value={link.room}
                className="w-full px-3 py-2 text-xs font-mono bg-white border border-slate-200 rounded-xl text-slate-600"
              />
            </div>
          </div>

          {pendingMoveServerId && server && (
            <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 space-y-2 text-[11px] text-amber-900">
              <p className="font-semibold">
                이전 서버(&apos;{server.name}&apos;)에 남아 있는 프로젝트 데이터도 함께 삭제할까요?
              </p>
              <p className="text-amber-800">
                삭제하지 않고 이동하면 이전 서버에 기존 데이터가 그대로 남습니다.
              </p>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={movingBusy}
                  onClick={() => void confirmServerMove(false)}
                  className="px-3 py-1.5 rounded-lg bg-white border border-amber-300 text-amber-900 font-semibold hover:bg-amber-100 cursor-pointer disabled:opacity-50"
                >
                  이전 서버에 두고 이동
                </button>
                <button
                  type="button"
                  disabled={movingBusy}
                  onClick={() => void confirmServerMove(true)}
                  className="px-3 py-1.5 rounded-lg bg-rose-600 text-white font-semibold hover:bg-rose-700 cursor-pointer disabled:opacity-50"
                >
                  {movingBusy ? '삭제 후 이동 중...' : '이전 서버에서 삭제하고 이동'}
                </button>
                <button
                  type="button"
                  disabled={movingBusy}
                  onClick={() => {
                    setPendingMoveServerId(null);
                    setMoveError(null);
                  }}
                  className="px-3 py-1.5 rounded-lg text-slate-600 hover:bg-amber-100/70 font-semibold cursor-pointer"
                >
                  취소
                </button>
              </div>
              {moveError && <p className="text-rose-700 font-medium">{moveError}</p>}
            </div>
          )}

          {isDisconnected ? (
            <p className="text-[11px] text-slate-500">
              현재 이 프로젝트는 외부 서버와 동기화하지 않고 이 PC(로컬)에만 저장됩니다.
            </p>
          ) : (
            <>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => void copyInvite(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-white border border-slate-300 hover:bg-slate-100 text-slate-700 cursor-pointer"
                >
                  {copied === 'with' ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                  초대 링크 복사 (토큰 포함)
                </button>
                <button
                  type="button"
                  onClick={() => void copyInvite(false)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-white border border-slate-300 hover:bg-slate-100 text-slate-700 cursor-pointer"
                >
                  {copied === 'without' ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                  토큰 제외
                </button>
                {hasLinkedGantt && (
                  <button
                    type="button"
                    disabled={reseedBusy}
                    onClick={() => void handleReseedServerFromGantt()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-white border border-emerald-300 hover:bg-emerald-50 text-emerald-800 cursor-pointer disabled:opacity-50"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${reseedBusy ? 'animate-spin' : ''}`} />
                    {reseedBusy ? '교체 중...' : '.gantt 파일로 서버 방 다시 채우기'}
                  </button>
                )}
                {isRemoteServer && (
                  <button
                    type="button"
                    disabled={remoteSyncBusy}
                    onClick={() => void handlePushIntegrations()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-white border border-indigo-200 hover:bg-indigo-50 text-indigo-700 cursor-pointer disabled:opacity-50"
                  >
                    <CloudUpload className="w-3.5 h-3.5" />
                    {remoteSyncBusy ? '저장 중...' : '이 서버에 GitHub/Notion 토큰 저장'}
                  </button>
                )}
              </div>
              {inviteError && <p className="text-[11px] text-rose-600">{inviteError}</p>}
              {reseedMsg && (
                <p className={`text-[11px] ${reseedMsg.ok ? 'text-emerald-700' : 'text-rose-600'}`}>{reseedMsg.text}</p>
              )}
              {remoteSyncMsg && (
                <p className={`text-[11px] ${remoteSyncMsg.ok ? 'text-emerald-700' : 'text-rose-600'}`}>{remoteSyncMsg.text}</p>
              )}
            </>
          )}

          {isRemoteServer && (
            <div className="pt-3 border-t border-slate-200 space-y-2">
              <p className="text-[11px] text-slate-600">
                서버에서 이 프로젝트를 삭제합니다. 모든 팀원의 서버 데이터가 지워지고 되돌릴 수 없습니다. 확인하려면 방 이름을 그대로 입력하세요.
              </p>
              <div className="flex gap-2">
                <input
                  value={deleteConfirm}
                  onChange={(e) => setDeleteConfirm(e.target.value)}
                  placeholder={link.room}
                  className="flex-1 min-w-0 px-3 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded-xl"
                />
                <button
                  type="button"
                  disabled={deleteConfirm !== link.room}
                  onClick={() => void deleteOnServer()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-rose-600 text-white disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  서버에서 삭제
                </button>
              </div>
              {deleteMessage && <p className="text-[11px] text-slate-600">{deleteMessage}</p>}
            </div>
          )}
        </div>
      )}

      <div className="p-4 bg-slate-50 border border-slate-200 rounded-2xl space-y-3">
        <div className="flex items-center gap-1.5 text-xs font-bold text-slate-800">
          <UserRound className="w-3.5 h-3.5 text-indigo-600" />
          이 프로젝트에서의 내 프로필
        </div>
        <div className="flex items-center gap-3">
          <Avatar name={nickname || userProfile.nickname} color={color} image={userProfile.avatar} className="w-12 h-12 rounded-2xl text-base" />
          <div className="space-y-0.5">
            <AvatarUploadButton avatar={userProfile.avatar} onChange={(avatar) => updateProfile({ avatar })} />
            <p className="text-[11px] text-slate-500">사진은 접속 중인 팀원에게만 보이고 서버에 저장되지 않습니다.</p>
          </div>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <input
            type="text"
            value={nickname}
            onChange={(e) => setNickname(e.target.value)}
            placeholder="이름"
            className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
          />
          <input
            type="text"
            value={role}
            onChange={(e) => setRole(e.target.value)}
            placeholder="역할"
            className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
          />
        </div>
        <ColorPicker value={color} onChange={setColor} />
        <div className="flex justify-end">
          <button
            type="button"
            onClick={saveProfile}
            className="px-4 py-1.5 rounded-xl text-xs font-bold bg-indigo-600 hover:bg-indigo-700 text-white cursor-pointer"
          >
            {profileSaved ? '저장됨' : '프로필 저장'}
          </button>
        </div>
      </div>
    </div>
  );
};
