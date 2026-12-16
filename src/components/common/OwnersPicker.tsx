import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, UserPlus, X } from 'lucide-react';
import { TeamMember } from '../../types/milestone';
import { colorProps } from '../../utils/avatarColor';
import { normalizeOwnerList, UNASSIGNED_OWNER } from '../../utils/milestoneOwners';
import { Avatar } from './Avatar';

interface OwnersPickerProps {
  selectedOwners: string[];
  members: TeamMember[];
  onChange: (owners: string[]) => void;
  placeholder?: string;
  onAddMember?: (name: string) => void;
  ariaLabel?: string;
}

/**
 * Multi-select assignee picker displaying selected members as removable colored chips
 * and toggling team members from a dropdown checklist.
 */
export const OwnersPicker: React.FC<OwnersPickerProps> = ({
  selectedOwners,
  members,
  onChange,
  placeholder = '미지정 (클릭하여 담당자 선택)',
  onAddMember,
  ariaLabel = '담당자 선택'
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [quickName, setQuickName] = useState('');
  const containerRef = useRef<HTMLDivElement>(null);

  const assigned = useMemo(
    () => normalizeOwnerList(selectedOwners).filter(name => name !== UNASSIGNED_OWNER),
    [selectedOwners]
  );

  const candidates = useMemo(() => {
    const map = new Map<string, TeamMember>();
    for (const member of members) {
      const trimmed = member.name.trim();
      if (trimmed && trimmed !== UNASSIGNED_OWNER && !map.has(trimmed)) {
        map.set(trimmed, { ...member, name: trimmed });
      }
    }
    for (const name of assigned) {
      if (!map.has(name)) {
        map.set(name, { name, role: '직접 지정', color: '' });
      }
    }
    return Array.from(map.values());
  }, [members, assigned]);

  useEffect(() => {
    if (!isOpen) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsOpen(false);
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen]);

  const toggleOwner = (name: string) => {
    if (assigned.includes(name)) {
      onChange(assigned.filter(o => o !== name));
    } else {
      onChange([...assigned, name]);
    }
  };

  const removeOwner = (name: string) => {
    onChange(assigned.filter(o => o !== name));
  };

  const handleQuickAdd = () => {
    const trimmed = quickName.trim();
    if (!trimmed || trimmed === UNASSIGNED_OWNER) return;
    if (onAddMember) {
      onAddMember(trimmed);
    } else if (!assigned.includes(trimmed)) {
      onChange([...assigned, trimmed]);
    }
    setQuickName('');
  };

  return (
    <div ref={containerRef} className="relative">
      <div
        onClick={() => setIsOpen(prev => !prev)}
        className={`min-h-[38px] w-full px-2.5 py-1.5 bg-white border rounded-xl flex items-center justify-between gap-2 cursor-pointer transition-all ${
          isOpen
            ? 'border-indigo-500 ring-2 ring-indigo-500/20'
            : 'border-slate-200 hover:border-slate-300'
        }`}
      >
        <div className="flex flex-wrap items-center gap-1.5 min-w-0 flex-1">
          {assigned.length === 0 ? (
            <span className="text-xs text-slate-400 px-0.5">{placeholder}</span>
          ) : (
            assigned.map(name => {
              const member = members.find(tm => tm.name === name);
              const tone = colorProps(member?.color, 'bg-slate-100 text-slate-700 border-slate-200');
              return (
                <span
                  key={name}
                  className={`inline-flex items-center gap-1 pl-2 pr-1 py-0.5 rounded-lg border text-[11px] font-semibold max-w-[150px] ${tone.className}`}
                  style={tone.style}
                >
                  <span className="truncate">{name}</span>
                  <button
                    type="button"
                    aria-label={`${name} 담당자 해제`}
                    onClick={(e) => {
                      e.stopPropagation();
                      removeOwner(name);
                    }}
                    className="rounded p-0.5 opacity-75 hover:opacity-100 hover:bg-black/10 transition-colors shrink-0"
                  >
                    <X className="w-2.5 h-2.5" />
                  </button>
                </span>
              );
            })
          )}
        </div>
        <button
          type="button"
          aria-label={ariaLabel}
          aria-expanded={isOpen}
          onClick={(e) => {
            e.stopPropagation();
            setIsOpen(prev => !prev);
          }}
          className="p-0.5 rounded text-slate-400 hover:text-slate-600 shrink-0"
        >
          <ChevronDown
            className={`w-4 h-4 transition-transform ${isOpen ? 'rotate-180' : ''}`}
          />
        </button>
      </div>

      {isOpen && (
        <div className="absolute left-0 right-0 z-30 mt-1.5 bg-white border border-slate-200 rounded-xl shadow-lg overflow-hidden">
          <div className="max-h-48 overflow-y-auto p-1 space-y-0.5">
            {candidates.length === 0 ? (
              <p className="px-3 py-2 text-xs text-slate-400">등록된 팀원이 없습니다.</p>
            ) : (
              candidates.map(candidate => {
                const selected = assigned.includes(candidate.name);
                return (
                  <button
                    key={candidate.name}
                    type="button"
                    onClick={() => toggleOwner(candidate.name)}
                    className={`w-full px-2.5 py-1.5 rounded-lg flex items-center justify-between gap-2 text-left transition-colors ${
                      selected
                        ? 'bg-indigo-50/80 text-indigo-950'
                        : 'hover:bg-slate-50 text-slate-700'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0 flex-1">
                      <Avatar
                        name={candidate.name}
                        color={candidate.color}
                        className="w-5 h-5 rounded-full text-[10px]"
                      />
                      <span className="text-xs font-semibold truncate">{candidate.name}</span>
                      {candidate.role && (
                        <span className="text-[10px] text-slate-400 truncate">{candidate.role}</span>
                      )}
                    </div>
                    <span
                      className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 transition-colors ${
                        selected
                          ? 'bg-indigo-600 border-indigo-600 text-white'
                          : 'bg-white border-slate-300'
                      }`}
                    >
                      {selected && <Check className="w-3 h-3" />}
                    </span>
                  </button>
                );
              })
            )}
          </div>

          {onAddMember && (
            <div className="p-2 border-t border-slate-100 bg-slate-50/80 flex items-center gap-1.5">
              <input
                type="text"
                value={quickName}
                onChange={(e) => setQuickName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleQuickAdd();
                  }
                }}
                placeholder="새 팀원 추가..."
                className="min-w-0 flex-1 px-2.5 py-1 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
              />
              <button
                type="button"
                onClick={handleQuickAdd}
                disabled={!quickName.trim()}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-indigo-600 hover:bg-indigo-700 disabled:opacity-40 text-white shrink-0"
              >
                <UserPlus className="w-3 h-3" />
                추가
              </button>
            </div>
          )}

          <div className="px-2.5 py-1.5 border-t border-slate-100 bg-slate-50/50 flex items-center justify-between text-[11px]">
            <span className="text-slate-500 font-medium">
              {assigned.length > 0 ? `${assigned.length}명 선택됨` : '선택된 담당자 없음'}
            </span>
            <div className="flex items-center gap-2">
              {assigned.length > 0 && (
                <button
                  type="button"
                  onClick={() => onChange([])}
                  className="text-slate-500 hover:text-rose-600 font-semibold"
                >
                  모두 해제
                </button>
              )}
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                className="text-indigo-600 hover:text-indigo-700 font-bold"
              >
                완료
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
