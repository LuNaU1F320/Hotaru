import React, { useEffect, useState } from 'react';
import { useMilestoneStore } from '../../store/useMilestoneStore';
import { Milestone, MilestonePhase, MilestoneStage } from '../../types/milestone';
import { STAGES, isMilestoneStage } from '../../utils/milestoneStage';
import { PHASES, isMilestonePhase } from '../../utils/milestonePhase';
import { MILESTONE_CATEGORIES, getCategoryOptions } from '../../utils/milestoneFilters';
import { buildOwnersFields, UNASSIGNED_OWNER } from '../../utils/milestoneOwners';
import { suggestNextMilestoneId, validateMilestoneId } from '../../utils/milestoneId';
import { getEffectiveProfile } from '../../utils/projectProfile';
import { getTodayStr, addDays } from '../../engine/dateUtils';
import { OwnersPicker } from '../common/OwnersPicker';
import { X } from 'lucide-react';

interface AddMilestoneModalProps {
  isOpen: boolean;
  onClose: () => void;
  /** Prefills the stage when opened from a Kanban column. */
  initialStage?: MilestoneStage;
}

export const AddMilestoneModal: React.FC<AddMilestoneModalProps> = ({ isOpen, onClose, initialStage }) => {
  const { milestones, currentProject, userProfile, addMilestone, addTeamMember, addCustomCategory } = useMilestoneStore();
  const members = currentProject?.members || [];
  const effectiveNickname = userProfile
    ? getEffectiveProfile(userProfile, currentProject?.id).nickname.trim()
    : '';
  const defaultOwner = effectiveNickname || members[0]?.name || UNASSIGNED_OWNER;

  const today = getTodayStr();
  const [title, setTitle] = useState('');
  const [owners, setOwners] = useState<string[]>(() =>
    defaultOwner && defaultOwner !== UNASSIGNED_OWNER ? [defaultOwner] : []
  );
  const [category, setCategory] = useState<string>(MILESTONE_CATEGORIES[0]);
  const [customCategory, setCustomCategory] = useState('');
  const [pred, setPred] = useState('');
  const [startDate, setStartDate] = useState(today);
  const [endDate, setEndDate] = useState(addDays(today, 5));
  const [isDiamond, setIsDiamond] = useState(false);
  const [briefing, setBriefing] = useState('');
  const [stage, setStage] = useState<MilestoneStage | ''>(initialStage ?? '');
  const [phase, setPhase] = useState<MilestonePhase | ''>('');
  const [customId, setCustomId] = useState('');
  const [idEdited, setIdEdited] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setOwners(defaultOwner && defaultOwner !== UNASSIGNED_OWNER ? [defaultOwner] : []);
      setCategory(MILESTONE_CATEGORIES[0]);
      setCustomCategory('');
      setStage(initialStage ?? '');
      setPhase('');
      setCustomId(suggestNextMilestoneId(milestones, ''));
      setIdEdited(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, initialStage, currentProject?.id, defaultOwner]);

  if (!isOpen) return null;

  const categoryOptions = getCategoryOptions(milestones, currentProject?.customCategories);

  const idError = validateMilestoneId(
    customId,
    milestones.map(m => m.id)
  );

  const handlePhaseChange = (nextPhase: MilestonePhase | '') => {
    setPhase(nextPhase);
    if (!idEdited) {
      setCustomId(suggestNextMilestoneId(milestones, nextPhase));
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !startDate || !endDate || idError) return;

    const newId = customId.trim();
    const ownerFields = buildOwnersFields(owners, owners.length > 1);
    const resolvedCategory =
      category === '__custom__' ? customCategory.trim() || MILESTONE_CATEGORIES[0] : category;
    if (category === '__custom__' && customCategory.trim()) {
      addCustomCategory(customCategory.trim());
    }

    const newMilestone: Milestone = {
      id: newId,
      title: title.trim(),
      owner: ownerFields.owner,
      ...(ownerFields.owners ? { owners: ownerFields.owners } : {}),
      category: resolvedCategory,
      status: 'on_track',
      startDate,
      endDate: isDiamond ? startDate : endDate,
      isDiamond,
      predecessors: pred ? [pred] : [],
      briefing: briefing.trim(),
      subtasks: [{ id: 't-' + Date.now(), title: '세부 실행 계획 수립', done: false }],
      blockers: [],
      ...(stage ? { stage } : {}),
      ...(phase ? { phase } : {}),
      updatedAt: new Date().toISOString()
    };

    addMilestone(newMilestone, pred || undefined);
    setTitle('');
    setBriefing('');
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-xs select-none">
      <div className="bg-white rounded-3xl border border-slate-200 shadow-2xl w-full max-w-md max-h-[92vh] flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-200">
        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between bg-slate-50/70 shrink-0">
          <h3 className="text-sm font-bold text-slate-900">새 마일스톤 추가</h3>
          <button
            onClick={onClose}
            className="p-1 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-200/50"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4 overflow-y-auto">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">태스크 ID</label>
              <input
                type="text"
                required
                value={customId}
                onChange={(e) => {
                  setCustomId(e.target.value);
                  setIdEdited(true);
                }}
                placeholder="P1, A1, B1, R1..."
                className={`w-full px-3 py-2 text-xs font-mono bg-white border rounded-xl focus:outline-none focus:ring-2 ${
                  idError
                    ? 'border-rose-400 focus:ring-rose-500/30 focus:border-rose-500'
                    : 'border-slate-200 focus:ring-indigo-500/30 focus:border-indigo-500'
                }`}
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1">마일스톤 제목</label>
              <input
                type="text"
                required
                autoFocus
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="예: 결제 게이트웨이 연동 테스트 완료"
                className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500"
              />
            </div>
          </div>
          {idError ? (
            <p className="-mt-2 text-[11px] text-rose-600">{idError}</p>
          ) : (
            <p className="-mt-2 text-[11px] text-slate-400">
              단계 선택 시 자동 제안됩니다 (프로토타입 P · 알파 A · 베타 B · 릴리즈 R · 미지정 M)
            </p>
          )}

          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="block text-xs font-semibold text-slate-700">담당자</label>
              <span className="text-[11px] text-slate-400">
                {owners.length > 0 ? `${owners.length}명 선택` : '미지정'}
              </span>
            </div>
            <OwnersPicker
              selectedOwners={owners}
              members={members}
              onChange={setOwners}
              onAddMember={(name) => {
                addTeamMember({
                  name,
                  role: '팀원',
                  color: 'bg-indigo-100 text-indigo-700 border-indigo-200'
                });
                setOwners(prev => (prev.includes(name) ? prev : [...prev, name]));
              }}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="min-w-0">
              <label className="block text-xs font-semibold text-slate-700 mb-1">기능</label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full px-2.5 py-2 text-xs bg-white border border-slate-200 rounded-xl"
              >
                {categoryOptions.map(cat => (
                  <option key={cat} value={cat}>{cat}</option>
                ))}
                <option value="__custom__">직접 입력...</option>
              </select>
              {category === '__custom__' && (
                <input
                  type="text"
                  value={customCategory}
                  onChange={(e) => setCustomCategory(e.target.value)}
                  placeholder="기능 직접 입력..."
                  autoFocus
                  className="mt-1.5 w-full px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500"
                />
              )}
            </div>
            <div className="min-w-0">
              <label className="block text-xs font-semibold text-slate-700 mb-1">선행 작업</label>
              <select
                value={pred}
                onChange={(e) => setPred(e.target.value)}
                className="w-full px-2.5 py-2 text-xs bg-white border border-slate-200 rounded-xl"
              >
                <option value="">없음</option>
                {milestones.map(m => (
                  <option key={m.id} value={m.id}>
                    [{m.id}] {m.title}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">시작일</label>
              <input
                type="date"
                required
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-xl"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">종료일</label>
              <input
                type="date"
                required
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-xl"
              />
            </div>
          </div>

          <label className="flex items-center gap-2 text-xs text-slate-600 cursor-pointer">
            <input
              type="checkbox"
              checked={isDiamond}
              onChange={(e) => setIsDiamond(e.target.checked)}
              className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
            />
            주요 기점(다이아몬드 마커)으로 표시
          </label>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">칸반 단계</label>
              <select
                value={stage}
                onChange={(e) => setStage(isMilestoneStage(e.target.value) ? e.target.value : '')}
                className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-xl"
              >
                <option value="">자동 (진행률·일정 기준)</option>
                {STAGES.map(s => (
                  <option key={s.id} value={s.id}>{s.label}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">태스크 단계</label>
              <select
                value={phase}
                onChange={(e) => handlePhaseChange(isMilestonePhase(e.target.value) ? e.target.value : '')}
                className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-xl"
              >
                <option value="">미지정</option>
                {PHASES.map(p => (
                  <option key={p.id} value={p.id}>{p.label}</option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">작업 브리핑</label>
            <textarea
              rows={2}
              value={briefing}
              onChange={(e) => setBriefing(e.target.value)}
              placeholder="목표 및 완료 기준..."
              className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500 resize-none"
            />
          </div>

          <div className="pt-2 flex justify-end gap-2 border-t border-slate-100">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 bg-slate-100 hover:bg-slate-200 transition-colors"
            >
              취소
            </button>
            <button
              type="submit"
              disabled={Boolean(idError)}
              className="px-4 py-2 rounded-xl text-xs font-bold text-white bg-indigo-600 hover:bg-indigo-700 disabled:opacity-40 shadow-sm transition-colors"
            >
              추가하기
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
