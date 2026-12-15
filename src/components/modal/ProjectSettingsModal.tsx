import React, { useEffect, useState } from 'react';
import { isTauri } from '@tauri-apps/api/core';
import { useMilestoneStore } from '../../store/useMilestoneStore';
import { AVATAR_COLORS } from '../../types/milestone';
import { ProjectConnectionSection } from './ProjectConnectionSection';
import { X, Plus, Trash2, FileCode2, FolderOpen, RefreshCw, Unlink, Save } from 'lucide-react';

interface ProjectSettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const ProjectSettingsModal: React.FC<ProjectSettingsModalProps> = ({ isOpen, onClose }) => {
  const {
    currentProject,
    ganttFilePaths,
    ganttFileStatus,
    ganttFileError,
    updateProjectMeta,
    addTeamMember,
    deleteTeamMember,
    linkProjectGanttFile,
    unlinkProjectGanttFile,
    reloadLinkedGanttFile
  } = useMilestoneStore();

  const [name, setName] = useState('');
  const [targetLaunchDate, setTargetLaunchDate] = useState('');
  const [description, setDescription] = useState('');
  const [calendarMode, setCalendarMode] = useState<'calendar' | 'working_days'>('calendar');
  const [autoCascade, setAutoCascade] = useState(true);
  const [sharePlanDocBodyByDefault, setSharePlanDocBodyByDefault] = useState(false);
  const [newMemberName, setNewMemberName] = useState('');
  const [newMemberRole, setNewMemberRole] = useState('팀원');
  const [fileFeedback, setFileFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    if (isOpen && currentProject) {
      setName(currentProject.name || '');
      setTargetLaunchDate(currentProject.targetLaunchDate || '');
      setDescription(currentProject.description || '');
      setCalendarMode(currentProject.settings?.calendarMode || 'calendar');
      setAutoCascade(currentProject.settings?.autoCascade ?? true);
      setSharePlanDocBodyByDefault(currentProject.settings?.sharePlanDocBodyByDefault ?? false);
      setFileFeedback(null);
    }
  }, [isOpen, currentProject]);

  if (!isOpen || !currentProject) return null;

  const linkedGanttPath = ganttFilePaths[currentProject.id] || '';

  const handleLinkSavePath = async () => {
    try {
      const { save } = await import('@tauri-apps/plugin-dialog');
      const baseName = (name.trim() || currentProject.name).replace(/\s+/g, '_');
      const selected = await save({
        defaultPath: linkedGanttPath || `${baseName}.gantt`,
        filters: [{ name: 'Hotaru Gantt Project', extensions: ['gantt', 'json'] }]
      });
      if (typeof selected === 'string' && selected) {
        const res = await linkProjectGanttFile(selected, 'save_current');
        setFileFeedback({ ok: res.success, text: res.message });
      }
    } catch (err: any) {
      setFileFeedback({ ok: false, text: err?.message || '간트 파일 지정에 실패했습니다.' });
    }
  };

  const handleLinkExistingFile = async () => {
    try {
      const { open } = await import('@tauri-apps/plugin-dialog');
      const selected = await open({
        multiple: false,
        filters: [{ name: 'Hotaru Gantt Project', extensions: ['gantt', 'json'] }]
      });
      if (typeof selected === 'string' && selected) {
        if (
          currentProject.milestones.length > 0 &&
          !confirm('선택한 .gantt 파일의 내용으로 현재 프로젝트 일정을 덮어쓸까요?')
        ) {
          return;
        }
        const res = await linkProjectGanttFile(selected, 'load_from_file');
        setFileFeedback({ ok: res.success, text: res.message });
      }
    } catch (err: any) {
      setFileFeedback({ ok: false, text: err?.message || '기존 간트 파일 연결에 실패했습니다.' });
    }
  };

  const handleReloadLinkedFile = async () => {
    const res = await reloadLinkedGanttFile();
    setFileFeedback({
      ok: res.success,
      text: res.success ? '디스크의 최신 .gantt 파일로 다시 불러왔습니다.' : res.message || '다시 불러오기 실패'
    });
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    updateProjectMeta({
      name: name.trim(),
      targetLaunchDate,
      description: description.trim(),
      settings: {
        ...currentProject.settings,
        calendarMode,
        autoCascade,
        sharePlanDocBodyByDefault
      }
    });
    onClose();
  };

  const handleAddMember = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newMemberName.trim();
    if (!trimmed) return;
    const color = AVATAR_COLORS[currentProject.members.length % AVATAR_COLORS.length];
    addTeamMember({
      name: trimmed,
      role: newMemberRole.trim() || '팀원',
      color
    });
    setNewMemberName('');
    setNewMemberRole('팀원');
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs select-none">
      <div className="bg-white rounded-3xl border border-slate-200 shadow-2xl w-full max-w-lg overflow-hidden flex flex-col max-h-[90vh]">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between bg-slate-50/70">
          <h2 className="text-base font-bold text-slate-900">프로젝트 설정</h2>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-xl text-slate-400 hover:text-slate-600 hover:bg-slate-200/60"
            aria-label="닫기"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSave} className="p-6 overflow-y-auto space-y-4 flex-1">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="min-w-0">
              <label className="block text-xs font-bold text-slate-700 mb-1">프로젝트 이름</label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
              />
            </div>

            <div className="min-w-0">
              <label className="block text-xs font-bold text-slate-700 mb-1">목표 출시일</label>
              <input
                type="date"
                required
                value={targetLaunchDate}
                onChange={(e) => setTargetLaunchDate(e.target.value)}
                className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">설명</label>
            <textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="프로젝트 목표..."
              className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500/30 resize-none"
            />
          </div>

          <ProjectConnectionSection />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="min-w-0">
              <label className="block text-xs font-bold text-slate-700 mb-1">일정 기준</label>
              <select
                value={calendarMode}
                onChange={(e) => setCalendarMode(e.target.value as 'calendar' | 'working_days')}
                className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-xl"
              >
                <option value="calendar">달력 기준</option>
                <option value="working_days">영업일 기준</option>
              </select>
            </div>
            <div className="flex items-end">
              <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer bg-slate-50 border border-slate-200 px-3 py-2 rounded-xl w-full">
                <input
                  type="checkbox"
                  checked={autoCascade}
                  onChange={(e) => setAutoCascade(e.target.checked)}
                  className="rounded border-slate-300 text-indigo-600"
                />
                <span>후행 일정 자동 연쇄</span>
              </label>
            </div>
          </div>

          <label className="flex items-start gap-2.5 text-xs text-slate-700 cursor-pointer bg-slate-50 border border-slate-200 px-3 py-2.5 rounded-xl">
            <input
              type="checkbox"
              checked={sharePlanDocBodyByDefault}
              onChange={(e) => setSharePlanDocBodyByDefault(e.target.checked)}
              className="mt-0.5 rounded border-slate-300 text-indigo-600"
            />
            <span className="space-y-0.5">
              <span className="block font-semibold text-slate-800">계획 문서(.md) 본문 서버 공유 (기본값)</span>
              <span className="block text-[11px] text-slate-500">
                끄면 새 문서를 연결할 때 로컬 파일에서만 읽고 서버에 본문을 올리지 않습니다. (Git으로 문서를 공유하는 팀에 권장)
              </span>
            </span>
          </label>

          {isTauri() && (
            <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                  <FileCode2 className="w-3.5 h-3.5 text-indigo-600" />
                  <span>로컬 간트 파일 연결 (.gantt · Git/VCS 자동 저장)</span>
                </span>
                {linkedGanttPath && (
                  <span
                    className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                      ganttFileStatus === 'error'
                        ? 'bg-rose-100 text-rose-700'
                        : ganttFileStatus === 'saving'
                        ? 'bg-amber-100 text-amber-700'
                        : 'bg-emerald-100 text-emerald-700'
                    }`}
                  >
                    {ganttFileStatus === 'error'
                      ? '오류'
                      : ganttFileStatus === 'saving'
                      ? '저장 중...'
                      : '자동 저장 활성'}
                  </span>
                )}
              </div>

              <div className="px-3 py-2 rounded-xl bg-white border border-slate-200 text-[11px] text-slate-600 break-all">
                {linkedGanttPath || '연결된 파일이 없습니다. 경로를 지정하면 수정 시 자동으로 해당 .gantt 파일에 저장됩니다.'}
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => void handleLinkSavePath()}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 text-white"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>{linkedGanttPath ? '다른 경로에 저장/변경' : '파일 위치 지정'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleLinkExistingFile()}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-semibold bg-white hover:bg-slate-100 text-slate-700 border border-slate-300"
                >
                  <FolderOpen className="w-3.5 h-3.5" />
                  <span>기존 파일 연결</span>
                </button>
                {linkedGanttPath && (
                  <>
                    <button
                      type="button"
                      onClick={() => void handleReloadLinkedFile()}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-semibold bg-white hover:bg-slate-100 text-slate-700 border border-slate-300"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      <span>다시 불러오기</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        unlinkProjectGanttFile();
                        setFileFeedback({ ok: true, text: '로컬 간트 파일 연결을 해제했습니다.' });
                      }}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-semibold bg-white hover:bg-rose-50 text-rose-600 border border-rose-200"
                    >
                      <Unlink className="w-3.5 h-3.5" />
                      <span>연결 해제</span>
                    </button>
                  </>
                )}
              </div>

              {(fileFeedback || ganttFileError) && (
                <p
                  className={`text-[11px] font-medium ${
                    fileFeedback?.ok && !ganttFileError ? 'text-emerald-700' : 'text-rose-600'
                  }`}
                >
                  {ganttFileError || fileFeedback?.text}
                </p>
              )}
            </div>
          )}

          {/* Team Members */}
          <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-800">팀 멤버 ({currentProject.members.length})</span>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {currentProject.members.map(m => (
                <span
                  key={m.name}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold bg-white border border-slate-200 text-slate-700"
                >
                  <span>{m.name}</span>
                  <span className="text-[10px] text-slate-400">{m.role}</span>
                  {currentProject.members.length > 1 && (
                    <button
                      type="button"
                      onClick={() => deleteTeamMember(m.name)}
                      className="text-slate-400 hover:text-rose-600"
                      title="제거"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  )}
                </span>
              ))}
            </div>

            <div className="flex flex-wrap sm:flex-nowrap gap-2 pt-1">
              <input
                type="text"
                value={newMemberName}
                onChange={(e) => setNewMemberName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAddMember(e);
                  }
                }}
                placeholder="이름"
                className="min-w-0 flex-1 px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
              />
              <input
                type="text"
                value={newMemberRole}
                onChange={(e) => setNewMemberRole(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAddMember(e);
                  }
                }}
                placeholder="역할"
                className="min-w-0 w-28 px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
              />
              <button
                type="button"
                onClick={handleAddMember}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-bold bg-indigo-600 hover:bg-indigo-700 text-white shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>추가</span>
              </button>
            </div>
          </div>

          <div className="pt-2 flex justify-end gap-2 border-t border-slate-100">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-200 transition-colors"
            >
              취소
            </button>
            <button
              type="submit"
              className="px-5 py-2 rounded-xl text-xs font-bold bg-slate-900 hover:bg-black text-white shadow-xs transition-colors"
            >
              저장
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
