import React from 'react';
import { Plus } from 'lucide-react';
import { StageMeta } from '../../utils/milestoneStage';

interface KanbanColumnProps {
  stage: StageMeta;
  count: number;
  isDropTarget: boolean;
  onAdd: () => void;
  children: React.ReactNode;
}

export const DropIndicator: React.FC = () => (
  <div className="h-1 -my-0.5 rounded-full bg-indigo-500 shadow-[0_0_0_3px_rgba(99,102,241,0.15)]" />
);

export const KanbanColumn: React.FC<KanbanColumnProps> = ({ stage, count, isDropTarget, onAdd, children }) => (
  <div
    data-kanban-column={stage.id}
    className={`flex flex-col min-w-[260px] rounded-2xl border border-t-4 ${stage.accentClass} transition-colors ${
      isDropTarget ? 'bg-indigo-50/60 border-indigo-200' : 'bg-slate-50 border-slate-200'
    }`}
  >
    <div className="flex items-center justify-between px-3 pt-2.5 pb-2">
      <div className="flex items-center gap-2">
        <span className={`w-2 h-2 rounded-full ${stage.dotClass}`} />
        <h3 className="text-xs font-bold text-slate-800">{stage.label}</h3>
        <span className="px-1.5 rounded-md bg-white border border-slate-200 text-[10px] font-semibold text-slate-500 tabular-nums">
          {count}
        </span>
      </div>
      <button
        type="button"
        onClick={onAdd}
        className="p-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-white"
        title={`'${stage.label}' 단계로 마일스톤 추가`}
      >
        <Plus className="w-3.5 h-3.5" />
      </button>
    </div>
    <div className="flex-1 flex flex-col gap-2 px-2 pb-3 min-h-[120px]">{children}</div>
  </div>
);
