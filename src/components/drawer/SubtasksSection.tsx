import React, { useState } from 'react';
import { useMilestoneStore } from '../../store/useMilestoneStore';
import { Milestone } from '../../types/milestone';
import { CheckSquare, Trash2, Plus } from 'lucide-react';

interface SubtasksSectionProps {
  milestone: Milestone;
}

export const SubtasksSection: React.FC<SubtasksSectionProps> = ({ milestone }) => {
  const { addSubtask, toggleSubtask, deleteSubtask } = useMilestoneStore();
  const [newTitle, setNewTitle] = useState('');

  const total = milestone.subtasks.length;
  const doneCount = milestone.subtasks.filter(t => t.done).length;
  const progress = total > 0 ? Math.round((doneCount / total) * 100) : 0;

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim()) return;
    addSubtask(milestone.id, newTitle.trim());
    setNewTitle('');
  };

  return (
    <div className="space-y-3 pt-3 border-t border-slate-100">
      <div className="flex items-center justify-between">
        <h3 className="text-xs font-bold text-slate-800 uppercase tracking-wider flex items-center gap-1.5">
          <CheckSquare className="w-3.5 h-3.5 text-emerald-500" />
          하위 태스크 (진행률 자동 반영)
        </h3>
        <span className="text-xs font-bold text-indigo-600">{progress}%</span>
      </div>

      {/* Progress Bar */}
      <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
        <div
          className="h-full bg-emerald-500 rounded-full transition-all duration-300"
          style={{ width: `${progress}%` }}
        />
      </div>

      {/* Checklist */}
      <div className="space-y-1.5">
        {milestone.subtasks.length === 0 ? (
          <p className="text-xs text-slate-400 py-1">등록된 하위 태스크가 없습니다.</p>
        ) : (
          milestone.subtasks.map(t => (
            <div
              key={t.id}
              className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-slate-50/80 hover:bg-slate-100/80 border border-slate-200/60 group transition-colors"
            >
              <label className="flex items-center gap-2.5 cursor-pointer flex-1 min-w-0">
                <input
                  type="checkbox"
                  checked={t.done}
                  onChange={(e) => toggleSubtask(milestone.id, t.id, e.target.checked)}
                  className="w-4 h-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                />
                <span className={`text-xs truncate ${t.done ? 'line-through text-slate-400' : 'text-slate-700 font-medium'}`}>
                  {t.title}
                </span>
              </label>
              <button
                type="button"
                onClick={() => deleteSubtask(milestone.id, t.id)}
                className="opacity-0 group-hover:opacity-100 text-slate-400 hover:text-rose-500 p-0.5 transition-opacity"
                title="삭제"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          ))
        )}
      </div>

      {/* Add Input */}
      <form onSubmit={handleAdd} className="flex gap-2 min-w-0">
        <input
          type="text"
          value={newTitle}
          onChange={(e) => setNewTitle(e.target.value)}
          placeholder="새 하위 태스크 입력..."
          className="min-w-0 flex-1 px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500"
        />
        <button
          type="submit"
          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-semibold bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200/70 transition-colors shrink-0"
        >
          <Plus className="w-3.5 h-3.5" />
          추가
        </button>
      </form>
    </div>
  );
};
