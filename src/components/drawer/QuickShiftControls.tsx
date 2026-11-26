import React from 'react';
import { useMilestoneStore } from '../../store/useMilestoneStore';
import { addDays } from '../../engine/dateUtils';
import { Milestone } from '../../types/milestone';

interface QuickShiftControlsProps {
  milestone: Milestone;
}

export const QuickShiftControls: React.FC<QuickShiftControlsProps> = ({ milestone }) => {
  const { updateMilestone } = useMilestoneStore();

  const handleShift = (shiftDays: number) => {
    const newStart = addDays(milestone.startDate, shiftDays);
    const newEnd = milestone.isDiamond ? newStart : addDays(milestone.endDate, shiftDays);

    updateMilestone(
      milestone.id,
      {
        startDate: newStart,
        endDate: newEnd
      },
      true // trigger cascade downstream
    );
  };

  return (
    <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200/70">
      <span className="text-[11px] font-semibold text-slate-500">빠른 일정 조정</span>
      <div className="flex items-center gap-1.5 shrink-0">
        <button
          onClick={() => handleShift(-1)}
          className="px-2.5 py-1 rounded-lg text-xs font-semibold bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 transition-colors"
        >
          -1일
        </button>
        <button
          onClick={() => handleShift(1)}
          className="px-2.5 py-1 rounded-lg text-xs font-semibold bg-white hover:bg-indigo-50 text-indigo-700 border border-indigo-200 transition-colors"
        >
          +1일
        </button>
        <button
          onClick={() => handleShift(3)}
          className="px-2.5 py-1 rounded-lg text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 text-white shadow-xs transition-colors"
        >
          +3일 밀기
        </button>
      </div>
    </div>
  );
};
