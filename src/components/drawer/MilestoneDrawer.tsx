import React, { useEffect, useState } from 'react';
import { useMilestoneStore } from '../../store/useMilestoneStore';
import { QuickShiftControls } from './QuickShiftControls';
import { DependencySection } from './DependencySection';
import { SubtasksSection } from './SubtasksSection';
import { BlockerThread } from './BlockerThread';
import { PlanDocSection } from './PlanDocSection';
import { LinkedIssuesSection } from './LinkedIssuesSection';
import { DiscordTaskSection } from './DiscordTaskSection';
import { MilestoneStage, MilestoneStatus } from '../../types/milestone';
import { STAGES, getMilestoneStage } from '../../utils/milestoneStage';
import { PHASES, isMilestonePhase } from '../../utils/milestonePhase';
import { getCategoryOptions, inferMilestoneCategory } from '../../utils/milestoneFilters';
import { getMilestoneOwners, UNASSIGNED_OWNER } from '../../utils/milestoneOwners';
import { openExternalUrl } from '../../utils/externalLink';
import { OwnersPicker } from '../common/OwnersPicker';
import { X, Trash2, UserPlus, ExternalLink, GitBranch, Database, RefreshCw, FileText, Unlink, Check } from 'lucide-react';

export const MilestoneDrawer: React.FC = () => {
  const {
    selectedId,
    milestones,
    currentProject,
    cascadeInfo,
    closeDrawer,
    updateMilestone,
    addCustomCategory,
    renameMilestoneId,
    deleteMilestone,
    addTeamMember,
    pushToGitHub,
    pushToNotion,
    unlinkMilestoneIntegration,
    isSyncingExternal,
    integrationSettings
  } = useMilestoneStore();

  const [confirmDelete, setConfirmDelete] = useState(false);
  const [newMemberName, setNewMemberName] = useState('');
  const [isAddingMember, setIsAddingMember] = useState(false);
  const [draftId, setDraftId] = useState('');
  const [idError, setIdError] = useState<string | null>(null);
  const [isCustomCategory, setIsCustomCategory] = useState(false);
  const [customCategory, setCustomCategory] = useState('');

  useEffect(() => {
    setDraftId(selectedId || '');
    setIdError(null);
    setIsCustomCategory(false);
    setCustomCategory('');
  }, [selectedId]);

  if (!selectedId) return null;
  const milestone = milestones.find(m => m.id === selectedId);
  if (!milestone) return null;

  const categoryOptions = getCategoryOptions(milestones, currentProject?.customCategories);

  const commitIdRename = () => {
    const trimmed = draftId.trim();
    if (trimmed === milestone.id) {
      setIdError(null);
      return;
    }
    const res = renameMilestoneId(milestone.id, trimmed);
    if (!res.ok) {
      setIdError(res.error || 'ID를 변경하지 못했습니다.');
    } else {
      setIdError(null);
    }
  };

  const members = currentProject?.members || [];
  const cascade = cascadeInfo[milestone.id];

  const handleDateChange = (field: 'startDate' | 'endDate', val: string) => {
    if (!val) return;
    const partial = { [field]: val };
    if (milestone.isDiamond) {
      partial.startDate = val;
      partial.endDate = val;
    }
    updateMilestone(milestone.id, partial, true);
  };

  const handleCreateMember = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newMemberName.trim();
    if (!trimmed) return;

    addTeamMember({
      name: trimmed,
      role: '팀원',
      color: 'bg-indigo-100 text-indigo-700 border-indigo-200'
    });
    const currentOwners = getMilestoneOwners(milestone).filter(n => n !== UNASSIGNED_OWNER);
    const nextOwners = currentOwners.includes(trimmed) ? currentOwners : [...currentOwners, trimmed];
    updateMilestone(milestone.id, { owners: nextOwners });
    setNewMemberName('');
    setIsAddingMember(false);
  };

  return (
    <>
      <div
        onClick={closeDrawer}
        className="fixed inset-0 bg-slate-900/30 backdrop-blur-xs z-40 transition-opacity"
      />

      <aside className="fixed inset-y-0 right-0 w-full max-w-[500px] bg-white shadow-2xl z-50 flex flex-col border-l border-slate-200 animate-in slide-in-from-right duration-300">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-2 bg-slate-50/70 shrink-0">
          <div className="flex flex-col gap-1 min-w-0">
            <div className="flex items-center gap-2">
              <div className="inline-flex items-center gap-1">
                <input
                  type="text"
                  value={draftId}
                  onChange={(e) => {
                    setDraftId(e.target.value);
                    if (idError) setIdError(null);
                  }}
                  onBlur={commitIdRename}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      commitIdRename();
                      (e.target as HTMLInputElement).blur();
                    } else if (e.key === 'Escape') {
                      setDraftId(milestone.id);
                      setIdError(null);
                      (e.target as HTMLInputElement).blur();
                    }
                  }}
                  aria-label="태스크 ID"
                  title="클릭하여 태스크 ID 수정 (Enter로 저장)"
                  className={`w-24 px-2.5 py-1 rounded-md text-[11px] font-mono font-bold transition-colors focus:outline-none focus:ring-2 ${
                    idError
                      ? 'bg-rose-50 text-rose-700 border border-rose-300 focus:ring-rose-500/30'
                      : 'bg-indigo-100 text-indigo-700 border border-transparent hover:border-indigo-300 focus:bg-white focus:border-indigo-400 focus:ring-indigo-500/20'
                  }`}
                />
                {draftId.trim() !== milestone.id && (
                  <button
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={commitIdRename}
                    className="p-1 rounded-md bg-indigo-600 text-white hover:bg-indigo-700 cursor-pointer"
                    title="ID 변경 저장"
                    aria-label="ID 변경 저장"
                  >
                    <Check className="w-3 h-3" />
                  </button>
                )}
              </div>
              {cascade && (
                <span className="px-2 py-0.5 rounded-md text-[11px] font-bold bg-rose-100 text-rose-700 border border-rose-200 shrink-0">
                  연쇄 영향 +{cascade.delta}일
                </span>
              )}
            </div>
            {idError && <span className="text-[11px] text-rose-600">{idError}</span>}
          </div>
          <div className="flex items-center gap-1.5">
            <button
              onClick={() => setConfirmDelete(true)}
              className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors"
              title="마일스톤 삭제"
            >
              <Trash2 className="w-4 h-4" />
            </button>
            <button
              onClick={closeDrawer}
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/60 transition-colors"
              aria-label="닫기"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Delete Confirmation Bar */}
        {confirmDelete && (
          <div className="px-5 py-2.5 bg-rose-50 border-b border-rose-200 flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-rose-800">이 마일스톤을 삭제할까요?</span>
            <div className="flex items-center gap-1.5">
              <button
                onClick={() => setConfirmDelete(false)}
                className="px-2.5 py-1 rounded-md text-xs font-medium bg-white text-slate-600 border border-slate-200 hover:bg-slate-50"
              >
                취소
              </button>
              <button
                onClick={() => {
                  deleteMilestone(milestone.id);
                  setConfirmDelete(false);
                }}
                className="px-2.5 py-1 rounded-md text-xs font-semibold bg-rose-600 text-white hover:bg-rose-700"
              >
                삭제 확인
              </button>
            </div>
          </div>
        )}

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto px-5 py-5 space-y-6">
          <div className="space-y-4">
            <div>
              <label className="block text-[11px] font-semibold text-slate-500 uppercase tracking-wider mb-1.5">
                마일스톤 제목
              </label>
              <input
                type="text"
                value={milestone.title}
                onChange={(e) => updateMilestone(milestone.id, { title: e.target.value })}
                className="w-full px-3 py-2 text-base font-bold text-slate-900 bg-slate-50 hover:bg-slate-100/80 focus:bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500 transition-all"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="min-w-0 sm:col-span-2">
                <div className="flex items-center justify-between gap-1 mb-1.5">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <label className="block text-[11px] font-semibold text-slate-500 uppercase tracking-wider truncate">
                      담당자
                    </label>
                    <span className="text-[10px] font-semibold text-slate-400">
                      {(() => {
                        const count = getMilestoneOwners(milestone).filter(n => n !== UNASSIGNED_OWNER).length;
                        return count > 0 ? `${count}명` : '미지정';
                      })()}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setIsAddingMember(!isAddingMember)}
                    className="text-[10px] font-bold text-indigo-600 hover:text-indigo-700 inline-flex items-center gap-0.5 shrink-0"
                  >
                    <UserPlus className="w-3 h-3" />
                    {isAddingMember ? '닫기' : '팀원 추가'}
                  </button>
                </div>

                <OwnersPicker
                  selectedOwners={getMilestoneOwners(milestone)}
                  members={members}
                  onChange={(nextOwners) => updateMilestone(milestone.id, { owners: nextOwners })}
                />
              </div>

              <div className="min-w-0">
                <label className="block text-[11px] font-semibold text-slate-500 uppercase tracking-wider mb-1.5 truncate">
                  기능
                </label>
                <select
                  value={isCustomCategory ? '__custom__' : inferMilestoneCategory(milestone)}
                  onChange={(e) => {
                    if (e.target.value === '__custom__') {
                      setIsCustomCategory(true);
                      setCustomCategory(milestone.category?.trim() || '');
                    } else {
                      setIsCustomCategory(false);
                      updateMilestone(milestone.id, { category: e.target.value });
                    }
                  }}
                  className="w-full min-w-0 px-2.5 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500"
                >
                  {categoryOptions.map(cat => (
                    <option key={cat} value={cat}>{cat}</option>
                  ))}
                  <option value="__custom__">직접 입력...</option>
                </select>
                {isCustomCategory && (
                  <div className="mt-1.5 flex items-center gap-1.5">
                    <input
                      type="text"
                      value={customCategory}
                      onChange={(e) => setCustomCategory(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          const trimmed = customCategory.trim();
                          if (trimmed) {
                            addCustomCategory(trimmed);
                            updateMilestone(milestone.id, { category: trimmed });
                            setIsCustomCategory(false);
                          }
                        } else if (e.key === 'Escape') {
                          e.preventDefault();
                          setIsCustomCategory(false);
                          setCustomCategory('');
                        }
                      }}
                      placeholder="기능 직접 입력..."
                      autoFocus
                      className="flex-1 min-w-0 px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        const trimmed = customCategory.trim();
                        if (trimmed) {
                          addCustomCategory(trimmed);
                          updateMilestone(milestone.id, { category: trimmed });
                          setIsCustomCategory(false);
                        }
                      }}
                      disabled={!customCategory.trim()}
                      className="px-2.5 py-1.5 text-[11px] font-bold text-white bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-300 rounded-xl shrink-0"
                    >
                      적용
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setIsCustomCategory(false);
                        setCustomCategory('');
                      }}
                      className="p-1.5 text-slate-400 hover:text-slate-600 hover:bg-slate-100 rounded-xl shrink-0"
                      title="취소"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
              </div>

              <div className="min-w-0">
                <label className="block text-[11px] font-semibold text-slate-500 uppercase tracking-wider mb-1.5 truncate">
                  상태
                </label>
                <select
                  value={milestone.status}
                  onChange={(e) => updateMilestone(milestone.id, { status: e.target.value as MilestoneStatus })}
                  className="w-full min-w-0 px-2.5 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500"
                >
                  <option value="on_track">정상</option>
                  <option value="at_risk">주의</option>
                  <option value="delayed">지연</option>
                </select>
              </div>

              <div className="min-w-0">
                <label className="block text-[11px] font-semibold text-slate-500 uppercase tracking-wider mb-1.5 truncate">
                  칸반 단계
                </label>
                <select
                  value={getMilestoneStage(milestone)}
                  onChange={(e) => updateMilestone(milestone.id, { stage: e.target.value as MilestoneStage })}
                  className="w-full min-w-0 px-2.5 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500"
                  title={milestone.stage ? undefined : '아직 지정하지 않아 진행률과 일정으로 추정한 단계입니다'}
                >
                  {STAGES.map(s => (
                    <option key={s.id} value={s.id}>{s.label}</option>
                  ))}
                </select>
              </div>

              <div className="min-w-0">
                <label className="block text-[11px] font-semibold text-slate-500 uppercase tracking-wider mb-1.5 truncate">
                  태스크 단계
                </label>
                <select
                  value={milestone.phase ?? ''}
                  onChange={(e) =>
                    updateMilestone(milestone.id, {
                      phase: isMilestonePhase(e.target.value) ? e.target.value : undefined
                    })
                  }
                  className="w-full min-w-0 px-2.5 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500"
                >
                  <option value="">미지정</option>
                  {PHASES.map(p => (
                    <option key={p.id} value={p.id}>{p.label}</option>
                  ))}
                </select>
              </div>
            </div>

            {isAddingMember && (
              <form
                onSubmit={handleCreateMember}
                className="flex items-center gap-2 p-2.5 rounded-xl bg-indigo-50/60 border border-indigo-200 min-w-0"
              >
                <input
                  type="text"
                  autoFocus
                  required
                  placeholder="새 담당자 이름..."
                  value={newMemberName}
                  onChange={(e) => setNewMemberName(e.target.value)}
                  className="min-w-0 flex-1 px-2.5 py-1.5 text-xs bg-white border border-indigo-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
                />
                <button
                  type="submit"
                  className="px-3 py-1.5 rounded-lg text-xs font-bold bg-indigo-600 hover:bg-indigo-700 text-white shrink-0"
                >
                  등록
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setNewMemberName('');
                    setIsAddingMember(false);
                  }}
                  className="px-2.5 py-1.5 rounded-lg text-xs font-semibold text-slate-600 bg-white border border-slate-200 hover:bg-slate-100 shrink-0"
                >
                  취소
                </button>
              </form>
            )}

            {/* Dates and Quick Shift */}
            <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div className="min-w-0">
                  <label className="block text-[11px] font-semibold text-slate-500 mb-1">시작일</label>
                  <input
                    type="date"
                    value={milestone.startDate}
                    onChange={(e) => handleDateChange('startDate', e.target.value)}
                    className="w-full min-w-0 px-2.5 py-1.5 text-xs font-medium text-slate-800 bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
                  />
                </div>
                <div className="min-w-0">
                  <label className="block text-[11px] font-semibold text-slate-500 mb-1">종료일</label>
                  <input
                    type="date"
                    value={milestone.endDate}
                    onChange={(e) => handleDateChange('endDate', e.target.value)}
                    className="w-full min-w-0 px-2.5 py-1.5 text-xs font-medium text-slate-800 bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
                  />
                </div>
              </div>

              <QuickShiftControls milestone={milestone} />
            </div>

            {/* Working Briefing */}
            <div>
              <label className="block text-[11px] font-semibold text-slate-500 uppercase tracking-wider mb-1.5 flex items-center gap-1.5">
                <FileText className="w-3.5 h-3.5 text-indigo-500" />
                작업 브리핑
              </label>
              <textarea
                rows={3}
                value={milestone.briefing || ''}
                onChange={(e) => updateMilestone(milestone.id, { briefing: e.target.value })}
                placeholder="핵심 목표, 완료 조건..."
                className="w-full px-3 py-2 text-xs text-slate-800 bg-slate-50 hover:bg-slate-100/70 focus:bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500 transition-all resize-y"
              />
            </div>

            {/* External Links & Sync Action */}
            {(milestone.githubIssueUrl || milestone.notionPageUrl || integrationSettings.github.enabled || integrationSettings.notion.enabled) && (
              <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200/90 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold text-slate-700 flex items-center gap-1.5">
                    <GitBranch className="w-3.5 h-3.5 text-indigo-600" />
                    외부 연동
                  </span>
                  {milestone.githubAssignee && (
                    <span className="text-[10px] font-semibold text-slate-500">
                      @{milestone.githubAssignee}
                    </span>
                  )}
                </div>

                {/* External URL Pills */}
                <div className="flex flex-wrap gap-2">
                  {milestone.githubIssueUrl && (
                    <div className="inline-flex items-center rounded-lg bg-white border border-slate-200 overflow-hidden shadow-2xs">
                      <button
                        type="button"
                        onClick={() => openExternalUrl(milestone.githubIssueUrl!)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-slate-800 hover:text-indigo-600"
                      >
                        <GitBranch className="w-3 h-3 text-slate-600" />
                        <span>GitHub #{milestone.githubIssueNumber}</span>
                        <ExternalLink className="w-2.5 h-2.5 text-slate-400" />
                      </button>
                      <button
                        type="button"
                        onClick={() => unlinkMilestoneIntegration(milestone.id, 'github')}
                        className="px-1.5 py-1 text-slate-400 hover:text-rose-600 border-l border-slate-200"
                        title="GitHub 연결 해제"
                      >
                        <Unlink className="w-3 h-3" />
                      </button>
                    </div>
                  )}
                  {milestone.notionPageUrl && (
                    <div className="inline-flex items-center rounded-lg bg-white border border-slate-200 overflow-hidden shadow-2xs">
                      <button
                        type="button"
                        onClick={() => openExternalUrl(milestone.notionPageUrl!)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-slate-800 hover:text-indigo-600"
                      >
                        <Database className="w-3 h-3 text-slate-600" />
                        <span>Notion</span>
                        <ExternalLink className="w-2.5 h-2.5 text-slate-400" />
                      </button>
                      <button
                        type="button"
                        onClick={() => unlinkMilestoneIntegration(milestone.id, 'notion')}
                        className="px-1.5 py-1 text-slate-400 hover:text-rose-600 border-l border-slate-200"
                        title="Notion 연결 해제"
                      >
                        <Unlink className="w-3 h-3" />
                      </button>
                    </div>
                  )}
                </div>

                {/* Push Actions */}
                <div className="flex flex-wrap gap-2 pt-1">
                  {integrationSettings.github.enabled && (
                    <button
                      type="button"
                      onClick={() => pushToGitHub(milestone.id)}
                      disabled={isSyncingExternal}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-bold bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 transition-all disabled:opacity-50"
                    >
                      <RefreshCw className={`w-3 h-3 ${isSyncingExternal ? 'animate-spin' : ''}`} />
                      <span>{milestone.githubIssueNumber ? 'GitHub 올리기' : 'GitHub 등록'}</span>
                    </button>
                  )}
                  {integrationSettings.notion.enabled && (
                    <button
                      type="button"
                      onClick={() => pushToNotion(milestone.id)}
                      disabled={isSyncingExternal}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-bold bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 transition-all disabled:opacity-50"
                    >
                      <RefreshCw className={`w-3 h-3 ${isSyncingExternal ? 'animate-spin' : ''}`} />
                      <span>{milestone.notionPageId ? 'Notion 올리기' : 'Notion 등록'}</span>
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>

          <PlanDocSection milestone={milestone} />
          <LinkedIssuesSection milestone={milestone} />
          <DependencySection milestone={milestone} />
          <SubtasksSection milestone={milestone} />
          <DiscordTaskSection milestone={milestone} />
          <BlockerThread milestone={milestone} />
        </div>
      </aside>
    </>
  );
};
