import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  FileCode2,
  GitMerge,
  Server,
  ShieldAlert,
  ChevronDown,
  ChevronUp,
  CheckCircle2
} from 'lucide-react';
import { useMilestoneStore } from '../../store/useMilestoneStore';
import { buildDefaultMergeChoices, type MergeChoice } from '../../utils/ganttSyncDiff';
import { getGanttFileDisplayName } from '../../services/ganttFile';

const FIELD_LABELS: Record<string, string> = {
  title: '제목',
  startDate: '시작일',
  endDate: '종료일',
  status: '상태',
  stage: '칸반 단계',
  phase: '태스크 단계',
  owner: '담당자',
  owners: '복수 담당자',
  ganttOrder: '행 순서',
  boardRank: '칸반 순서',
  predecessors: '선행 작업',
  subtasks: '서브태스크',
  blockers: '블로커',
  briefing: '브리핑',
  planDocs: '계획 문서',
  category: '기능',
  githubIssueNumber: 'GitHub 이슈',
  linkedGitHubIssues: '연결 이슈'
};

function formatFieldNames(fields: string[]): string {
  return fields.map(f => FIELD_LABELS[f] || f).join(', ');
}

export const GanttConflictModal: React.FC = () => {
  const { ganttSyncConflict, resolveGanttConflict } = useMilestoneStore();
  const [showMerge, setShowMerge] = useState(false);
  const [choices, setChoices] = useState<Record<string, MergeChoice>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!ganttSyncConflict) {
      setShowMerge(false);
      setChoices({});
      setError(null);
      return;
    }
    setChoices(buildDefaultMergeChoices(ganttSyncConflict.analysis));
    setError(null);
  }, [ganttSyncConflict]);

  const mergeSummary = useMemo(() => {
    if (!ganttSyncConflict) return { keepFile: 0, keepServer: 0, keepBoth: 0, drop: 0 };
    let keepFile = 0;
    let keepServer = 0;
    let keepBoth = 0;
    let drop = 0;
    for (const item of ganttSyncConflict.analysis.items) {
      const c = choices[item.key] ?? 'file';
      if (c === 'file') keepFile += 1;
      else if (c === 'server') keepServer += 1;
      else if (c === 'both') keepBoth += 1;
      else drop += 1;
    }
    return { keepFile, keepServer, keepBoth, drop };
  }, [ganttSyncConflict, choices]);

  if (!ganttSyncConflict) return null;

  const { analysis, filePath, reason, baseline } = ganttSyncConflict;
  const fileName = getGanttFileDisplayName(filePath);

  const handleResolve = async (mode: 'use_file' | 'use_server' | 'merge') => {
    setBusy(true);
    setError(null);
    try {
      const res = await resolveGanttConflict(mode, mode === 'merge' ? choices : undefined);
      if (!res.ok) {
        setError(res.message);
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4">
      <div className="w-full max-w-3xl max-h-[90vh] bg-white rounded-2xl shadow-2xl border border-slate-200 flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-6 py-4 bg-amber-50 border-b border-amber-200 flex items-start gap-3">
          <div className="p-2 rounded-xl bg-amber-100 text-amber-700 shrink-0">
            <ShieldAlert className="w-5 h-5" />
          </div>
          <div className="min-w-0 flex-1">
            <h2 className="text-base font-bold text-slate-900">
              .gantt 파일과 서버 방의 내용이 다릅니다
            </h2>
            <p className="text-xs text-slate-700 mt-1">
              {reason === 'external_change'
                ? '외부(예: git pull)에서 연결된 .gantt 파일이 변경되었습니다. 데이터 유실을 막기 위해 자동 저장이 일시 중지되었습니다.'
                : '앱 연결 시 디스크의 .gantt 파일과 로컬/원격 서버 방의 일정이 다릅니다. 덮어쓰기 전에 사용할 버전을 선택해 주세요.'}
            </p>
            <p className="text-[11px] font-mono text-slate-500 mt-1 truncate" title={filePath}>
              파일: {fileName} ({filePath})
            </p>
            {baseline?.syncedAt && (
              <p className="text-[11px] text-slate-500">
                마지막 동기화: {new Date(baseline.syncedAt).toLocaleString()} (기준 마일스톤 {baseline.milestoneCount}개)
              </p>
            )}
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-6 py-4 space-y-4">
          {/* Summary cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="p-3.5 rounded-xl border border-indigo-200 bg-indigo-50/60">
              <div className="flex items-center gap-2 text-xs font-bold text-indigo-900">
                <FileCode2 className="w-4 h-4 text-indigo-600" />
                디스크 .gantt 파일
              </div>
              <div className="mt-1.5 text-lg font-bold text-indigo-950">
                마일스톤 {analysis.fileCount}개
              </div>
              <p className="text-[11px] text-indigo-800 mt-0.5">
                파일에만 있음 {analysis.onlyInFileCount}개 · 수정됨 {analysis.modifiedCount}개
              </p>
            </div>
            <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50">
              <div className="flex items-center gap-2 text-xs font-bold text-slate-800">
                <Server className="w-4 h-4 text-slate-600" />
                서버 방 데이터
              </div>
              <div className="mt-1.5 text-lg font-bold text-slate-900">
                마일스톤 {analysis.serverCount}개
              </div>
              <p className="text-[11px] text-slate-600 mt-0.5">
                서버에만 있음 {analysis.onlyInServerCount}개 · 수정됨 {analysis.modifiedCount}개
              </p>
            </div>
          </div>

          {analysis.duplicatePairs.length > 0 && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 flex items-start gap-2.5 text-xs text-rose-900">
              <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <div>
                <p className="font-bold">
                  ID가 변경된 중복 의심 마일스톤 {analysis.duplicatePairs.length}쌍이 감지되었습니다
                </p>
                <ul className="mt-1 space-y-0.5 text-[11px] text-rose-800">
                  {analysis.duplicatePairs.map(pair => (
                    <li key={pair.pairKey}>
                      • 파일 <span className="font-mono font-semibold">[{pair.fileMilestone.id}]</span> ↔ 서버{' '}
                      <span className="font-mono font-semibold">[{pair.serverMilestone.id}]</span> ({pair.reasonLabel})
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          )}

          {analysis.metaChangedFields.length > 0 && (
            <div className="text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2">
              프로젝트 메타 변경: <span className="font-semibold">{analysis.metaChangedFields.join(', ')}</span>
            </div>
          )}

          {/* Merge comparison toggle */}
          <div className="border border-slate-200 rounded-xl overflow-hidden">
            <button
              type="button"
              onClick={() => setShowMerge(prev => !prev)}
              className="w-full px-4 py-2.5 bg-slate-50 hover:bg-slate-100 flex items-center justify-between text-xs font-bold text-slate-800 cursor-pointer"
            >
              <span className="inline-flex items-center gap-2">
                <GitMerge className="w-4 h-4 text-indigo-600" />
                항목별 비교 후 병합 ({analysis.items.length}개 차이 항목)
              </span>
              {showMerge ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
            </button>

            {showMerge && (
              <div className="divide-y divide-slate-200 max-h-72 overflow-y-auto">
                {analysis.items.map(item => {
                  const choice = choices[item.key] ?? 'file';
                  const setChoice = (next: MergeChoice) =>
                    setChoices(prev => ({ ...prev, [item.key]: next }));

                  return (
                    <div key={item.key} className="p-3 text-xs space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="min-w-0">
                          {item.kind === 'duplicate_rename' && item.duplicatePair && (
                            <span className="inline-block px-1.5 py-0.5 mr-1.5 rounded bg-rose-100 text-rose-700 font-semibold text-[10px]">
                              ID 변경 중복
                            </span>
                          )}
                          {item.kind === 'only_in_file' && (
                            <span className="inline-block px-1.5 py-0.5 mr-1.5 rounded bg-indigo-100 text-indigo-700 font-semibold text-[10px]">
                              파일에만 있음
                            </span>
                          )}
                          {item.kind === 'only_in_server' && (
                            <span className="inline-block px-1.5 py-0.5 mr-1.5 rounded bg-amber-100 text-amber-800 font-semibold text-[10px]">
                              서버에만 있음
                            </span>
                          )}
                          {item.kind === 'modified' && (
                            <span className="inline-block px-1.5 py-0.5 mr-1.5 rounded bg-slate-200 text-slate-700 font-semibold text-[10px]">
                              내용 차이
                            </span>
                          )}
                          <span className="font-mono font-bold text-slate-800">
                            {item.fileMilestone?.id || item.serverMilestone?.id}
                          </span>{' '}
                          <span className="font-medium text-slate-900">
                            {item.fileMilestone?.title || item.serverMilestone?.title}
                          </span>
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          {item.kind === 'only_in_file' && (
                            <>
                              <button
                                type="button"
                                onClick={() => setChoice('file')}
                                className={`px-2 py-1 rounded-lg font-semibold cursor-pointer ${
                                  choice === 'file' ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-600'
                                }`}
                              >
                                포함
                              </button>
                              <button
                                type="button"
                                onClick={() => setChoice('drop')}
                                className={`px-2 py-1 rounded-lg font-semibold cursor-pointer ${
                                  choice === 'drop' ? 'bg-slate-700 text-white' : 'bg-slate-100 text-slate-600'
                                }`}
                              >
                                제외
                              </button>
                            </>
                          )}
                          {item.kind === 'only_in_server' && (
                            <>
                              <button
                                type="button"
                                onClick={() => setChoice('server')}
                                className={`px-2 py-1 rounded-lg font-semibold cursor-pointer ${
                                  choice === 'server' ? 'bg-amber-600 text-white' : 'bg-slate-100 text-slate-600'
                                }`}
                              >
                                서버 포함
                              </button>
                              <button
                                type="button"
                                onClick={() => setChoice('drop')}
                                className={`px-2 py-1 rounded-lg font-semibold cursor-pointer ${
                                  choice === 'drop' ? 'bg-slate-700 text-white' : 'bg-slate-100 text-slate-600'
                                }`}
                              >
                                제외
                              </button>
                            </>
                          )}
                          {(item.kind === 'modified' || item.kind === 'duplicate_rename') && (
                            <>
                              <button
                                type="button"
                                onClick={() => setChoice('file')}
                                className={`px-2 py-1 rounded-lg font-semibold cursor-pointer ${
                                  choice === 'file' ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-600'
                                }`}
                              >
                                파일
                              </button>
                              <button
                                type="button"
                                onClick={() => setChoice('server')}
                                className={`px-2 py-1 rounded-lg font-semibold cursor-pointer ${
                                  choice === 'server' ? 'bg-amber-600 text-white' : 'bg-slate-100 text-slate-600'
                                }`}
                              >
                                서버
                              </button>
                              {item.kind === 'duplicate_rename' && (
                                <button
                                  type="button"
                                  onClick={() => setChoice('both')}
                                  className={`px-2 py-1 rounded-lg font-semibold cursor-pointer ${
                                    choice === 'both' ? 'bg-slate-700 text-white' : 'bg-slate-100 text-slate-600'
                                  }`}
                                >
                                  둘 다 유지
                                </button>
                              )}
                            </>
                          )}
                        </div>
                      </div>

                      {item.changedFields.length > 0 && (
                        <div className="text-[11px] text-slate-600">
                          다른 필드: <span className="font-medium">{formatFieldNames(item.changedFields)}</span>
                        </div>
                      )}
                      {item.fileMilestone && item.serverMilestone && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
                          <div className="p-2 rounded-lg bg-indigo-50/70 text-indigo-950">
                            <span className="font-semibold">파일 [{item.fileMilestone.id}]:</span>{' '}
                            {item.fileMilestone.startDate} ~ {item.fileMilestone.endDate} · 순서{' '}
                            {item.fileMilestone.ganttOrder ?? '-'}
                          </div>
                          <div className="p-2 rounded-lg bg-slate-100 text-slate-800">
                            <span className="font-semibold">서버 [{item.serverMilestone.id}]:</span>{' '}
                            {item.serverMilestone.startDate} ~ {item.serverMilestone.endDate} · 순서{' '}
                            {item.serverMilestone.ganttOrder ?? '-'}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {error && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700 font-medium">
              {error}
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="px-6 py-4 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2">
          <p className="text-[11px] text-slate-500">
            .gantt 파일을 덮어쓰기 전 기존 파일은 앱 데이터 백업 폴더에 자동 백업됩니다.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            {showMerge && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleResolve('merge')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-50 cursor-pointer"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                선택 병합 적용 (파일 {mergeSummary.keepFile} · 서버 {mergeSummary.keepServer})
              </button>
            )}
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleResolve('use_server')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold bg-white border border-slate-300 text-slate-700 hover:bg-slate-100 disabled:opacity-50 cursor-pointer"
            >
              <Server className="w-3.5 h-3.5" />
              서버 사용 (백업 후 파일 덮어쓰기)
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleResolve('use_file')}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold bg-indigo-600 text-white hover:bg-indigo-700 disabled:opacity-50 cursor-pointer"
            >
              <FileCode2 className="w-3.5 h-3.5" />
              {busy ? '적용 중...' : '파일 사용 (서버 방 교체)'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
