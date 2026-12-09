import React from 'react';
import { useMilestoneStore } from '../../store/useMilestoneStore';
import { diffDays } from '../../engine/dateUtils';
import { Play, RotateCcw, Check } from 'lucide-react';

export const SimulationBanner: React.FC = () => {
  const {
    simulationMode,
    milestones,
    baselineMilestones,
    applySimulation,
    revertSimulation
  } = useMilestoneStore();

  if (!simulationMode) return null;

  let changedCount = 0;
  if (baselineMilestones) {
    milestones.forEach(m => {
      const base = baselineMilestones.find(b => b.id === m.id);
      if (!base || base.startDate !== m.startDate || base.endDate !== m.endDate) {
        changedCount++;
      }
    });
  }

  const baseLaunch = baselineMilestones && baselineMilestones.length > 0
    ? baselineMilestones.reduce((max, m) => (m.endDate > max ? m.endDate : max), baselineMilestones[0].endDate)
    : '';

  const simLaunch = milestones.length > 0
    ? milestones.reduce((max, m) => (m.endDate > max ? m.endDate : max), milestones[0].endDate)
    : '';

  const diff = baseLaunch && simLaunch ? diffDays(baseLaunch, simLaunch) : 0;

  return (
    <div className="bg-indigo-950 text-white border-y border-indigo-900 shrink-0 shadow-md">
      <div className="max-w-[1700px] mx-auto px-4 sm:px-6 py-2.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-indigo-500/30 text-indigo-200 border border-indigo-400/30">
            <span className="w-2 h-2 rounded-full bg-amber-400 animate-pulse"></span>
            시뮬레이션 모드 활성
          </span>
          <p className="text-xs text-indigo-100">
            {changedCount === 0 ? (
              <span>타임라인 바를 드래그하거나 일정을 변경하면 <strong>기존 일정(점선 고스트 바)</strong>과 실시간 비교됩니다.</span>
            ) : (
              <span>
                총 <strong>{changedCount}개</strong> 마일스톤 일정 변경됨 · 예상 출시일 영향:{' '}
                {diff > 0 ? (
                  <strong className="text-rose-300">+{diff}일 지연 ({simLaunch})</strong>
                ) : diff < 0 ? (
                  <strong className="text-emerald-300">{diff}일 단축 ({simLaunch})</strong>
                ) : (
                  <strong className="text-indigo-200">출시일 변동 없음 ({simLaunch})</strong>
                )}
              </span>
            )}
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            onClick={revertSimulation}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-white/10 hover:bg-white/20 text-white border border-white/15 transition-colors"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            원래대로 복원
          </button>
          <button
            onClick={applySimulation}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-500 hover:bg-emerald-400 text-slate-950 shadow-xs transition-colors"
          >
            <Check className="w-3.5 h-3.5" />
            변경사항 확정
          </button>
        </div>
      </div>
    </div>
  );
};
