import React, { useState } from 'react';
import { useMilestoneStore } from '../../store/useMilestoneStore';
import { useUpdaterStore } from '../../store/useUpdaterStore';
import { getTodayStr, diffDays } from '../../engine/dateUtils';
import { NotificationCenter } from './NotificationCenter';
import { useUndoShortcuts } from './useUndoShortcuts';
import {
  ArrowLeft,
  Calendar,
  Plus,
  Layers,
  Download,
  RotateCcw,
  RotateCw,
  Edit2,
  Check,
  LogOut,
  GitBranch,
  Settings,
  ArrowUpCircle,
  FileCode2
} from 'lucide-react';
import { getGanttFileDisplayName } from '../../services/ganttFile';

interface TopNavBarProps {
  onOpenAddModal: () => void;
  onOpenProjectSettings: () => void;
}

export const TopNavBar: React.FC<TopNavBarProps> = ({ onOpenAddModal, onOpenProjectSettings }) => {
  const {
    currentProject,
    ganttFilePaths,
    ganttFileStatus,
    ganttFileError,
    userProfile,
    milestones,
    simulationMode,
    activeEditors,
    toggleSimulation,
    returnToHub,
    exportProjectFile,
    updateProjectMeta,
    undo,
    redo,
    undoStack,
    redoStack,
    logout,
    isSyncConnected,
    openIntegrationsModal,
    integrationSettings
  } = useMilestoneStore();
  const linkedGanttPath = currentProject ? ganttFilePaths[currentProject.id] : undefined;
  const { currentVersion, updateInfo, openModal: openUpdateModal } = useUpdaterStore();

  useUndoShortcuts();

  const [isEditingTitle, setIsEditingTitle] = useState(false);
  const [editedTitle, setEditedTitle] = useState(currentProject?.name || '');

  const today = getTodayStr();
  const targetLaunch = currentProject?.targetLaunchDate || today;

  const estLaunch = milestones.length > 0
    ? milestones.reduce((max, m) => (m.endDate > max ? m.endDate : max), milestones[0].endDate)
    : targetLaunch;

  const launchDelay = diffDays(targetLaunch, estLaunch);
  const dDay = diffDays(today, targetLaunch);

  const handleTitleSubmit = () => {
    if (editedTitle.trim()) {
      updateProjectMeta({ name: editedTitle.trim() });
    }
    setIsEditingTitle(false);
  };

  const onlineUsers = activeEditors.length > 0 ? activeEditors : [
    {
      clientId: 0,
      user: {
        name: userProfile?.nickname || '나',
        role: userProfile?.role || 'Lead',
        color: userProfile?.color || 'bg-indigo-600 text-white'
      },
      milestoneId: null
    }
  ];

  return (
    <header className="bg-white border-b border-slate-200 sticky top-0 z-30 shrink-0 shadow-2xs select-none">
      <div className="max-w-[1800px] mx-auto px-4 sm:px-6 py-2.5">
        <div className="flex flex-col xl:flex-row xl:items-center xl:justify-between gap-3">
          {/* Left: Back to Hub + Project Title & Dates */}
          <div className="flex flex-wrap items-center gap-3 xl:min-w-0">
            <button
              onClick={returnToHub}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-slate-100 hover:bg-slate-200 text-slate-700 transition-colors"
              title="프로젝트 목록 허브로 이동"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>허브</span>
            </button>

            <div className="h-6 w-px bg-slate-200" />

            <div>
              {/* Editable Title */}
              <div className="flex items-center gap-2">
                {isEditingTitle ? (
                  <div className="flex items-center gap-1">
                    <input
                      type="text"
                      autoFocus
                      value={editedTitle}
                      onChange={(e) => setEditedTitle(e.target.value)}
                      onKeyDown={(e) => e.key === 'Enter' && handleTitleSubmit()}
                      className="px-2 py-0.5 text-base font-bold text-slate-900 border border-indigo-400 rounded-lg focus:outline-none"
                    />
                    <button
                      onClick={handleTitleSubmit}
                      className="p-1 rounded bg-indigo-600 text-white hover:bg-indigo-700"
                    >
                      <Check className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ) : (
                  <div
                    onClick={() => {
                      setEditedTitle(currentProject?.name || '');
                      setIsEditingTitle(true);
                    }}
                    className="flex items-center gap-1.5 cursor-pointer group"
                    title="클릭하여 프로젝트 명칭 수정"
                  >
                    <h1 className="text-base sm:text-lg font-bold tracking-tight text-slate-900 group-hover:text-indigo-600 transition-colors">
                      {currentProject?.name || '내 프로젝트'}
                    </h1>
                    <Edit2 className="w-3.5 h-3.5 text-slate-400 group-hover:text-indigo-600 opacity-0 group-hover:opacity-100 transition-opacity" />
                  </div>
                )}
              </div>

              {/* Date Metadata */}
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 mt-0.5 text-xs text-slate-500">
                <button
                  type="button"
                  onClick={onOpenProjectSettings}
                  className="inline-flex items-center gap-1 hover:text-indigo-600 transition-colors cursor-pointer"
                  title="프로젝트 목표일 및 설정 수정"
                >
                  <Calendar className="w-3.5 h-3.5 text-slate-400" />
                  목표일: <strong className="text-slate-700 font-semibold">{targetLaunch}</strong>
                  {dDay !== null && (
                    <span className="text-[11px] font-bold text-slate-500">
                      ({dDay === 0 ? 'D-Day' : dDay > 0 ? `D-${dDay}` : `+${Math.abs(dDay)}일 지연`})
                    </span>
                  )}
                </button>
                <span className="inline-flex items-center gap-1.5">
                  <span className={`w-2 h-2 rounded-full ${launchDelay > 0 ? 'bg-rose-500 animate-pulse' : 'bg-emerald-500'}`} />
                  예상 완료: <strong className={`font-semibold ${launchDelay > 0 ? 'text-rose-600' : 'text-slate-900'}`}>{estLaunch}</strong>
                  {launchDelay > 0 && (
                    <span className="inline-flex items-center px-1.5 py-0.2 rounded text-[10px] font-bold bg-rose-100 text-rose-700 border border-rose-200">
                      +{launchDelay}일 지연
                    </span>
                  )}
                </span>
                {linkedGanttPath && (
                  <button
                    type="button"
                    onClick={onOpenProjectSettings}
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border text-[11px] font-semibold transition-colors cursor-pointer ${
                      ganttFileStatus === 'error'
                        ? 'bg-rose-50 text-rose-700 border-rose-200 hover:bg-rose-100'
                        : ganttFileStatus === 'saving'
                        ? 'bg-amber-50 text-amber-700 border-amber-200'
                        : 'bg-slate-100 text-slate-600 border-slate-200 hover:bg-slate-200/70'
                    }`}
                    title={
                      ganttFileError
                        ? `${linkedGanttPath}\n오류: ${ganttFileError}`
                        : `${linkedGanttPath} (수정 시 자동 저장)`
                    }
                  >
                    <FileCode2 className="w-3 h-3 shrink-0" />
                    <span className="max-w-[160px] truncate">{getGanttFileDisplayName(linkedGanttPath)}</span>
                    <span>
                      ·{' '}
                      {ganttFileStatus === 'error'
                        ? '저장 오류'
                        : ganttFileStatus === 'saving'
                        ? '저장 중...'
                        : '자동 저장'}
                    </span>
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Right: Actions, Undo/Redo, Avatars, Simulation, Add */}
          <div className="flex flex-wrap xl:flex-nowrap items-center gap-2 xl:shrink-0 [&>*]:whitespace-nowrap">
            {/* Undo / Redo */}
            <div className="inline-flex items-center bg-slate-100 rounded-xl p-0.5 border border-slate-200">
              <button
                onClick={undo}
                disabled={undoStack.length === 0}
                className="p-1.5 rounded-lg text-slate-600 hover:text-slate-900 disabled:opacity-30 disabled:hover:text-slate-600 transition-colors"
                title="실행 취소 (Ctrl+Z)"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
              <button
                onClick={redo}
                disabled={redoStack.length === 0}
                className="p-1.5 rounded-lg text-slate-600 hover:text-slate-900 disabled:opacity-30 disabled:hover:text-slate-600 transition-colors"
                title="다시 실행 (Ctrl+Y)"
              >
                <RotateCw className="w-3.5 h-3.5" />
              </button>
            </div>

            {/* Project Settings */}
            <button
              onClick={onOpenProjectSettings}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 transition-colors"
              title="프로젝트 설정 (목표일, 설명, 팀 멤버)"
            >
              <Settings className="w-3.5 h-3.5 text-slate-600" />
              <span className="xl:hidden 2xl:inline">설정</span>
            </button>

            {/* Export File */}
            <button
              onClick={exportProjectFile}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 transition-colors"
              title="현재 프로젝트를 파일(.gantt)로 내보내기 (백업 또는 다른 PC로 공유)"
            >
              <Download className="w-3.5 h-3.5" />
              <span className="xl:hidden 2xl:inline">파일 내보내기</span>
            </button>

            {/* External Integrations (GitHub & Notion) */}
            <button
              onClick={openIntegrationsModal}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border transition-all shadow-2xs ${
                integrationSettings.github.enabled || integrationSettings.notion.enabled
                  ? 'bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border-indigo-200'
                  : 'bg-white hover:bg-slate-50 text-slate-700 border-slate-200'
              }`}
              title="GitHub Issues 및 Notion 데이터베이스와 일정을 실시간 연동/동기화합니다."
            >
              <GitBranch className="w-3.5 h-3.5 text-indigo-600" />
              <span className="xl:hidden 2xl:inline">외부 연동</span>
              {(integrationSettings.github.enabled || integrationSettings.notion.enabled) && (
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
              )}
            </button>

            {/* Sync Connection Status */}
            <span
              className={`hidden md:inline-flex items-center gap-1.5 text-[11px] font-semibold px-2.5 py-1 rounded-xl border ${
                isSyncConnected
                  ? 'text-emerald-700 bg-emerald-50 border-emerald-200'
                  : 'text-slate-600 bg-slate-100 border-slate-200'
              }`}
              title={
                isSyncConnected
                  ? '온라인 실시간 동기화 활성화됨'
                  : '로컬 단독 모드 (실시간 로컬 자동 저장됨)'
              }
            >
              <span className={`w-2 h-2 rounded-full ${isSyncConnected ? 'bg-emerald-500 animate-pulse' : 'bg-slate-400'}`} />
              <span>{isSyncConnected ? '동기화 ON' : '로컬 모드'}</span>
            </span>

            {/* Online Avatars */}
            <div className="flex items-center -space-x-1.5 mx-1" title="현재 접속 중인 사용자">
              {onlineUsers.slice(0, 3).map((editor, idx) => (
                <div
                  key={editor.clientId || idx}
                  className={`w-7 h-7 rounded-full border-2 border-white flex items-center justify-center text-[10px] font-bold shadow-2xs ${
                    editor.user.color || 'bg-indigo-600 text-white'
                  }`}
                  title={`${editor.user.name} (${editor.user.role})`}
                >
                  {editor.user.name.slice(0, 1)}
                </div>
              ))}
            </div>

            {/* App Version & Update Check */}
            <button
              type="button"
              onClick={openUpdateModal}
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs font-semibold border transition-colors shadow-2xs ${
                updateInfo?.available
                  ? 'bg-indigo-600 text-white border-indigo-600 hover:bg-indigo-700'
                  : 'bg-white hover:bg-slate-50 text-slate-600 border-slate-200'
              }`}
              title={updateInfo?.available ? `새 버전 v${updateInfo.version} 업데이트` : '앱 버전 및 업데이트 확인'}
            >
              <ArrowUpCircle className="w-3.5 h-3.5" />
              <span>v{currentVersion}</span>
              {updateInfo?.available && <span className="w-1.5 h-1.5 rounded-full bg-amber-300 animate-pulse" />}
            </button>

            {/* Logout / Profile switch */}
            <button
              onClick={logout}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs font-semibold bg-white hover:bg-rose-50 text-slate-600 hover:text-rose-600 border border-slate-200 hover:border-rose-200 transition-colors shadow-2xs"
              title="로그아웃 및 프로필 전환"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span className="xl:hidden 2xl:inline">로그아웃</span>
            </button>

            {/* Simulation Mode Toggle */}
            <label
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 cursor-pointer transition-colors select-none"
              title="시뮬레이션 모드를 켜면 기존 일정(점선 고스트 바)과 비교하며 안전하게 일정을 시험해볼 수 있습니다."
            >
              <Layers className="w-3.5 h-3.5 text-indigo-600" />
              <span className="text-xs font-semibold text-slate-700 xl:hidden 2xl:inline">시뮬레이션</span>
              <div className="relative inline-flex items-center">
                <input
                  type="checkbox"
                  checked={simulationMode}
                  onChange={(e) => toggleSimulation(e.target.checked)}
                  className="sr-only peer"
                />
                <div className="w-7 h-4 bg-slate-300 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-3 after:w-3 after:transition-all peer-checked:bg-indigo-600"></div>
              </div>
            </label>

            {/* Add Milestone Button */}
            <button
              onClick={onOpenAddModal}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-bold bg-indigo-600 hover:bg-indigo-700 text-white shadow-xs transition-all active:scale-[0.98]"
            >
              <Plus className="w-4 h-4" />
              마일스톤 추가
            </button>

            {/* Notifications */}
            <NotificationCenter />
          </div>
        </div>
      </div>
    </header>
  );
};
