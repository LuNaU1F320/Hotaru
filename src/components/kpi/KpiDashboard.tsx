import React from 'react';
import { useMilestoneStore } from '../../store/useMilestoneStore';
import { TrendingUp, CheckCircle2, AlertCircle, AlertOctagon } from 'lucide-react';

export const KpiDashboard: React.FC = () => {
  const { milestones, cascadeInfo } = useMilestoneStore();

  let totalSubtasks = 0;
  let doneSubtasks = 0;
  let onTrackCount = 0;
  let atRiskCount = 0;
  let delayedCount = 0;
  let unresolvedBlockers = 0;
  const cascadedCount = Object.keys(cascadeInfo).length;

  milestones.forEach(m => {
    totalSubtasks += m.subtasks.length;
    doneSubtasks += m.subtasks.filter(t => t.done).length;
    unresolvedBlockers += m.blockers.filter(b => b.tag === '블로커 발생' && !b.resolved).length;

    const isCascaded = Boolean(cascadeInfo[m.id]);
    if (m.status === 'delayed' || isCascaded) {
      delayedCount++;
    } else if (m.status === 'at_risk') {
      atRiskCount++;
    } else {
      onTrackCount++;
    }
  });

  const overallPct = totalSubtasks > 0 ? Math.round((doneSubtasks / totalSubtasks) * 100) : 0;

  return (
    <section className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4 shrink-0">
      {/* 1. Overall Progress */}
      <div className="bg-white rounded-2xl border border-slate-200/80 p-4 shadow-xs flex flex-col justify-between">
        <div className="flex items-center justify-between">
          <span className="text-xs font-medium text-slate-500">전체 마일스톤 달성률</span>
          <span className="p-1.5 rounded-xl bg-indigo-50 text-indigo-600">
            <TrendingUp className="w-4 h-4" />
          </span>
        </div>
        <div className="mt-2.5 flex items-baseline justify-between gap-2">
          <span className="text-2xl font-bold text-slate-900 tracking-tight">{overallPct}%</span>
          <span className="text-[11px] font-medium text-slate-500">
            {doneSubtasks} / {totalSubtasks} 태스크 완료
          </span>
        </div>
        <div className="mt-2.5 w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
          <div
            className="h-full bg-indigo-600 rounded-full transition-all duration-300"
            style={{ width: `${overallPct}%` }}
          />
        </div>
      </div>

      {/* 2. On Track */}
      <div className="bg-white rounded-2xl border border-slate-200/80 p-4 shadow-xs flex flex-col justify-between">
        <div className="flex items-center justify-between">
          <span className="text-xs font-medium text-slate-500">정상 진행</span>
          <span className="p-1.5 rounded-xl bg-emerald-50 text-emerald-600">
            <CheckCircle2 className="w-4 h-4" />
          </span>
        </div>
        <div className="mt-2 flex items-baseline gap-1.5">
          <span className="text-2xl font-bold text-slate-900">{onTrackCount}</span>
          <span className="text-xs text-slate-400 font-medium">개</span>
        </div>
      </div>

      {/* 3. At Risk */}
      <div className="bg-white rounded-2xl border border-slate-200/80 p-4 shadow-xs flex flex-col justify-between">
        <div className="flex items-center justify-between">
          <span className="text-xs font-medium text-slate-500">주의 필요</span>
          <span className="p-1.5 rounded-xl bg-amber-50 text-amber-600">
            <AlertCircle className="w-4 h-4" />
          </span>
        </div>
        <div className="mt-2 flex items-baseline gap-1.5">
          <span className="text-2xl font-bold text-slate-900">{atRiskCount}</span>
          <span className="text-xs text-slate-400 font-medium">개</span>
        </div>
        {unresolvedBlockers > 0 && (
          <p className="mt-2 text-[11px] text-amber-600 font-medium">
            미해결 블로커 {unresolvedBlockers}건
          </p>
        )}
      </div>

      {/* 4. Delayed */}
      <div className="bg-white rounded-2xl border border-slate-200/80 p-4 shadow-xs flex flex-col justify-between">
        <div className="flex items-center justify-between">
          <span className="text-xs font-medium text-slate-500">지연 / 연쇄</span>
          <span className="p-1.5 rounded-xl bg-rose-50 text-rose-600">
            <AlertOctagon className="w-4 h-4" />
          </span>
        </div>
        <div className="mt-2 flex items-baseline gap-1.5">
          <span className="text-2xl font-bold text-slate-900">{delayedCount}</span>
          <span className="text-xs text-slate-400 font-medium">개</span>
        </div>
        {cascadedCount > 0 && (
          <p className="mt-2 text-[11px] font-bold text-rose-600">
            연쇄 영향 {cascadedCount}건
          </p>
        )}
      </div>
    </section>
  );
};
