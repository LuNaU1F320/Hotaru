import React, { useState } from 'react';
import { useMilestoneStore } from '../../store/useMilestoneStore';
import { Milestone } from '../../types/milestone';
import { openExternalUrl } from '../../utils/externalLink';
import { cleanGitHubRepo } from '../../integrations/githubClient';
import { CircleDot, CircleCheck, ExternalLink, Plus, RefreshCw, X } from 'lucide-react';

interface LinkedIssuesSectionProps {
  milestone: Milestone;
}

export const LinkedIssuesSection: React.FC<LinkedIssuesSectionProps> = ({ milestone }) => {
  const { integrationSettings, linkGitHubIssue, unlinkGitHubIssue, refreshLinkedGitHubIssues } = useMilestoneStore();
  const [issueRef, setIssueRef] = useState('');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const linked = milestone.linkedGitHubIssues || [];
  if (!integrationSettings.github.enabled && linked.length === 0) return null;

  const syncedRepo = cleanGitHubRepo(integrationSettings.github.repo || '').toLowerCase();

  const run = async (action: () => Promise<{ success: boolean; message: string }>, clearInput = false) => {
    setBusy(true);
    setFeedback(null);
    const res = await action();
    setBusy(false);
    setFeedback({ ok: res.success, text: res.message });
    if (res.success && clearInput) setIssueRef('');
  };

  const handleAdd = () => {
    if (!issueRef.trim() || busy) return;
    void run(() => linkGitHubIssue(milestone.id, issueRef), true);
  };

  return (
    <div className="space-y-2.5 pt-3 border-t border-slate-100">
      <div className="flex items-center justify-between">
        <h3 className="text-xs font-bold text-slate-800 uppercase tracking-wider flex items-center gap-1.5">
          <CircleDot className="w-3.5 h-3.5 text-indigo-500" />
          연결된 GitHub 이슈
        </h3>
        {linked.length > 0 && (
          <button
            type="button"
            onClick={() => void run(() => refreshLinkedGitHubIssues(milestone.id))}
            disabled={busy}
            className="text-slate-400 hover:text-indigo-600 disabled:opacity-50"
            title="이슈 상태 새로고침"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${busy ? 'animate-spin' : ''}`} />
          </button>
        )}
      </div>

      {linked.length === 0 ? (
        <span className="text-xs text-slate-400 py-1 block">연결된 이슈가 없습니다.</span>
      ) : (
        <ul className="space-y-1.5">
          {linked.map(issue => {
            const showRepo = issue.repo.toLowerCase() !== syncedRepo;
            return (
              <li
                key={`${issue.repo}#${issue.number}`}
                className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-white border border-slate-200 min-w-0"
              >
                {issue.state === 'closed' ? (
                  <CircleCheck className="w-3.5 h-3.5 text-violet-500 shrink-0" />
                ) : (
                  <CircleDot className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                )}
                <button
                  type="button"
                  onClick={() => openExternalUrl(issue.url)}
                  className="flex-1 min-w-0 inline-flex items-center gap-1.5 text-xs text-left text-slate-800 hover:text-indigo-600"
                  title={issue.url}
                >
                  <span className="font-semibold text-slate-500 shrink-0">
                    {showRepo ? `${issue.repo}#${issue.number}` : `#${issue.number}`}
                  </span>
                  <span className="truncate">{issue.title}</span>
                  <ExternalLink className="w-2.5 h-2.5 text-slate-400 shrink-0" />
                </button>
                <button
                  type="button"
                  onClick={() => unlinkGitHubIssue(milestone.id, issue.repo, issue.number)}
                  className="text-slate-400 hover:text-rose-600 shrink-0"
                  title="연결 해제"
                >
                  <X className="w-3 h-3" />
                </button>
              </li>
            );
          })}
        </ul>
      )}

      <div className="flex gap-2 min-w-0">
        <input
          value={issueRef}
          onChange={(e) => setIssueRef(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing) handleAdd();
          }}
          placeholder="#12, owner/repo#12 또는 이슈 URL"
          className="min-w-0 flex-1 px-3 py-1.5 text-xs text-slate-700 bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
        />
        <button
          type="button"
          onClick={handleAdd}
          disabled={!issueRef.trim() || busy}
          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-semibold bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white transition-colors shrink-0"
        >
          <Plus className="w-3.5 h-3.5" />
          이슈 연결
        </button>
      </div>

      {feedback && (
        <p className={`text-[11px] ${feedback.ok ? 'text-emerald-600' : 'text-rose-600'}`}>{feedback.text}</p>
      )}
    </div>
  );
};
