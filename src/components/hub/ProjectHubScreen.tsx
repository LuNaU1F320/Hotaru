import React, { useState } from 'react';
import { isTauri } from '@tauri-apps/api/core';
import { useMilestoneStore } from '../../store/useMilestoneStore';
import { useUpdaterStore } from '../../store/useUpdaterStore';
import { CreateProjectModal } from './CreateProjectModal';
import { ConnectServerModal } from './ConnectServerModal';
import { Avatar } from '../common/Avatar';
import {
  FolderKanban,
  Plus,
  FolderOpen,
  Calendar,
  CheckCircle2,
  Trash2,
  ChevronRight,
  Layers,
  ArrowRight,
  TrendingUp,
  LogOut,
  Wifi,
  WifiOff,
  Download,
  FileCode2,
  Server
} from 'lucide-react';
import { diffDays, getTodayStr } from '../../engine/dateUtils';
import { getGanttFileDisplayName } from '../../services/ganttFile';
import { LOCAL_SERVER_ID, LOCAL_SERVER_NAME, NONE_SERVER_ID, resolveServer } from '../../services/serverBookmarks';

export const ProjectHubScreen: React.FC = () => {
  const {
    userProfile,
    projects,
    ganttFilePaths,
    selectProject,
    deleteProject,
    createProject,
    importProjectFile,
    openGanttFileFromPath,
    logout,
    isSyncConnected,
    serverBookmarks
  } = useMilestoneStore();
  const { currentVersion, updateInfo, openModal: openUpdateModal } = useUpdaterStore();

  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [isConnectOpen, setIsConnectOpen] = useState(false);
  const [fileInputKey, setFileInputKey] = useState(0);

  const today = getTodayStr();

  const handleNativeOpenFile = async () => {
    try {
      const { open } = await import('@tauri-apps/plugin-dialog');
      const selected = await open({
        multiple: false,
        filters: [{ name: 'Hotaru Gantt Project', extensions: ['gantt', 'json'] }]
      });
      if (typeof selected === 'string' && selected) {
        const res = await openGanttFileFromPath(selected);
        if (!res.success) {
          alert(res.message);
        }
      }
    } catch (err) {
      console.error('Tauri native file open failed:', err);
    }
  };

  const handleOpenFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (event) => {
      const text = event.target?.result as string;
      if (text) {
        const success = importProjectFile(text);
        if (!success) {
          alert('올바른 .gantt 또는 .json 프로젝트 파일이 아닙니다.');
        }
      }
    };
    reader.readAsText(file);
    setFileInputKey(prev => prev + 1);
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col select-none">
      {/* Top Header */}
      <header className="bg-white border-b border-slate-200 sticky top-0 z-30 shadow-2xs">
        <div className="max-w-[1500px] mx-auto px-4 sm:px-8 py-3.5 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-indigo-600 text-white flex items-center justify-center shadow-sm">
              <FolderKanban className="w-5 h-5 text-white" />
            </div>
            <div>
              <h1 className="text-base font-bold text-slate-900 flex items-center gap-1.5">
                Hotaru <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">워크스페이스 허브</span>
              </h1>
            </div>
          </div>

          {/* User Profile & Actions */}
          <div className="flex items-center gap-3">
            {/* Sync Status Badge */}
            <div
              className={`hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-2xl text-xs font-semibold border ${
                isSyncConnected
                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                  : 'bg-slate-100 text-slate-600 border-slate-200'
              }`}
              title={
                isSyncConnected
                  ? '온라인 실시간 동기화 활성화됨 (ws://localhost:38124 연결)'
                  : '로컬 단독 모드 (로컬 스토리지에 실시간 자동 저장됨, 동기화 서버 미실행)'
              }
            >
              <span className={`w-2 h-2 rounded-full ${isSyncConnected ? 'bg-emerald-500 animate-pulse' : 'bg-slate-400'}`} />
              <span>{isSyncConnected ? '실시간 동기화 ON' : '로컬 오프라인 모드'}</span>
            </div>

            {/* Profile Card */}
            <div className="flex items-center gap-2.5 bg-slate-50 border border-slate-200/90 px-3 py-1.5 rounded-2xl">
              <Avatar
                name={userProfile?.nickname || '나'}
                color={userProfile?.color}
                image={userProfile?.avatar}
                className="w-7 h-7 rounded-xl text-xs"
              />
              <div className="text-left">
                <p className="text-xs font-bold text-slate-800 leading-tight">
                  {userProfile?.nickname || '사용자'}
                </p>
                <p className="text-[10px] text-slate-500 leading-tight">
                  {userProfile?.role || '멤버'}
                </p>
              </div>
            </div>

            {/* App Version & Update Button */}
            <button
              type="button"
              onClick={openUpdateModal}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-2xl text-xs font-semibold border transition-colors shadow-2xs ${
                updateInfo?.available
                  ? 'bg-indigo-600 text-white border-indigo-600 hover:bg-indigo-700'
                  : 'bg-white hover:bg-slate-50 text-slate-600 border-slate-200'
              }`}
              title={updateInfo?.available ? `새 버전 v${updateInfo.version} 업데이트 가능` : '업데이트 확인'}
            >
              <Download className="w-3.5 h-3.5" />
              <span>v{currentVersion}</span>
              {updateInfo?.available && (
                <span className="w-1.5 h-1.5 rounded-full bg-amber-300 animate-pulse" />
              )}
            </button>

            {/* Logout Button */}
            <button
              onClick={logout}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-2xl text-xs font-semibold bg-white hover:bg-rose-50 text-slate-600 hover:text-rose-600 border border-slate-200 hover:border-rose-200 transition-colors shadow-2xs"
              title="로그아웃하고 프로필 설정 화면으로 돌아갑니다."
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>로그아웃</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Hub Body */}
      <main className="max-w-[1500px] w-full mx-auto px-4 sm:px-8 py-8 space-y-8 flex-1">
        {/* Welcome Banner & Actions */}
        <div className="bg-linear-to-r from-indigo-900 via-indigo-950 to-slate-900 rounded-3xl p-6 sm:p-8 text-white shadow-xl flex flex-col md:flex-row md:items-center md:justify-between gap-6">
          <h2 className="text-xl sm:text-2xl font-bold tracking-tight">
            {userProfile?.nickname}님의 워크스페이스
          </h2>

          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <button
              onClick={() => setIsCreateOpen(true)}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-xs font-bold bg-indigo-500 hover:bg-indigo-400 text-white shadow-md shadow-indigo-950 transition-all active:scale-[0.98]"
            >
              <Plus className="w-4 h-4" />
              새 프로젝트 생성
            </button>

            <button
              type="button"
              onClick={() => setIsConnectOpen(true)}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-semibold bg-white/10 hover:bg-white/20 text-white border border-white/15 transition-colors"
            >
              <Wifi className="w-4 h-4" />
              서버 접속
            </button>

            {isTauri() ? (
              <button
                type="button"
                onClick={handleNativeOpenFile}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-semibold bg-white/10 hover:bg-white/20 text-white border border-white/15 cursor-pointer transition-colors"
              >
                <FolderOpen className="w-4 h-4" />
                파일 열기 (.gantt)
              </button>
            ) : (
              <label className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-semibold bg-white/10 hover:bg-white/20 text-white border border-white/15 cursor-pointer transition-colors">
                <FolderOpen className="w-4 h-4" />
                파일 열기 (.gantt)
                <input
                  key={fileInputKey}
                  type="file"
                  accept=".gantt,.json"
                  onChange={handleOpenFile}
                  className="sr-only"
                />
              </label>
            )}
          </div>
        </div>

        {/* Quick Templates Row */}
        <section className="space-y-3">
          <h3 className="text-xs font-bold text-slate-500 uppercase tracking-wider flex items-center gap-2">
            <Layers className="w-3.5 h-3.5 text-indigo-600" />
            템플릿으로 시작
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
            <div
              onClick={() => createProject('소프트웨어 v1.0 개발 프로젝트', '', '', 'software')}
              className="p-4 rounded-2xl bg-white border border-slate-200/90 hover:border-indigo-300 hover:shadow-md cursor-pointer transition-all group flex items-center justify-between"
            >
              <h4 className="text-xs font-bold text-slate-800 group-hover:text-indigo-600 transition-colors">
                풀스택 서비스 출시
              </h4>
              <ArrowRight className="w-4 h-4 text-slate-400 group-hover:text-indigo-600 group-hover:translate-x-1 transition-all" />
            </div>

            <div
              onClick={() => createProject('2026 프로모션 & 마케팅 캠페인', '', '', 'marketing')}
              className="p-4 rounded-2xl bg-white border border-slate-200/90 hover:border-rose-300 hover:shadow-md cursor-pointer transition-all group flex items-center justify-between"
            >
              <h4 className="text-xs font-bold text-slate-800 group-hover:text-rose-600 transition-colors">
                신규 캠페인 런칭
              </h4>
              <ArrowRight className="w-4 h-4 text-slate-400 group-hover:text-rose-600 group-hover:translate-x-1 transition-all" />
            </div>

            <div
              onClick={() => createProject('새 프로젝트', '', '', 'blank')}
              className="p-4 rounded-2xl bg-white border border-dashed border-slate-300 hover:border-slate-400 hover:bg-slate-50 cursor-pointer transition-all group flex items-center justify-between"
            >
              <h4 className="text-xs font-bold text-slate-800">
                빈 프로젝트
              </h4>
              <Plus className="w-4 h-4 text-slate-400 group-hover:text-slate-700" />
            </div>
          </div>
        </section>

        {/* Projects List Grid */}
        <section className="space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <FolderKanban className="w-4 h-4 text-indigo-600" />
              내 프로젝트 목록 ({projects.length})
            </h3>
          </div>

          {projects.length === 0 ? (
            <div className="p-12 text-center bg-white rounded-3xl border border-dashed border-slate-200 space-y-3">
              <div className="w-12 h-12 rounded-2xl bg-slate-100 text-slate-400 mx-auto flex items-center justify-center">
                <FolderKanban className="w-6 h-6" />
              </div>
              <p className="text-sm font-bold text-slate-700">등록된 프로젝트가 없습니다.</p>
              <p className="text-xs text-slate-400">새 프로젝트를 생성하거나 템플릿을 선택하여 시작해보세요.</p>
              <button
                onClick={() => setIsCreateOpen(true)}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold bg-indigo-600 text-white shadow-sm"
              >
                <Plus className="w-4 h-4" />
                새 프로젝트 만들기
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {projects.map(proj => {
                let totalSub = 0;
                let doneSub = 0;
                proj.milestones.forEach(m => {
                  totalSub += m.subtasks.length;
                  doneSub += m.subtasks.filter(t => t.done).length;
                });
                const progressPct = totalSub > 0 ? Math.round((doneSub / totalSub) * 100) : 0;
                const dDay = proj.targetLaunchDate ? diffDays(today, proj.targetLaunchDate) : null;
                const serverId = proj.sync?.serverId ?? LOCAL_SERVER_ID;
                const resolvedServer = resolveServer(serverId, serverBookmarks);
                const isRemoteServer = serverId !== LOCAL_SERVER_ID && serverId !== NONE_SERVER_ID;
                const serverLabel =
                  serverId === NONE_SERVER_ID
                    ? '로컬 전용'
                    : serverId === LOCAL_SERVER_ID
                      ? LOCAL_SERVER_NAME
                      : resolvedServer?.name || '원격 서버';

                return (
                  <div
                    key={proj.id}
                    onClick={() => selectProject(proj.id)}
                    className="bg-white rounded-3xl border border-slate-200/90 hover:border-indigo-400/80 shadow-xs hover:shadow-lg p-5 flex flex-col justify-between cursor-pointer transition-all duration-200 group relative"
                  >
                    <div className="space-y-3">
                      <div className="flex items-start justify-between gap-2">
                        <div className="space-y-1 min-w-0">
                          <h4 className="text-sm font-bold text-slate-900 group-hover:text-indigo-600 transition-colors truncate">
                            {proj.name}
                          </h4>
                          {proj.description && (
                            <p className="text-xs text-slate-500 line-clamp-2">{proj.description}</p>
                          )}
                        </div>

                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            if (confirm(`'${proj.name}' 프로젝트를 삭제할까요?`)) {
                              deleteProject(proj.id);
                            }
                          }}
                          className="opacity-0 group-hover:opacity-100 p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-all"
                          title="프로젝트 삭제"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>

                      {/* Milestone Stats */}
                      <div className="flex items-center gap-3 text-xs text-slate-500">
                        <span className="inline-flex items-center gap-1 font-medium">
                          <Layers className="w-3.5 h-3.5 text-slate-400" />
                          마일스톤 {proj.milestones.length}개
                        </span>
                        {dDay !== null && (
                          <span className={`inline-flex items-center gap-1 font-semibold ${dDay < 0 ? 'text-rose-600' : 'text-slate-700'}`}>
                            <Calendar className="w-3.5 h-3.5 text-slate-400" />
                            {dDay === 0 ? 'D-Day' : dDay > 0 ? `D-${dDay}` : `+${Math.abs(dDay)}일 경과`}
                          </span>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        <div
                          className={`inline-flex items-center gap-1.5 max-w-full px-2.5 py-1 rounded-lg border text-[11px] font-semibold ${
                            isRemoteServer
                              ? 'bg-indigo-50 border-indigo-200 text-indigo-700'
                              : serverId === NONE_SERVER_ID
                                ? 'bg-slate-50 border-slate-200 text-slate-500'
                                : 'bg-emerald-50/70 border-emerald-200 text-emerald-700'
                          }`}
                          title={resolvedServer?.url || serverLabel}
                        >
                          <Server className="w-3 h-3 shrink-0" />
                          <span className="truncate">{serverLabel}</span>
                        </div>

                        {ganttFilePaths[proj.id] && (
                          <div
                            className="inline-flex items-center gap-1.5 max-w-full px-2.5 py-1 rounded-lg bg-slate-50 border border-slate-200 text-[11px] font-medium text-slate-600"
                            title={ganttFilePaths[proj.id]}
                          >
                            <FileCode2 className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
                            <span className="truncate">{getGanttFileDisplayName(ganttFilePaths[proj.id])}</span>
                          </div>
                        )}
                      </div>

                      {/* Progress Bar */}
                      <div className="space-y-1.5 pt-1">
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="text-slate-400 font-medium">진척률</span>
                          <span className="font-bold text-indigo-600">{progressPct}%</span>
                        </div>
                        <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
                          <div
                            className="h-full bg-indigo-600 rounded-full transition-all duration-300"
                            style={{ width: `${progressPct}%` }}
                          />
                        </div>
                      </div>
                    </div>

                    <div className="pt-4 mt-4 border-t border-slate-100 flex items-center justify-between text-xs font-semibold text-slate-400 group-hover:text-indigo-600">
                      <span>프로젝트 열기</span>
                      <ChevronRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </main>

      <ConnectServerModal isOpen={isConnectOpen} onClose={() => setIsConnectOpen(false)} />

      {/* Create Project Modal */}
      <CreateProjectModal
        isOpen={isCreateOpen}
        onClose={() => setIsCreateOpen(false)}
      />
    </div>
  );
};
