import React from 'react';
import { Milestone, TeamMember } from '../../types/milestone';
import { colorProps } from '../../utils/avatarColor';
import { getMilestoneOwners } from '../../utils/milestoneOwners';

interface OwnerBadgesProps {
  milestone: Pick<Milestone, 'owner' | 'owners'>;
  members: TeamMember[];
  maxVisible?: number;
  chipMaxWidthClass?: string;
  sizeClass?: string;
  wrap?: boolean;
}

/** Renders colored badges for one or multiple assignees, collapsing extras into `+N`. */
export const OwnerBadges: React.FC<OwnerBadgesProps> = ({
  milestone,
  members,
  maxVisible = 2,
  chipMaxWidthClass = 'max-w-[96px]',
  sizeClass = 'px-1.5 text-[10px]',
  wrap = true
}) => {
  const owners = getMilestoneOwners(milestone);
  const fullLabel = owners.join(', ') || '미지정';

  if (owners.length === 0) {
    return (
      <span
        className={`inline-flex items-center rounded border font-semibold bg-slate-100 text-slate-500 border-slate-200 ${sizeClass} ${chipMaxWidthClass} truncate`}
      >
        미지정
      </span>
    );
  }

  const visible = owners.slice(0, maxVisible);
  const hiddenCount = owners.length - visible.length;

  return (
    <span
      className={`inline-flex items-center gap-1 min-w-0 ${wrap ? 'flex-wrap' : 'flex-nowrap shrink-0'}`}
      title={fullLabel}
    >
      {visible.map(name => {
        const member = members.find(tm => tm.name === name);
        const tone = colorProps(member?.color, 'bg-slate-100 text-slate-700 border-slate-200');
        return (
          <span
            key={name}
            className={`inline-flex items-center rounded border font-semibold truncate ${sizeClass} ${chipMaxWidthClass} ${tone.className}`}
            style={tone.style}
          >
            {name}
          </span>
        );
      })}
      {hiddenCount > 0 && (
        <span
          className={`inline-flex items-center rounded border font-bold bg-slate-100 text-slate-600 border-slate-200 shrink-0 ${sizeClass}`}
        >
          +{hiddenCount}
        </span>
      )}
    </span>
  );
};
