import React from 'react';
import { Bell } from 'lucide-react';
import { useMilestoneStore } from '../../store/useMilestoneStore';
import { useDiscordConfig } from '../common/useDiscordConfig';
import type { Milestone } from '../../types/milestone';

type Mode = 'follow' | 'on' | 'off';

function toMode(value: boolean | undefined): Mode {
  return value === true ? 'on' : value === false ? 'off' : 'follow';
}

function toValue(mode: Mode): boolean | undefined {
  return mode === 'on' ? true : mode === 'off' ? false : undefined;
}

/** Per-task Discord notification override. Hidden while the project's Discord notifications are off. */
export const DiscordTaskSection: React.FC<{ milestone: Milestone }> = ({ milestone }) => {
  const { updateMilestone } = useMilestoneStore();
  const { config } = useDiscordConfig();
  if (!config?.enabled) return null;

  const setMode = (key: 'update' | 'blocker', mode: Mode) => {
    const next = { ...(milestone.discordNotify || {}) };
    const value = toValue(mode);
    if (value === undefined) delete next[key];
    else next[key] = value;
    updateMilestone(milestone.id, { discordNotify: next });
  };

  const rows = [
    { key: 'update', label: '수정 알림', projectDefault: config.notifyUpdate },
    { key: 'blocker', label: '블로커 알림', projectDefault: config.notifyBlocker }
  ] as const;

  return (
    <section className="space-y-2">
      <h3 className="flex items-center gap-1.5 text-xs font-bold text-slate-800">
        <Bell className="w-3.5 h-3.5 text-indigo-600" />
        디스코드 알림
      </h3>
      <div className="grid grid-cols-2 gap-2">
        {rows.map(({ key, label, projectDefault }) => (
          <div key={key} className="min-w-0">
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">{label}</label>
            <select
              value={toMode(milestone.discordNotify?.[key])}
              onChange={(e) => setMode(key, e.target.value as Mode)}
              className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-xl"
            >
              <option value="follow">기본값 따름 ({projectDefault ? '켜짐' : '꺼짐'})</option>
              <option value="on">켜짐</option>
              <option value="off">꺼짐</option>
            </select>
          </div>
        ))}
      </div>
    </section>
  );
};
