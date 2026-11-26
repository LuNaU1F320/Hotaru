import React, { useEffect, useState, useSyncExternalStore } from 'react';
import { isTauri } from '@tauri-apps/api/core';
import { useMilestoneStore } from '../../store/useMilestoneStore';
import { yPlanDocsMap } from '../../crdt/ydoc';
import { Milestone, PlanDocLink } from '../../types/milestone';
import {
  PLAN_SNAPSHOT_MAX_CHARS,
  buildGitHubPlanUrl,
  getPlanDocLinks,
  getPlanRepoRoot,
  getPlanSnapshotKey,
  readPlanMarkdown,
  setPlanRepoRoot,
  summarizePlanMarkdown,
  toRepoRelativePath
} from '../../services/planDocs';
import { openExternalUrl } from '../../utils/externalLink';
import { PlanMarkdownView } from './PlanMarkdownView';
import { BookOpen, ChevronRight, ExternalLink, FolderOpen, Plus, RefreshCw, Unlink } from 'lucide-react';

function subscribePlanDocs(callback: () => void) {
  yPlanDocsMap.observe(callback);
  return () => yPlanDocsMap.unobserve(callback);
}

function formatTime(iso: string): string {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

interface PlanDocItemProps {
  milestoneId: string;
  link: PlanDocLink;
  repoRoot: string | null;
  defaultOpen: boolean;
}

const PlanDocItem: React.FC<PlanDocItemProps> = ({ milestoneId, link, repoRoot, defaultOpen }) => {
  const { integrationSettings, unlinkPlanDoc, setPlanDocShareBody, refreshPlanDocs } = useMilestoneStore();
  const desktop = isTauri();
  const [open, setOpen] = useState(defaultOpen);
  const [localBody, setLocalBody] = useState<string | null>(null);

  const snapshotKey = getPlanSnapshotKey(milestoneId, link.path);
  const snapshot = useSyncExternalStore(subscribePlanDocs, () => yPlanDocsMap.get(snapshotKey));

  // Reload the local copy whenever the shared summary moves or the root changes.
  useEffect(() => {
    setLocalBody(null);
    if (!desktop || !repoRoot) return;
    let cancelled = false;
    readPlanMarkdown(repoRoot, link.path)
      .then(file => {
        if (!cancelled) setLocalBody(file.content);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [desktop, link.path, link.contentHash, repoRoot]);

  const localHash = localBody !== null ? summarizePlanMarkdown(localBody).contentHash : null;
  const body = localBody ?? snapshot?.body ?? null;
  const githubUrl = integrationSettings.github.repo
    ? buildGitHubPlanUrl(integrationSettings.github.repo, link.path)
    : null;

  let sourceNote = '';
  if (localBody !== null) {
    if (link.shareBody && localBody.length > PLAN_SNAPSHOT_MAX_CHARS) sourceNote = '용량 초과로 요약만 공유';
    else if (snapshot && snapshot.contentHash !== localHash) sourceNote = '공유본과 다른 로컬 변경';
    else if (!link.shareBody) sourceNote = '로컬 전용';
  } else if (snapshot) {
    sourceNote = `${snapshot.publishedBy} · ${formatTime(snapshot.publishedAt)} 기준 공유본`;
  } else {
    sourceNote = '로컬 파일 없음';
  }

  return (
    <div className="rounded-xl border border-slate-200 bg-white">
      <div className="flex items-center gap-1.5 px-2 py-1.5">
        <button
          type="button"
          onClick={() => setOpen(v => !v)}
          className="min-w-0 flex-1 flex items-center gap-1.5 text-left"
          title={link.path}
        >
          <ChevronRight
            className={`w-3.5 h-3.5 shrink-0 text-slate-400 transition-transform ${open ? 'rotate-90' : ''}`}
          />
          <span className="truncate text-xs font-semibold text-slate-800">{link.title || link.path}</span>
        </button>
        {link.totalCount > 0 && (
          <span className="shrink-0 text-[11px] font-bold text-emerald-600">
            {link.checkedCount}/{link.totalCount}
          </span>
        )}
        {githubUrl && (
          <button
            type="button"
            onClick={() => openExternalUrl(githubUrl)}
            className="p-1 text-slate-400 hover:text-indigo-600"
            title="GitHub에서 열기"
          >
            <ExternalLink className="w-3 h-3" />
          </button>
        )}
        {desktop && repoRoot && (
          <button
            type="button"
            onClick={() => void refreshPlanDocs([milestoneId])}
            className="p-1 text-slate-400 hover:text-indigo-600"
            title="다시 읽기"
          >
            <RefreshCw className="w-3 h-3" />
          </button>
        )}
        <button
          type="button"
          onClick={() => unlinkPlanDoc(milestoneId, link.path)}
          className="p-1 text-slate-400 hover:text-rose-600"
          title="연결 해제"
        >
          <Unlink className="w-3 h-3" />
        </button>
      </div>

      {open && (
        <div className="px-3 pb-3 space-y-2 border-t border-slate-100 pt-2">
          <div className="flex items-center justify-between gap-2 text-[10px] text-slate-500">
            <span className="truncate" title={link.path}>
              {link.path}
              {sourceNote && ` · ${sourceNote}`}
            </span>
            <label className="shrink-0 inline-flex items-center gap-1 font-semibold">
              <input
                type="checkbox"
                checked={link.shareBody}
                onChange={e => setPlanDocShareBody(milestoneId, link.path, e.target.checked)}
                className="accent-indigo-600"
              />
              팀에 본문 공유
            </label>
          </div>
          {body !== null && (
            <div className="max-h-96 overflow-auto px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg">
              <PlanMarkdownView body={body} />
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export const PlanDocSection: React.FC<{ milestone: Milestone }> = ({ milestone }) => {
  const { currentProject, linkPlanDocs, refreshPlanDocs } = useMilestoneStore();
  const desktop = isTauri();
  const links = getPlanDocLinks(milestone);
  const projectId = currentProject?.id || '';

  const [repoRoot, setRepoRootState] = useState<string | null>(() => getPlanRepoRoot(projectId));
  const [message, setMessage] = useState('');

  useEffect(() => {
    setRepoRootState(getPlanRepoRoot(projectId));
  }, [projectId]);

  useEffect(() => {
    if (links.length > 0) void refreshPlanDocs([milestone.id]);
  }, [milestone.id]);

  const pickRepoRoot = async (): Promise<string | null> => {
    const { open } = await import('@tauri-apps/plugin-dialog');
    const selected = await open({ directory: true, multiple: false, title: '저장소 폴더 선택' });
    if (typeof selected !== 'string') return null;
    setPlanRepoRoot(projectId, selected);
    setRepoRootState(selected);
    void refreshPlanDocs();
    return selected;
  };

  const pickPlanFiles = async () => {
    setMessage('');
    const root = repoRoot || (await pickRepoRoot());
    if (!root) return;
    const { open } = await import('@tauri-apps/plugin-dialog');
    const selected = await open({
      multiple: true,
      defaultPath: root,
      title: '계획 md 선택',
      filters: [{ name: 'Markdown', extensions: ['md', 'markdown'] }]
    });
    const files = Array.isArray(selected) ? selected : typeof selected === 'string' ? [selected] : [];
    if (files.length === 0) return;

    const relativePaths = files.map(f => toRepoRelativePath(root, f));
    const inside = relativePaths.filter((p): p is string => p !== null);
    const outsideCount = relativePaths.length - inside.length;
    const result = inside.length > 0 ? await linkPlanDocs(milestone.id, inside) : null;

    const problems = [
      outsideCount > 0 ? `저장소 폴더 밖의 파일 ${outsideCount}개는 제외했습니다.` : '',
      result && !result.success ? result.message : ''
    ].filter(Boolean);
    setMessage(problems.join('\n'));
  };

  const checkedTotal = links.reduce((sum, l) => sum + l.checkedCount, 0);
  const taskTotal = links.reduce((sum, l) => sum + l.totalCount, 0);

  return (
    <div className="space-y-3 pt-3 border-t border-slate-100">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-xs font-bold text-slate-800 uppercase tracking-wider flex items-center gap-1.5">
          <BookOpen className="w-3.5 h-3.5 text-indigo-500" />
          계획 문서
          {taskTotal > 0 && (
            <span className="normal-case tracking-normal text-[11px] font-bold text-emerald-600">
              {checkedTotal}/{taskTotal}
            </span>
          )}
        </h3>
        {desktop && (
          <button
            type="button"
            onClick={() => void pickRepoRoot()}
            title={repoRoot || '저장소 폴더 지정'}
            className="inline-flex items-center gap-1 max-w-[220px] px-2 py-1 rounded-lg text-[10px] font-semibold text-slate-500 hover:text-indigo-600 hover:bg-slate-100"
          >
            <FolderOpen className="w-3 h-3 shrink-0" />
            <span className="truncate">{repoRoot || '저장소 폴더 지정'}</span>
          </button>
        )}
      </div>

      {links.length > 0 && (
        <div className="space-y-2">
          {links.map(link => (
            <PlanDocItem
              key={link.path}
              milestoneId={milestone.id}
              link={link}
              repoRoot={repoRoot}
              defaultOpen={links.length === 1}
            />
          ))}
        </div>
      )}

      {desktop && (
        <button
          type="button"
          onClick={() => void pickPlanFiles()}
          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-bold bg-white hover:bg-slate-100 text-slate-700 border border-slate-200"
        >
          <Plus className="w-3 h-3" />
          md 추가
        </button>
      )}

      {message && <p className="whitespace-pre-line text-[11px] text-rose-600">{message}</p>}
    </div>
  );
};
