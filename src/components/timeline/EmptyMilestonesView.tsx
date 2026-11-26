import React from 'react';
import { Plus, Sparkles, Layers } from 'lucide-react';

interface EmptyMilestonesViewProps {
  onOpenAddModal: () => void;
}

export const EmptyMilestonesView: React.FC<EmptyMilestonesViewProps> = ({ onOpenAddModal }) => {
  return (
    <div className="p-16 text-center bg-white rounded-3xl border border-dashed border-slate-200 space-y-4 my-auto">
      <div className="w-14 h-14 rounded-2xl bg-indigo-50 text-indigo-600 mx-auto flex items-center justify-center shadow-xs">
        <Layers className="w-7 h-7" />
      </div>
      <div className="space-y-1">
        <h3 className="text-base font-bold text-slate-900">
          아직 등록된 마일스톤이 없습니다
        </h3>
        <p className="text-xs text-slate-500 max-w-md mx-auto">
          첫 번째 마일스톤을 추가하거나 상단 툴바에서 일정을 구성하여 실시간 연쇄 지연 타임라인을 확인해보세요.
        </p>
      </div>
      <div className="pt-2 flex justify-center gap-2">
        <button
          onClick={onOpenAddModal}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold bg-indigo-600 hover:bg-indigo-700 text-white shadow-sm transition-all active:scale-[0.98]"
        >
          <Plus className="w-4 h-4" />
          첫 마일스톤 생성하기
        </button>
      </div>
    </div>
  );
};
