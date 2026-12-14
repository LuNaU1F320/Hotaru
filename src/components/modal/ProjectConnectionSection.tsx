import React, { useEffect, useState } from 'react';
import { Copy, Check, Server, UserRound, Trash2 } from 'lucide-react';
import { useMilestoneStore } from '../../store/useMilestoneStore';
import { ColorPicker } from '../common/ColorPicker';
import { buildInviteLink } from '../../services/inviteLink';
import { deleteServerProject } from '../../services/serverProjects';
import { LOCAL_SERVER_ID, LOCAL_SERVER_NAME, resolveServer } from '../../services/serverBookmarks';
import { getStoredSyncToken } from '../../crdt/provider';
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
    setProjectServer,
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

  const projectId = currentProject?.id;
  useEffect(() => {
    if (!userProfile || !projectId) return;
    const effective = getEffectiveProfile(userProfile, projectId);
    setNickname(effective.nickname);
    setRole(effective.role);
    setColor(effective.color);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId]);

  if (!currentProject || !userProfile) return null;
  const link = currentProject.sync;
  const localToken = integrationSettings.syncNetwork?.apiToken || getStoredSyncToken();
  const server = link ? resolveServer(link.serverId, serverBookmarks, localToken) : null;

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

  const saveProfile = () => {
    updateProjectProfile(currentProject.id, { nickname, role, color });
    setProfileSaved(true);
    setTimeout(() => setProfileSaved(false), 1800);
  };

  return (
    <div className="space-y-4">
      {link && (
        <div className="p-4 bg-slate-50 border border-slate-200 rounded-2xl space-y-3">
          <div className="flex items-center gap-1.5 text-xs font-bold text-slate-800">
            <Server className="w-3.5 h-3.5 text-indigo-600" />
            서버 연결
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="min-w-0">
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">서버</label>
              <select
                value={link.serverId}
                onChange={(e) => setProjectServer(e.target.value)}
                className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-xl"
              >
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
          </div>
          {inviteError && <p className="text-[11px] text-rose-600">{inviteError}</p>}
          {link.serverId !== LOCAL_SERVER_ID && (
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
