import React, { useState } from 'react';
import { useMilestoneStore } from '../../store/useMilestoneStore';
import { wouldCreateCycle } from '../../engine/cycleDetector';
import { Milestone } from '../../types/milestone';
import { Link2, X, Plus } from 'lucide-react';

interface DependencySectionProps {
  milestone: Milestone;
}

export const DependencySection: React.FC<DependencySectionProps> = ({ milestone }) => {
  const { milestones, addPredecessor, removePredecessor } = useMilestoneStore();
  const [selectedPredId, setSelectedPredId] = useState('');

  const candidates = milestones.filter(
    other => other.id !== milestone.id && !milestone.predecessors.includes(other.id)
  );

  const handleAdd = () => {
    if (!selectedPredId) return;
    if (wouldCreateCycle(milestones, milestone.id, selectedPredId)) {
      alert('순환 참조가 발생하여 연결할 수 없습니다.');
      return;
    }
    addPredecessor(milestone.id, selectedPredId);
    setSelectedPredId('');
  };

  return (
    <div className="space-y-2.5 pt-3 border-t border-slate-100">
      <div className="flex items-center justify-between">
        <h3 className="text-xs font-bold text-slate-800 uppercase tracking-wider flex items-center gap-1.5">
          <Link2 className="w-3.5 h-3.5 text-indigo-500" />
          선행 마일스톤 (의존성)
        </h3>
        <span className="text-[11px] text-slate-400">순환 참조 자동 방지</span>
      </div>

      {/* Existing Predecessors list */}
      <div className="flex flex-wrap gap-1.5">
        {milestone.predecessors.length === 0 ? (
          <span className="text-xs text-slate-400 py-1">연결된 선행 마일스톤이 없습니다.</span>
        ) : (
          milestone.predecessors.map(pId => {
            const pred = milestones.find(m => m.id === pId);
            if (!pred) return null;
            return (
              <span
                key={pId}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold bg-indigo-50 text-indigo-700 border border-indigo-200/70"
              >
                <span className="text-[10px] opacity-70">{pred.id}</span>
                {pred.title}
                <button
                  type="button"
                  onClick={() => removePredecessor(milestone.id, pId)}
                  className="ml-0.5 text-indigo-400 hover:text-rose-600 font-bold"
                >
                  <X className="w-3 h-3" />
                </button>
              </span>
            );
          })
        )}
      </div>

      {/* Add dropdown */}
      {candidates.length > 0 && (
        <div className="flex gap-2 min-w-0">
          <select
            value={selectedPredId}
            onChange={(e) => setSelectedPredId(e.target.value)}
            className="min-w-0 flex-1 px-3 py-1.5 text-xs text-slate-700 bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
          >
            <option value="">선행 마일스톤 선택...</option>
            {candidates.map(c => {
              const cyclic = wouldCreateCycle(milestones, milestone.id, c.id);
              return (
                <option key={c.id} value={c.id} disabled={cyclic}>
                  [{c.id}] {c.title} {cyclic ? ' (순환 참조 불가)' : ''}
                </option>
              );
            })}
          </select>
          <button
            type="button"
            onClick={handleAdd}
            disabled={!selectedPredId}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-semibold bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white transition-colors shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            연결 추가
          </button>
        </div>
      )}
    </div>
  );
};
