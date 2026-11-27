import React from 'react';
import { ChartGantt, Kanban } from 'lucide-react';
import { useMilestoneStore, WorkspaceView } from '../../store/useMilestoneStore';

const VIEWS: { id: WorkspaceView; label: string; Icon: typeof Kanban }[] = [
  { id: 'gantt', label: '간트', Icon: ChartGantt },
  { id: 'kanban', label: '칸반', Icon: Kanban }
];

export const ViewSwitcher: React.FC = () => {
  const workspaceView = useMilestoneStore(s => s.workspaceView);
  const setWorkspaceView = useMilestoneStore(s => s.setWorkspaceView);

  return (
    <div role="tablist" aria-label="보기 전환" className="inline-flex rounded-xl bg-slate-200/70 p-0.5 text-xs font-medium">
      {VIEWS.map(({ id, label, Icon }) => (
        <button
          key={id}
          type="button"
          role="tab"
          aria-selected={workspaceView === id}
          onClick={() => setWorkspaceView(id)}
          className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg transition-all ${
            workspaceView === id ? 'bg-white text-slate-900 shadow-2xs font-bold' : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <Icon className="w-3.5 h-3.5" />
          {label}
        </button>
      ))}
    </div>
  );
};
