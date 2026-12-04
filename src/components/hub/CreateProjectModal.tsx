import React, { useState } from 'react';
import { isTauri } from '@tauri-apps/api/core';
import { useMilestoneStore } from '../../store/useMilestoneStore';
import { getTodayStr, addDays } from '../../engine/dateUtils';
import { X, FolderPlus, FileCode2 } from 'lucide-react';

interface CreateProjectModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const CreateProjectModal: React.FC<CreateProjectModalProps> = ({ isOpen, onClose }) => {
  const { createProject } = useMilestoneStore();

  const today = getTodayStr();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [targetDate, setTargetDate] = useState(addDays(today, 30));
  const [template, setTemplate] = useState<'software' | 'marketing' | 'blank'>('software');
  const [ganttFilePath, setGanttFilePath] = useState('');

  if (!isOpen) return null;

  const handlePickGanttPath = async () => {
    try {
      const { save } = await import('@tauri-apps/plugin-dialog');
      const baseName = (name.trim() || 'project').replace(/\s+/g, '_');
      const selected = await save({
        defaultPath: ganttFilePath || `${baseName}.gantt`,
        filters: [{ name: 'Hotaru Gantt Project', extensions: ['gantt', 'json'] }]
      });
      if (typeof selected === 'string' && selected) {
        setGanttFilePath(selected);
      }
    } catch (err) {
      console.error('Failed to select gantt file path:', err);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;

    createProject(
      name.trim(),
      targetDate,
      description.trim(),
      template,
      ganttFilePath.trim() || undefined
    );
    setGanttFilePath('');
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-xs select-none">
      <div className="bg-white rounded-3xl border border-slate-200 shadow-2xl w-full max-w-lg overflow-hidden animate-in fade-in zoom-in-95 duration-200">
        <div className="px-6 py-4.5 border-b border-slate-100 flex items-center justify-between bg-slate-50/70">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center font-bold">
              <FolderPlus className="w-4 h-4" />
            </div>
            <h3 className="text-sm font-bold text-slate-900">새 프로젝트 생성</h3>
          </div>
          <button
            onClick={onClose}
            className="p-1 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-200/50"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              프로젝트 명칭 <span className="text-rose-500">*</span>
            </label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="예: 2026 하반기 신규 모바일 앱 런칭"
              className="w-full px-3.5 py-2 text-xs font-medium bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              프로젝트 설명 (선택)
            </label>
            <textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="프로젝트의 주요 목표나 범위를 간략히 작성하세요..."
              className="w-full px-3.5 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/30 resize-none"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              목표 출시일 (Target Launch Date)
            </label>
            <input
              type="date"
              required
              value={targetDate}
              onChange={(e) => setTargetDate(e.target.value)}
              className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              시작 템플릿 선택
            </label>
            <div className="grid grid-cols-3 gap-2">
              <label
                className={`p-3 rounded-xl border cursor-pointer text-center space-y-1 transition-all ${
                  template === 'software'
                    ? 'bg-indigo-50 border-indigo-500 text-indigo-900 font-bold'
                    : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                }`}
              >
                <input
                  type="radio"
                  name="template"
                  checked={template === 'software'}
                  onChange={() => setTemplate('software')}
                  className="sr-only"
                />
                <p className="text-xs">IT 개발</p>
                <p className="text-[10px] opacity-70">기획·개발·QA</p>
              </label>

              <label
                className={`p-3 rounded-xl border cursor-pointer text-center space-y-1 transition-all ${
                  template === 'marketing'
                    ? 'bg-indigo-50 border-indigo-500 text-indigo-900 font-bold'
                    : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                }`}
              >
                <input
                  type="radio"
                  name="template"
                  checked={template === 'marketing'}
                  onChange={() => setTemplate('marketing')}
                  className="sr-only"
                />
                <p className="text-xs">마케팅</p>
                <p className="text-[10px] opacity-70">캠페인·광고</p>
              </label>

              <label
                className={`p-3 rounded-xl border cursor-pointer text-center space-y-1 transition-all ${
                  template === 'blank'
                    ? 'bg-indigo-50 border-indigo-500 text-indigo-900 font-bold'
                    : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                }`}
              >
                <input
                  type="radio"
                  name="template"
                  checked={template === 'blank'}
                  onChange={() => setTemplate('blank')}
                  className="sr-only"
                />
                <p className="text-xs">빈 프로젝트</p>
                <p className="text-[10px] opacity-70">처음부터 작성</p>
              </label>
            </div>
          </div>

          {isTauri() && (
            <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                  <FileCode2 className="w-3.5 h-3.5 text-indigo-600" />
                  <span>간트 파일 저장 위치 (.gantt · Git/VCS 자동 저장, 선택)</span>
                </label>
                {ganttFilePath && (
                  <button
                    type="button"
                    onClick={() => setGanttFilePath('')}
                    className="text-[11px] font-semibold text-slate-500 hover:text-rose-600"
                  >
                    지우기
                  </button>
                )}
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  readOnly
                  value={ganttFilePath}
                  placeholder="지정하지 않으면 앱 내부에만 자동 저장됩니다"
                  className="flex-1 min-w-0 px-3 py-1.5 text-[11px] bg-white border border-slate-200 rounded-xl text-slate-600 truncate"
                />
                <button
                  type="button"
                  onClick={() => void handlePickGanttPath()}
                  className="px-3 py-1.5 rounded-xl text-xs font-semibold bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 shrink-0"
                >
                  위치 지정
                </button>
              </div>
            </div>
          )}

          <div className="pt-3 flex justify-end gap-2 border-t border-slate-100">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 bg-slate-100 hover:bg-slate-200 transition-colors"
            >
              취소
            </button>
            <button
              type="submit"
              className="px-5 py-2 rounded-xl text-xs font-bold text-white bg-indigo-600 hover:bg-indigo-700 shadow-sm transition-colors"
            >
              생성하고 열기
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
