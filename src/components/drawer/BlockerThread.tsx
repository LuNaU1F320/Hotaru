import React, { useState } from 'react';
import { useMilestoneStore } from '../../store/useMilestoneStore';
import { Milestone, BlockerTag } from '../../types/milestone';
import { AlertTriangle, CheckCircle, Send, Trash2 } from 'lucide-react';

interface BlockerThreadProps {
  milestone: Milestone;
}

export const BlockerThread: React.FC<BlockerThreadProps> = ({ milestone }) => {
  const { activeBlockerTag, setActiveBlockerTag, addBlocker, resolveBlocker, deleteBlocker, currentProject } = useMilestoneStore();
  const members = currentProject?.members || [];

  const [category, setCategory] = useState('외부 의존성');
  const [mention, setMention] = useState(members[0]?.name || '팀원');
  const [message, setMessage] = useState('');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!message.trim()) return;

    addBlocker(milestone.id, {
      tag: activeBlockerTag,
      category,
      mention,
      author: milestone.owner,
      message: message.trim()
    });

    setMessage('');
  };

  return (
    <div className="space-y-3 pt-3 border-t border-slate-100">
      <div className="flex items-center justify-between">
        <h3 className="text-xs font-bold text-slate-800 uppercase tracking-wider flex items-center gap-1.5">
          <AlertTriangle className="w-3.5 h-3.5 text-rose-500" />
          블로커 체크인 & 협업 스레드
        </h3>
      </div>

      {/* Check-in input form */}
      <form onSubmit={handleSubmit} className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-2.5">
        {/* Status Tag Selector */}
        <div className="flex flex-wrap gap-1.5">
          {(['진행 중', '블로커 발생', '검토 대기'] as BlockerTag[]).map(tag => {
            const isActive = activeBlockerTag === tag;
            const activeColor =
              tag === '블로커 발생'
                ? 'bg-rose-600 text-white border-rose-600 shadow-xs'
                : tag === '검토 대기'
                ? 'bg-amber-500 text-white border-amber-500 shadow-xs'
                : 'bg-sky-600 text-white border-sky-600 shadow-xs';

            return (
              <button
                key={tag}
                type="button"
                onClick={() => setActiveBlockerTag(tag)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-all ${
                  isActive ? activeColor : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                }`}
              >
                {tag === '블로커 발생' ? '🚨 블로커 발생' : tag}
              </button>
            );
          })}
        </div>

        {/* Category & Mention selectors */}
        <div className="grid grid-cols-2 gap-2">
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            className="min-w-0 w-full px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
          >
            <option value="외부 의존성">원인: 외부 의존성</option>
            <option value="기술 이슈">원인: 기술 이슈</option>
            <option value="리소스 부족">원인: 리소스 부족</option>
            <option value="기획 변경">원인: 기획 변경</option>
            <option value="일정 조율">원인: 일정 조율</option>
          </select>

          <select
            value={mention}
            onChange={(e) => setMention(e.target.value)}
            className="min-w-0 w-full px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
          >
            {members.map(tm => (
              <option key={tm.name} value={tm.name}>
                멘션: @{tm.name}
              </option>
            ))}
            {members.length === 0 && <option value="팀원">멘션: @팀원</option>}
          </select>
        </div>

        <textarea
          rows={2}
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          placeholder="지연 사유나 필요한 지원 사항을 간략히 남겨주세요..."
          className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500 resize-none"
        />

        <div className="flex justify-end">
          <button
            type="submit"
            className="inline-flex items-center gap-1 px-3.5 py-1.5 rounded-xl text-xs font-semibold bg-slate-900 hover:bg-slate-800 text-white transition-colors"
          >
            <Send className="w-3 h-3" />
            체크인 등록
          </button>
        </div>
      </form>

      {/* Blockers and Messages Feed */}
      <div className="space-y-2.5">
        {milestone.blockers.length === 0 ? (
          <p className="text-xs text-slate-400 text-center py-4 bg-slate-50/50 rounded-xl border border-dashed border-slate-200">
            등록된 체크인 또는 블로커가 없습니다.
          </p>
        ) : (
          milestone.blockers.map(b => {
            const isBlocker = b.tag === '블로커 발생';
            const tagStyle = isBlocker
              ? b.resolved
                ? 'bg-emerald-100 text-emerald-700'
                : 'bg-rose-100 text-rose-700'
              : b.tag === '검토 대기'
              ? 'bg-amber-100 text-amber-800'
              : 'bg-sky-100 text-sky-700';

            return (
              <div
                key={b.id}
                className={`p-3.5 rounded-xl border space-y-2 ${
                  isBlocker && !b.resolved ? 'bg-rose-50/40 border-rose-200' : 'bg-white border-slate-200'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${tagStyle}`}>
                      {b.resolved && isBlocker ? '✓ 블로커 해결됨' : b.tag}
                    </span>
                    <span className="text-[10px] font-medium text-slate-500 bg-slate-100 px-1.5 py-0.5 rounded">
                      {b.category}
                    </span>
                    <span className="text-[11px] font-semibold text-indigo-600">@{b.mention}</span>
                  </div>
                  <span className="text-[10px] text-slate-400 shrink-0">{b.createdAt}</span>
                </div>

                <p className={`text-xs text-slate-700 leading-relaxed ${b.resolved ? 'line-through opacity-60' : ''}`}>
                  {b.message}
                </p>

                <div className="flex items-center justify-between pt-1">
                  <span className="text-[10px] text-slate-400">작성: {b.author}</span>
                  {isBlocker && !b.resolved && (
                    <button
                      type="button"
                      onClick={() => resolveBlocker(milestone.id, b.id)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-emerald-600 hover:bg-emerald-700 text-white transition-colors"
                    >
                      <CheckCircle className="w-3 h-3" />
                      해결 완료 처리
                    </button>
                  )}
                  {isBlocker && b.resolved && (
                    <button
                      type="button"
                      onClick={() => deleteBlocker(milestone.id, b.id)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold text-slate-500 hover:bg-rose-50 hover:text-rose-600 transition-colors"
                    >
                      <Trash2 className="w-3 h-3" />
                      삭제
                    </button>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
