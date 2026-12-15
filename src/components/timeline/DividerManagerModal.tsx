import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { X, Plus, Trash2, Pencil, Check, Flag } from 'lucide-react';
import { useMilestoneStore } from '../../store/useMilestoneStore';
import { addDays, getTodayStr, shortDate } from '../../engine/dateUtils';
import { DIVIDER_COLORS, DIVIDER_PRESETS, sortDividers } from '../../utils/timelineDivider';
import type { DividerPreset, TimelineDivider } from '../../types/milestone';

interface DividerManagerModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const DividerManagerModal: React.FC<DividerManagerModalProps> = ({ isOpen, onClose }) => {
  const { currentProject, addDivider, updateDivider, deleteDivider } = useMilestoneStore();

  const [label, setLabel] = useState('');
  const [date, setDate] = useState('');
  const [color, setColor] = useState<string>(DIVIDER_COLORS[0]);
  const [selectedPreset, setSelectedPreset] = useState<DividerPreset | undefined>(undefined);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editLabel, setEditLabel] = useState('');
  const [editDate, setEditDate] = useState('');
  const [editColor, setEditColor] = useState<string>(DIVIDER_COLORS[0]);

  const dividers = sortDividers(currentProject?.dividers || []);

  useEffect(() => {
    if (!isOpen) return;
    const baseDate =
      dividers.length > 0
        ? addDays(dividers[dividers.length - 1].date, 7)
        : getTodayStr();
    setDate(baseDate);
    setLabel('');
    setColor(DIVIDER_COLORS[0]);
    setSelectedPreset(undefined);
    setEditingId(null);
  }, [isOpen]);

  if (!isOpen || !currentProject) return null;

  const existingPresets = new Set(dividers.map(d => d.preset).filter(Boolean));

  const handleSelectPreset = (presetId: DividerPreset) => {
    const meta = DIVIDER_PRESETS.find(p => p.id === presetId);
    if (!meta) return;
    setSelectedPreset(meta.id);
    setLabel(meta.label);
    setColor(meta.color);
    if (!date) setDate(getTodayStr());
  };

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    if (!label.trim() || !date) return;
    const created = addDivider({
      label: label.trim(),
      date,
      color,
      preset: selectedPreset
    });
    if (!created) return;
    setLabel('');
    setSelectedPreset(undefined);
    setDate(addDays(created.date, 7));
  };

  const startEdit = (d: TimelineDivider) => {
    setEditingId(d.id);
    setEditLabel(d.label);
    setEditDate(d.date);
    setEditColor(d.color);
  };

  const commitEdit = () => {
    if (!editingId || !editLabel.trim() || !editDate) return;
    updateDivider(editingId, {
      label: editLabel.trim(),
      date: editDate,
      color: editColor
    });
    setEditingId(null);
  };

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs select-none"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-3xl border border-slate-200 shadow-2xl w-full max-w-lg overflow-hidden flex flex-col max-h-[85vh]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between bg-slate-50/70">
          <div className="flex items-center gap-2">
            <Flag className="w-4 h-4 text-indigo-600" />
            <h2 className="text-base font-bold text-slate-900">중간 태스크 구분선</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-xl text-slate-400 hover:text-slate-600 hover:bg-slate-200/60"
            aria-label="닫기"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 overflow-y-auto space-y-5 flex-1">
          {/* Presets */}
          <div className="space-y-2">
            <div className="text-xs font-bold text-slate-700">기본 프리셋</div>
            <div className="grid grid-cols-4 gap-2">
              {DIVIDER_PRESETS.map(p => {
                const isSelected = selectedPreset === p.id;
                const isAdded = existingPresets.has(p.id);
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => handleSelectPreset(p.id)}
                    style={{
                      borderColor: isSelected ? p.color : undefined,
                      backgroundColor: isSelected ? `${p.color}12` : undefined
                    }}
                    className={`flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-xl border text-xs font-semibold transition-all ${
                      isSelected
                        ? 'text-slate-900 shadow-2xs'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <span
                      className="w-2 h-2 rounded-full shrink-0"
                      style={{ backgroundColor: p.color }}
                    />
                    <span>{p.label}</span>
                    {isAdded && (
                      <Check className="w-3 h-3 text-emerald-600 shrink-0" />
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Add Form */}
          <form onSubmit={handleAdd} className="space-y-3 p-3.5 rounded-2xl bg-slate-50 border border-slate-200/80">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">구분선 이름</label>
                <input
                  type="text"
                  value={label}
                  maxLength={60}
                  onChange={(e) => {
                    setLabel(e.target.value);
                    if (selectedPreset && e.target.value !== DIVIDER_PRESETS.find(p => p.id === selectedPreset)?.label) {
                      setSelectedPreset(undefined);
                    }
                  }}
                  placeholder="예: 프로토타입, QA 마감"
                  className="w-full px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">날짜</label>
                <input
                  type="date"
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  className="w-full px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
                />
              </div>
            </div>

            <div className="flex items-center justify-between gap-2 pt-0.5">
              <div className="flex items-center gap-1.5">
                {DIVIDER_COLORS.map(c => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setColor(c)}
                    aria-label={`색상 ${c}`}
                    style={{ backgroundColor: c }}
                    className={`w-5 h-5 rounded-full transition-transform ${
                      color === c ? 'ring-2 ring-offset-2 ring-slate-900 scale-110' : 'opacity-80 hover:opacity-100'
                    }`}
                  />
                ))}
              </div>
              <button
                type="submit"
                disabled={!label.trim() || !date}
                className="inline-flex items-center gap-1 px-3.5 py-1.5 rounded-xl text-xs font-bold bg-indigo-600 text-white hover:bg-indigo-700 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>추가</span>
              </button>
            </div>
          </form>

          {/* Divider List */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-700">등록된 구분선 ({dividers.length})</span>
            </div>

            {dividers.length === 0 ? (
              <div className="py-8 text-center text-xs text-slate-400 border border-dashed border-slate-200 rounded-2xl">
                등록된 구분선이 없습니다.
              </div>
            ) : (
              <div className="divide-y divide-slate-100 border border-slate-200 rounded-2xl overflow-hidden">
                {dividers.map(d => {
                  const isEditing = editingId === d.id;
                  if (isEditing) {
                    return (
                      <div key={d.id} className="p-3 bg-indigo-50/40 space-y-2">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          <input
                            type="text"
                            value={editLabel}
                            maxLength={60}
                            onChange={(e) => setEditLabel(e.target.value)}
                            className="px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
                          />
                          <input
                            type="date"
                            value={editDate}
                            onChange={(e) => setEditDate(e.target.value)}
                            className="px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
                          />
                        </div>
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-1.5">
                            {DIVIDER_COLORS.map(c => (
                              <button
                                key={c}
                                type="button"
                                onClick={() => setEditColor(c)}
                                style={{ backgroundColor: c }}
                                className={`w-4 h-4 rounded-full ${
                                  editColor === c ? 'ring-2 ring-offset-1 ring-slate-900' : 'opacity-75 hover:opacity-100'
                                }`}
                              />
                            ))}
                          </div>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => setEditingId(null)}
                              className="px-2.5 py-1 rounded-lg text-xs font-semibold text-slate-600 hover:bg-slate-200/70"
                            >
                              취소
                            </button>
                            <button
                              type="button"
                              onClick={commitEdit}
                              disabled={!editLabel.trim() || !editDate}
                              className="px-2.5 py-1 rounded-lg text-xs font-semibold bg-indigo-600 text-white hover:bg-indigo-700 disabled:opacity-40"
                            >
                              저장
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  }

                  return (
                    <div
                      key={d.id}
                      className="px-3.5 py-2.5 flex items-center justify-between gap-3 bg-white hover:bg-slate-50/70"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: d.color }}
                        />
                        <span className="text-xs font-bold text-slate-800 truncate">{d.label}</span>
                        <span className="text-[11px] font-medium text-slate-500 shrink-0">
                          {d.date} ({shortDate(d.date)})
                        </span>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => startEdit(d)}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 transition-colors"
                          aria-label={`${d.label} 수정`}
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => deleteDivider(d.id)}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors"
                          aria-label={`${d.label} 삭제`}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
};
