import React, { useEffect, useState } from 'react';
import { useMilestoneStore } from '../../store/useMilestoneStore';
import { AVATAR_COLORS } from '../../types/milestone';
import { X, Plus, Trash2 } from 'lucide-react';

interface ProjectSettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const ProjectSettingsModal: React.FC<ProjectSettingsModalProps> = ({ isOpen, onClose }) => {
  const { currentProject, updateProjectMeta, addTeamMember, deleteTeamMember } = useMilestoneStore();

  const [name, setName] = useState('');
  const [targetLaunchDate, setTargetLaunchDate] = useState('');
  const [description, setDescription] = useState('');
  const [calendarMode, setCalendarMode] = useState<'calendar' | 'working_days'>('calendar');
  const [autoCascade, setAutoCascade] = useState(true);
  const [newMemberName, setNewMemberName] = useState('');
  const [newMemberRole, setNewMemberRole] = useState('팀원');

  useEffect(() => {
    if (isOpen && currentProject) {
      setName(currentProject.name || '');
      setTargetLaunchDate(currentProject.targetLaunchDate || '');
      setDescription(currentProject.description || '');
      setCalendarMode(currentProject.settings?.calendarMode || 'calendar');
      setAutoCascade(currentProject.settings?.autoCascade ?? true);
    }
  }, [isOpen, currentProject]);

  if (!isOpen || !currentProject) return null;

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
        autoCascade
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
