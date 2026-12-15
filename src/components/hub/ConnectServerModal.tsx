import React, { useState } from 'react';
import { useMilestoneStore } from '../../store/useMilestoneStore';
import { probeSyncServer } from '../../services/syncProbe';
import { fetchServerProjects, ServerProjectSummary } from '../../services/serverProjects';
import { parseInviteLink } from '../../services/inviteLink';
import { X, Wifi, Eye, EyeOff, RefreshCw, AlertCircle, Trash2, FolderOpen } from 'lucide-react';

interface ConnectServerModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const ConnectServerModal: React.FC<ConnectServerModalProps> = ({ isOpen, onClose }) => {
  const { projects, serverBookmarks, addServerBookmark, removeServerBookmark, joinServerProject } = useMilestoneStore();
  const [confirmRemoveId, setConfirmRemoveId] = useState<string | null>(null);

  const [invite, setInvite] = useState('');
  const [name, setName] = useState('');
  const [url, setUrl] = useState('');
  const [token, setToken] = useState('');
  const [showToken, setShowToken] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [choices, setChoices] = useState<{ serverId: string; projects: ServerProjectSummary[] } | null>(null);

  if (!isOpen) return null;

  const open = (serverId: string, project: ServerProjectSummary) => {
    joinServerProject(serverId, project);
    onClose();
  };

  /** Connects, remembers the server, and opens the right project without asking when it is obvious. */
  const connect = async (serverName: string, serverUrl: string, serverToken: string, preferredRoom?: string) => {
    setBusy(true);
    setError(null);
    setChoices(null);
    try {
      const probe = await probeSyncServer(serverUrl, serverToken);
      if (!probe.ok) {
        setError(probe.message);
        return;
      }
      const bookmark = addServerBookmark(serverName, serverUrl, serverToken);
      const list = await fetchServerProjects(serverUrl, serverToken);
      if (list.projects.length === 0) {
        setError('이 서버에는 아직 열 수 있는 프로젝트가 없습니다. 호스트가 프로젝트를 열고 한 번 접속해야 목록에 나타납니다.');
        return;
      }
      const preferred =
        list.projects.find(p => p.room === preferredRoom) ||
        (list.projects.length === 1 ? list.projects[0] : undefined) ||
        list.projects.find(p => p.room === bookmark.lastRoom);
      if (preferred) {
        open(bookmark.id, preferred);
        return;
      }
      if (preferredRoom) {
        open(bookmark.id, {
          room: preferredRoom,
          name: preferredRoom,
          description: '',
          targetLaunchDate: '',
          memberCount: 0,
          milestoneCount: 0,
          updatedAt: ''
        });
        return;
      }
      setChoices({ serverId: bookmark.id, projects: list.projects });
    } catch (err: any) {
      setError(err?.message || '서버에 접속하지 못했습니다.');
    } finally {
      setBusy(false);
    }
  };

  const handleConnect = (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = parseInviteLink(invite);
    if (invite.trim() && !parsed) {
      setError('초대 링크 형식이 올바르지 않습니다. hotaru://join?... 으로 시작하는 링크를 붙여넣으세요.');
      return;
    }
    if (parsed) {
      void connect(name, parsed.server, parsed.token ?? token, parsed.room);
      return;
    }
    void connect(name, url, token);
  };

  const useBookmark = (id: string) => {
    const b = serverBookmarks.find(x => x.id === id);
    if (!b) return;
    setInvite('');
    setName(b.name);
    setUrl(b.url);
    setToken(b.token);
    void connect(b.name, b.url, b.token);
  };

  const canSubmit = Boolean(invite.trim() || url.trim());

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-xs select-none">
      <form
        onSubmit={handleConnect}
        className="bg-white rounded-3xl border border-slate-200 shadow-2xl w-full max-w-md overflow-hidden"
      >
        <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between bg-slate-50/70">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center">
              <Wifi className="w-4 h-4" />
            </div>
            <h3 className="text-sm font-bold text-slate-900">서버 접속</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-200/50"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-4 max-h-[70vh] overflow-y-auto">
          {choices ? (
            <div className="space-y-2">
              <p className="text-xs font-bold text-slate-700">열 프로젝트를 선택하세요</p>
              {choices.projects.map(p => (
                <button
                  key={p.room}
                  type="button"
                  onClick={() => open(choices.serverId, p)}
                  className="w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl border border-slate-200 hover:border-indigo-300 hover:bg-indigo-50/40 text-left transition-colors cursor-pointer"
                >
                  <FolderOpen className="w-4 h-4 text-indigo-500 shrink-0" />
                  <span className="min-w-0 flex-1">
                    <span className="block text-xs font-bold text-slate-800 truncate">{p.name}</span>
                    <span className="block text-[11px] text-slate-500">
                      마일스톤 {p.milestoneCount}개 · 멤버 {p.memberCount}명
                    </span>
                  </span>
                </button>
              ))}
            </div>
          ) : (
            <>
              {serverBookmarks.length > 0 && (
                <div className="space-y-1.5">
                  <label className="text-[11px] font-bold text-slate-700">저장된 서버</label>
                  <div className="space-y-1">
                    {serverBookmarks.map(b => {
                      const linkedCount = projects.filter(p => p.sync?.serverId === b.id).length;
                      const confirming = confirmRemoveId === b.id;
                      return (
                        <div
                          key={b.id}
                          className="rounded-xl border border-slate-200 hover:border-indigo-300 transition-colors overflow-hidden"
                        >
                          <div className="flex items-center gap-2 px-3 py-2">
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => useBookmark(b.id)}
                              className="min-w-0 flex-1 text-left cursor-pointer"
                            >
                              <span className="block text-xs font-bold text-slate-800 truncate">{b.name}</span>
                              <span className="block text-[11px] font-mono text-slate-500 truncate">{b.url}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                if (linkedCount > 0) setConfirmRemoveId(confirming ? null : b.id);
                                else removeServerBookmark(b.id);
                              }}
                              className="p-1 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                              aria-label="서버 삭제"
                              title="저장된 서버 목록에서 삭제"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                          {confirming && (
                            <div className="px-3 py-2 bg-rose-50 border-t border-rose-100 flex items-center justify-between gap-2 text-[11px] text-rose-700">
                              <span>연결된 프로젝트 {linkedCount}개가 로컬 전용으로 전환됩니다.</span>
                              <div className="flex gap-1.5 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => setConfirmRemoveId(null)}
                                  className="px-2 py-1 rounded-lg bg-white border border-slate-200 text-slate-600 font-semibold cursor-pointer"
                                >
                                  취소
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    removeServerBookmark(b.id);
                                    setConfirmRemoveId(null);
                                  }}
                                  className="px-2 py-1 rounded-lg bg-rose-600 text-white font-semibold cursor-pointer"
                                >
                                  삭제
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="space-y-1">
                <label className="text-[11px] font-bold text-slate-700">초대 링크</label>
                <input
                  type="text"
                  value={invite}
                  onChange={(e) => setInvite(e.target.value)}
                  placeholder="hotaru://join?server=..."
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-mono focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                />
              </div>

              {!invite.trim() && (
                <>
                  <div className="space-y-1">
                    <label className="text-[11px] font-bold text-slate-700">서버 주소</label>
                    <input
                      type="text"
                      value={url}
                      onChange={(e) => setUrl(e.target.value)}
                      placeholder="https://xxxx.trycloudflare.com 또는 ws://100.x.y.z:38124"
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-mono focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[11px] font-bold text-slate-700">서버 이름</label>
                    <input
                      type="text"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="예: 우리 팀 서버"
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                    />
                  </div>
                </>
              )}

              <div className="space-y-1">
                <label className="text-[11px] font-bold text-slate-700">API Token</label>
                <div className="relative">
                  <input
                    type={showToken ? 'text' : 'password'}
                    value={token}
                    onChange={(e) => setToken(e.target.value)}
                    className="w-full pl-3 pr-10 py-2 rounded-xl border border-slate-300 text-xs font-mono focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                  />
                  <button
                    type="button"
                    onClick={() => setShowToken(!showToken)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                  >
                    {showToken ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>
            </>
          )}

          {error && (
            <div className="flex items-start gap-2 p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700">
              <AlertCircle className="w-4 h-4 shrink-0 mt-px" />
              <span>{error}</span>
            </div>
          )}
        </div>

        <div className="px-6 py-4 border-t border-slate-100 flex justify-end gap-2 bg-slate-50/70">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-200/60"
          >
            취소
          </button>
          {!choices && (
            <button
              type="submit"
              disabled={busy || !canSubmit}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white shadow-xs"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${busy ? 'animate-spin' : ''}`} />
              접속
            </button>
          )}
        </div>
      </form>
    </div>
  );
};
