import {
  Milestone,
  Subtask,
  MilestoneStatus,
  SyncConflictPolicy,
  GitHubSyncPreviewItem,
  GitHubSyncPreviewResult,
  LinkedGitHubIssue
} from '../types/milestone';
import { universalFetch } from './httpClient';
import { getTodayStr, addDays } from '../engine/dateUtils';
import {
  computeMilestoneSyncHash,
  createBaseSnapshot,
  extractBriefingFromMarkdown,
  formatGitHubIssueBody,
  parseHotaruMeta
} from './briefingFormatter';
import { mergeFieldsThreeWay } from './threeWayMerge';
import { buildOwnersFields, getMilestoneOwners, normalizeOwnerList } from '../utils/milestoneOwners';

export interface GitHubIssue {
  id: number;
  number: number;
  title: string;
  state: 'open' | 'closed';
  html_url: string;
  body: string | null;
  created_at: string;
  updated_at?: string;
  closed_at: string | null;
  assignee?: { login: string } | null;
  assignees?: Array<{ login: string }>;
  milestone?: {
    id: number;
    title: string;
    due_on: string | null;
    state: string;
  } | null;
  labels: Array<{ name: string; color: string }>;
}

export interface GitHubTestResult {
  success: boolean;
  repoFullName?: string;
  openIssuesCount?: number;
  authenticatedUser?: { login: string; name?: string } | null;
  error?: string;
}

export interface GitHubSyncResult {
  mergedMilestones: Milestone[];
  importedCount: number;
  updatedCount: number;
  pushedCount: number;
  conflictsCount: number;
}

export function cleanGitHubRepo(repo: string): string {
  const stripped = repo
    .trim()
    .replace(/^(?:https?:\/\/)?(?:www\.)?github\.com\//i, '')
    .replace(/\.git$/i, '')
    .replace(/^\/+|\/+$/g, '');
  const parts = stripped.split('/').filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0]}/${parts[1]}`;
  }
  return stripped;
}

function formatGitHubHttpError(status: number, rawError: string | undefined, cleanRepo: string, hasToken: boolean): string {
  if (status === 404) {
    return hasToken
      ? `저장소(${cleanRepo})를 찾을 수 없거나 토큰에 접근 권한이 없습니다. (404) — Classic PAT(repo 권한) 또는 Fine-grained PAT(대상 저장소 선택 + Metadata/Issues 권한)을 확인하세요.`
      : `저장소(${cleanRepo})를 찾을 수 없습니다. (404) — 비공개(Private) 저장소인 경우 GitHub Personal Access Token(PAT)을 입력해주세요.`;
  }
  if (status === 401) {
    return 'GitHub 토큰 인증에 실패했습니다. (401) — 토큰이 만료되었거나 잘못 입력되었는지 확인해주세요.';
  }
  if (status === 403) {
    return rawError && rawError.toLowerCase().includes('rate limit')
      ? 'GitHub API 요청 한도를 초과했습니다. (403) — PAT를 입력하면 한도가 크게 늘어납니다.'
      : `GitHub API 접근 권한이 부족합니다. (403: ${rawError || 'Forbidden'})`;
  }
  return rawError || `GitHub 연결 실패 (HTTP ${status})`;
}

function buildGitHubHeaders(token: string, jsonContent = false): Record<string, string> {
  const headers: Record<string, string> = {
    Accept: 'application/vnd.github.v3+json',
    'User-Agent': 'Hotaru'
  };
  if (jsonContent) {
    headers['Content-Type'] = 'application/json';
  }
  if (token.trim()) {
    headers.Authorization = `Bearer ${token.trim()}`;
  }
  return headers;
}

export async function fetchAuthenticatedGitHubUser(
  token: string
): Promise<{ login: string; name?: string } | null> {
  if (!token.trim()) return null;
  try {
    const res = await universalFetch<{ login?: string; name?: string }>(
      'https://api.github.com/user',
      { headers: buildGitHubHeaders(token) }
    );
    if (res.ok && res.data?.login) {
      return { login: res.data.login, name: res.data.name || undefined };
    }
  } catch {}
  return null;
}

export async function fetchRepoAssignees(
  token: string,
  repo: string
): Promise<string[]> {
  if (!token.trim()) return [];
  const cleanRepo = cleanGitHubRepo(repo);
  try {
    const res = await universalFetch<Array<{ login?: string }>>(
      `https://api.github.com/repos/${cleanRepo}/assignees?per_page=100`,
      { headers: buildGitHubHeaders(token) }
    );
    if (res.ok && Array.isArray(res.data)) {
      return res.data.map(u => u.login).filter((x): x is string => Boolean(x));
    }
  } catch {}
  return [];
}

export function resolveGitHubAssigneeLogins(
  milestone: Milestone,
  repoAssignees: string[],
  authenticatedLogin?: string | null
): string[] {
  const lowerMap = new Map(repoAssignees.map(l => [l.toLowerCase(), l]));
  const matched: string[] = [];
  const pushUnique = (login: string | undefined) => {
    if (login && !matched.includes(login)) matched.push(login);
  };

  for (const owner of getMilestoneOwners(milestone)) {
    const resolved = lowerMap.get(owner.trim().toLowerCase());
    if (resolved) pushUnique(resolved);
  }

  const explicit = (milestone.githubAssignee || '').trim();
  if (explicit) {
    const resolvedExplicit =
      lowerMap.get(explicit.toLowerCase()) || (repoAssignees.length === 0 ? explicit : undefined);
    if (resolvedExplicit) pushUnique(resolvedExplicit);
    return matched;
  }

  if (matched.length > 0) return matched;
  if (authenticatedLogin) {
    return [lowerMap.get(authenticatedLogin.toLowerCase()) || authenticatedLogin];
  }
  return [];
}

export function resolveGitHubAssigneeLogin(
  milestone: Milestone,
  repoAssignees: string[],
  authenticatedLogin?: string | null
): string | undefined {
  return resolveGitHubAssigneeLogins(milestone, repoAssignees, authenticatedLogin)[0];
}

/**
 * Validate GitHub token & repository access
 */
export async function testGitHubConnection(
  token: string,
  repo: string
): Promise<GitHubTestResult> {
  const cleanRepo = cleanGitHubRepo(repo);
  if (!cleanRepo || !cleanRepo.includes('/')) {
    return {
      success: false,
      error: '저장소 형식이 올바르지 않습니다. owner/repo 또는 https://github.com/owner/repo 형식으로 입력해주세요.'
    };
  }
  const [res, authUser] = await Promise.all([
    universalFetch(`https://api.github.com/repos/${cleanRepo}`, {
      headers: buildGitHubHeaders(token)
    }),
    fetchAuthenticatedGitHubUser(token)
  ]);

  if (!res.ok) {
    return {
      success: false,
      error: formatGitHubHttpError(res.status, res.error, cleanRepo, Boolean(token.trim()))
    };
  }

  return {
    success: true,
    repoFullName: res.data.full_name,
    openIssuesCount: res.data.open_issues_count,
    authenticatedUser: authUser
  };
}

/**
 * Fetch issues from repository (filters out Pull Requests)
 */
export async function fetchGitHubIssues(
  token: string,
  repo: string,
  state: 'open' | 'closed' | 'all' = 'all'
): Promise<GitHubIssue[]> {
  const cleanRepo = cleanGitHubRepo(repo);
  const res = await universalFetch<GitHubIssue[]>(
    `https://api.github.com/repos/${cleanRepo}/issues?state=${state}&per_page=100`,
    { headers: buildGitHubHeaders(token) }
  );

  if (!res.ok || !Array.isArray(res.data)) {
    throw new Error(formatGitHubHttpError(res.status, res.error, cleanRepo, Boolean(token.trim())));
  }

  return res.data.filter((item: any) => !item.pull_request);
}

/**
 * Accepts "12", "#12", "owner/repo#12" or an issue URL. A bare number uses defaultRepo.
 */
export function parseGitHubIssueRef(
  input: string,
  defaultRepo: string
): { repo: string; number: number } | null {
  const text = input.trim();
  const urlMatch = text.match(/github\.com\/([^/\s]+)\/([^/\s]+)\/(?:issues|pull)\/(\d+)/i);
  if (urlMatch) {
    return { repo: `${urlMatch[1]}/${urlMatch[2].replace(/\.git$/i, '')}`, number: Number(urlMatch[3]) };
  }
  const refMatch = text.match(/^([\w.-]+\/[\w.-]+)#(\d+)$/);
  if (refMatch) {
    return { repo: refMatch[1], number: Number(refMatch[2]) };
  }
  const numberMatch = text.match(/^#?(\d+)$/);
  const repo = cleanGitHubRepo(defaultRepo || '');
  if (numberMatch && repo.includes('/')) {
    return { repo, number: Number(numberMatch[1]) };
  }
  return null;
}

/**
 * Reads one issue for linking. Pull requests are refused: only issues can be linked.
 */
export async function fetchLinkedGitHubIssue(
  token: string,
  repo: string,
  issueNumber: number
): Promise<Omit<LinkedGitHubIssue, 'linkedAt' | 'linkedBy'>> {
  const cleanRepo = cleanGitHubRepo(repo);
  const res = await universalFetch<GitHubIssue & { pull_request?: unknown }>(
    `https://api.github.com/repos/${cleanRepo}/issues/${issueNumber}`,
    { headers: buildGitHubHeaders(token) }
  );
  if (!res.ok || !res.data) {
    if (res.status === 404) {
      throw new Error(`${cleanRepo}#${issueNumber} 이슈를 찾을 수 없거나 접근 권한이 없습니다.`);
    }
    throw new Error(formatGitHubHttpError(res.status, res.error, cleanRepo, Boolean(token.trim())));
  }
  if (res.data.pull_request) {
    throw new Error(`${cleanRepo}#${issueNumber}은 Pull Request입니다. 이슈만 연결할 수 있습니다.`);
  }
  return {
    repo: cleanRepo,
    number: res.data.number,
    url: res.data.html_url,
    title: res.data.title,
    state: res.data.state === 'closed' ? 'closed' : 'open',
    refreshedAt: new Date().toISOString()
  };
}

/**
 * Convert markdown checklists into Subtasks
 */
export function parseSubtasksFromBody(body: string | null): Subtask[] {
  if (!body) return [];
  const lines = body.split('\n');
  const subtasks: Subtask[] = [];
  let count = 1;

  for (const line of lines) {
    const match = line.match(/^[-*]\s+\[([ xX])\]\s+(.+)$/);
    if (match) {
      subtasks.push({
        id: `st-gh-${count++}`,
        title: match[2].trim(),
        done: match[1].toLowerCase() === 'x'
      });
    }
  }

  return subtasks;
}

const BLOCKER_LABEL = 'blocker';

function hasActiveBlocker(milestone: Milestone): boolean {
  return milestone.blockers.some(b => !b.resolved && b.tag === '블로커 발생');
}

/** Labels attached only when Hotaru creates an issue; status lives in the hotaru-meta block. */
function buildNewIssueLabels(milestone: Milestone): string[] {
  const labels = ['milestone', milestone.isDiamond ? 'release' : 'task'];
  if (hasActiveBlocker(milestone)) {
    labels.push(BLOCKER_LABEL);
  }
  return labels;
}

/**
 * Updates leave the issue's other labels alone: only the blocker label is added or removed.
 * Best effort, so a label failure does not fail the issue update itself.
 */
async function syncBlockerLabel(
  cleanRepo: string,
  headers: Record<string, string>,
  issueNumber: number,
  milestone: Milestone,
  currentLabels: Array<{ name: string }> = []
): Promise<void> {
  const wantsLabel = hasActiveBlocker(milestone);
  const hasLabel = currentLabels.some(l => l.name.toLowerCase() === BLOCKER_LABEL);
  if (wantsLabel === hasLabel) return;
  const labelsUrl = `https://api.github.com/repos/${cleanRepo}/issues/${issueNumber}/labels`;
  await (wantsLabel
    ? universalFetch(labelsUrl, { method: 'POST', headers, body: JSON.stringify({ labels: [BLOCKER_LABEL] }) })
    : universalFetch(`${labelsUrl}/${BLOCKER_LABEL}`, { method: 'DELETE', headers }));
}

function deriveGitHubIssueState(milestone: Milestone): 'open' | 'closed' {
  const hasSubtasks = milestone.subtasks.length > 0;
  const allDone = hasSubtasks && milestone.subtasks.every(s => s.done);
  if (allDone && milestone.status === 'on_track' && !hasActiveBlocker(milestone)) {
    return 'closed';
  }
  return 'open';
}

function resolveStatusFromIssue(
  issue: GitHubIssue,
  metaStatus?: MilestoneStatus
): MilestoneStatus {
  if (metaStatus) return metaStatus;
  if (issue.state === 'closed') return 'on_track';
  const labelNames = (issue.labels || []).map(l => l.name.toLowerCase());
  if (
    labelNames.some(
      n => n.includes('blocker') || n.includes('blocked') || n === 'horizon:delayed'
    )
  ) {
    return 'delayed';
  }
  if (labelNames.some(n => n === 'horizon:at-risk' || n.includes('risk'))) {
    return 'at_risk';
  }
  return 'on_track';
}

/**
 * Push or export a local milestone to GitHub as an Issue
 */
export async function pushMilestoneToGitHub(
  token: string,
  repo: string,
  milestone: Milestone,
  allMilestones: Milestone[] = [],
  assigneeLogin?: string | string[]
): Promise<{
  issueNumber: number;
  issueUrl: string;
  updatedAt?: string;
  syncedHash: string;
  assigneeLogin?: string;
}> {
  const cleanRepo = cleanGitHubRepo(repo);
  const headers = buildGitHubHeaders(token, true);
  let resolvedAssignees: string[] = Array.isArray(assigneeLogin)
    ? assigneeLogin.filter(Boolean)
    : assigneeLogin
      ? [assigneeLogin]
      : [];
  if (assigneeLogin === undefined && token.trim()) {
    const [authUser, repoAssignees] = await Promise.all([
      fetchAuthenticatedGitHubUser(token),
      fetchRepoAssignees(token, cleanRepo)
    ]);
    resolvedAssignees = resolveGitHubAssigneeLogins(milestone, repoAssignees, authUser?.login);
  }
  const body = formatGitHubIssueBody(milestone, allMilestones, resolvedAssignees);
  const state = deriveGitHubIssueState(milestone);
  const assigneesPayload = resolvedAssignees.length > 0 ? { assignees: resolvedAssignees } : {};

  if (milestone.githubIssueNumber) {
    const res = await universalFetch(
      `https://api.github.com/repos/${cleanRepo}/issues/${milestone.githubIssueNumber}`,
      {
        method: 'PATCH',
        headers,
        body: JSON.stringify({
          title: milestone.title,
          body,
          state,
          ...assigneesPayload
        })
      }
    );

    if (res.ok) {
      await syncBlockerLabel(cleanRepo, headers, res.data.number, milestone, res.data.labels);
      return {
        issueNumber: res.data.number,
        issueUrl: res.data.html_url,
        updatedAt: res.data.updated_at,
        syncedHash: computeMilestoneSyncHash(milestone),
        assigneeLogin: res.data.assignee?.login || res.data.assignees?.[0]?.login || resolvedAssignees[0]
      };
    }

    if (res.status !== 404 && res.status !== 410) {
      throw new Error(res.error || 'GitHub 이슈 업데이트에 실패했습니다.');
    }
  }

  const res = await universalFetch(
    `https://api.github.com/repos/${cleanRepo}/issues`,
    {
      method: 'POST',
      headers,
      body: JSON.stringify({
        title: milestone.title,
        body,
        labels: buildNewIssueLabels(milestone),
        ...assigneesPayload
      })
    }
  );

  if (!res.ok) {
    throw new Error(res.error || 'GitHub 이슈 생성에 실패했습니다.');
  }

  if (state === 'closed' && res.data?.number) {
    await universalFetch(
      `https://api.github.com/repos/${cleanRepo}/issues/${res.data.number}`,
      {
        method: 'PATCH',
        headers,
        body: JSON.stringify({ state: 'closed' })
      }
    );
  }

  return {
    issueNumber: res.data.number,
    issueUrl: res.data.html_url,
    updatedAt: res.data.updated_at,
    syncedHash: computeMilestoneSyncHash(milestone),
    assigneeLogin: res.data.assignee?.login || res.data.assignees?.[0]?.login || resolvedAssignees[0]
  };
}

/**
 * Safely close a GitHub Issue when a local milestone is deleted
 */
export async function closeGitHubIssue(
  token: string,
  repo: string,
  issueNumber: number
): Promise<boolean> {
  const cleanRepo = cleanGitHubRepo(repo);
  const res = await universalFetch(
    `https://api.github.com/repos/${cleanRepo}/issues/${issueNumber}`,
    {
      method: 'PATCH',
      headers: buildGitHubHeaders(token, true),
      body: JSON.stringify({ state: 'closed' })
    }
  );
  return res.ok;
}

/**
 * Issues that only serve as references to a task are never imported or used to overwrite one:
 * an issue attached through linkedGitHubIssues, or one whose hotaru-meta id names a task that already
 * tracks a different, still-listed issue. A task's own githubIssueNumber always takes precedence.
 * Keep in sync with isReferenceOnlyGitHubIssue in server/hotaru-core.mjs.
 */
export function isReferenceOnlyGitHubIssue(
  issueNumber: number,
  metaId: string | undefined,
  milestones: Milestone[],
  repo: string,
  listedIssueNumbers: Set<number>
): boolean {
  if (milestones.some(m => m.githubIssueNumber === issueNumber)) return false;
  const repoKey = cleanGitHubRepo(repo).toLowerCase();
  return milestones.some(
    m =>
      (m.linkedGitHubIssues || []).some(
        l => l.number === issueNumber && cleanGitHubRepo(l.repo || '').toLowerCase() === repoKey
      ) ||
      Boolean(
        metaId &&
          m.id === metaId &&
          m.githubIssueNumber &&
          m.githubIssueNumber !== issueNumber &&
          listedIssueNumbers.has(m.githubIssueNumber)
      )
  );
}

/**
 * Bidirectional App <-> GitHub synchronization using hotaru-meta, 3-way merge, and hash echo prevention
 */
export async function syncGitHubBidirectional(
  token: string,
  repo: string,
  currentMilestones: Milestone[],
  defaultOwner: string,
  policy: SyncConflictPolicy = 'latest',
  pushLocalChanges = true
): Promise<GitHubSyncResult> {
  const [issues, authUser, repoAssignees] = await Promise.all([
    fetchGitHubIssues(token, repo, 'all'),
    fetchAuthenticatedGitHubUser(token),
    fetchRepoAssignees(token, repo)
  ]);
  const today = getTodayStr();
  const working = currentMilestones.map(m => ({
    ...m,
    subtasks: [...m.subtasks],
    blockers: [...m.blockers],
    predecessors: [...m.predecessors]
  }));

  let importedCount = 0;
  let updatedCount = 0;
  let pushedCount = 0;
  let conflictsCount = 0;

  const matchedIds = new Set<string>();
  const listedIssueNumbers = new Set(issues.map(i => i.number));

  for (const issue of issues) {
    const meta = parseHotaruMeta(issue.body);
    const parsedSubtasks = parseSubtasksFromBody(issue.body);
    const parsedBriefing = extractBriefingFromMarkdown(issue.body);

    if (isReferenceOnlyGitHubIssue(issue.number, meta?.id, working, repo, listedIssueNumbers)) continue;
    const existingIdx = working.findIndex(
      m =>
        m.githubIssueNumber === issue.number ||
        (meta?.id && m.id === meta.id && !matchedIds.has(m.id))
    );
    // Issues created outside Hotaru (no hotaru-meta) are not imported as new milestones.
    if (existingIdx === -1 && !meta) continue;

    const isClosed = issue.state === 'closed';
    const hasBlockerLabel = issue.labels.some(
      l =>
        l.name.toLowerCase().includes('blocker') ||
        l.name.toLowerCase().includes('blocked')
    );

    let startDate = meta?.startDate || (issue.created_at ? issue.created_at.slice(0, 10) : today);
    let endDate =
      meta?.endDate ||
      (issue.milestone?.due_on ? issue.milestone.due_on.slice(0, 10) : addDays(startDate, 10));
    if (startDate > endDate) {
      startDate = addDays(endDate, -7);
    }

    const issueAssignees = normalizeOwnerList([
      ...(issue.assignees || []).map(a => a.login),
      ...(issue.assignee?.login ? [issue.assignee.login] : [])
    ]);
    const assignedOwners =
      Array.isArray(meta?.owners) && meta.owners.length > 0
        ? normalizeOwnerList(meta.owners)
        : meta?.owner
          ? [meta.owner]
          : issueAssignees.length > 0
            ? issueAssignees
            : [defaultOwner];
    const ownerFields = buildOwnersFields(assignedOwners, assignedOwners.length > 1);
    const assignedOwner = ownerFields.owner;
    const status = resolveStatusFromIssue(issue, meta?.status);

    if (existingIdx !== -1) {
      const existing = working[existingIdx];
      matchedIds.add(existing.id);

      const finalSubtasks =
        parsedSubtasks.length > 0
          ? parsedSubtasks.map(st => (isClosed ? { ...st, done: true } : st))
          : existing.subtasks;

      const remotePatch: Partial<Milestone> & { updatedAt?: string } = {
        title: issue.title,
        status,
        owner: ownerFields.owner,
        owners: ownerFields.owners,
        startDate: meta?.startDate || existing.startDate,
        endDate: meta?.endDate || existing.endDate,
        briefing: parsedBriefing || existing.briefing || '',
        subtasks: finalSubtasks,
        updatedAt: meta?.updatedAt || issue.updated_at || issue.created_at
      };

      const remoteCandidate: Milestone = {
        ...existing,
        ...remotePatch,
        blockers: [],
        predecessors: meta?.predecessors || existing.predecessors,
        isDiamond: meta?.isDiamond ?? existing.isDiamond
      };
      const remoteHash = computeMilestoneSyncHash(remoteCandidate);
      const localHash = computeMilestoneSyncHash(existing);

      const remoteChanged = existing.githubSyncedHash !== remoteHash;
      const localChanged = existing.githubSyncedHash !== localHash;

      let nextMilestone: Milestone = {
        ...existing,
        githubIssueNumber: issue.number,
        githubIssueUrl: issue.html_url,
        githubAssignee: issue.assignee?.login || issue.assignees?.[0]?.login,
        githubUpdatedAt: issue.updated_at || issue.created_at,
        externalSyncSource: 'github'
      };

      if (remoteChanged) {
        const mergeRes = mergeFieldsThreeWay(
          existing.baseSnapshot,
          existing,
          remotePatch,
          policy
        );
        if (mergeRes.conflicts.length > 0) {
          conflictsCount++;
        }
        nextMilestone = {
          ...mergeRes.merged,
          githubIssueNumber: issue.number,
          githubIssueUrl: issue.html_url,
          githubUpdatedAt: issue.updated_at || issue.created_at,
          externalSyncSource: 'github',
          predecessors: meta?.predecessors || mergeRes.merged.predecessors,
          isDiamond: meta?.isDiamond ?? mergeRes.merged.isDiamond
        };
        if (mergeRes.changedFieldsFromRemote.length > 0) {
          updatedCount++;
        }
      }

      const mergedHash = computeMilestoneSyncHash(nextMilestone);
      if (pushLocalChanges && (localChanged || !existing.githubSyncedHash || mergedHash !== remoteHash)) {
        const assigneeLogins = resolveGitHubAssigneeLogins(nextMilestone, repoAssignees, authUser?.login);
        const pushRes = await pushMilestoneToGitHub(token, repo, nextMilestone, working, assigneeLogins);
        nextMilestone.githubIssueNumber = pushRes.issueNumber;
        nextMilestone.githubIssueUrl = pushRes.issueUrl;
        nextMilestone.githubUpdatedAt = pushRes.updatedAt || new Date().toISOString();
        if (pushRes.assigneeLogin) nextMilestone.githubAssignee = pushRes.assigneeLogin;
        pushedCount++;
      }

      nextMilestone.githubSyncedHash = computeMilestoneSyncHash(nextMilestone);
      nextMilestone.baseSnapshot = createBaseSnapshot(nextMilestone);
      working[existingIdx] = nextMilestone;
    } else {
      const candidateId =
        meta?.id && !working.some(m => m.id === meta.id)
          ? meta.id
          : `m-gh-${issue.number}`;

      const subtasks =
        parsedSubtasks.length > 0
          ? parsedSubtasks.map(st => (isClosed ? { ...st, done: true } : st))
          : [
              { id: 'st-1', title: '이슈 분석 및 작업 착수', done: isClosed },
              { id: 'st-2', title: '구현 및 PR 리뷰', done: isClosed },
              { id: 'st-3', title: '검증 및 배포 완료', done: isClosed }
            ];

      const newMilestone: Milestone = {
        id: candidateId,
        title: issue.title,
        owner: ownerFields.owner,
        ...(ownerFields.owners ? { owners: ownerFields.owners } : {}),
        status,
        startDate,
        endDate,
        isDiamond:
          meta?.isDiamond ??
          (issue.title.toLowerCase().includes('release') || issue.title.toLowerCase().includes('배포')),
        predecessors: meta?.predecessors || [],
        briefing: parsedBriefing,
        subtasks,
        blockers: hasBlockerLabel
          ? [
              {
                id: `b-gh-${issue.number}`,
                tag: '블로커 발생',
                category: 'GitHub Issue Label',
                mention: assignedOwner,
                author: 'GitHub Sync',
                message: 'GitHub 이슈에 Blocker 라벨이 지정되어 있습니다.',
                createdAt: today,
                resolved: isClosed
              }
            ]
          : [],
        githubIssueNumber: issue.number,
        githubIssueUrl: issue.html_url,
        githubAssignee: issue.assignee?.login || issue.assignees?.[0]?.login,
        githubUpdatedAt: issue.updated_at || issue.created_at,
        notionPageId: meta?.notionPageId,
        externalSyncSource: 'github',
        updatedAt: meta?.updatedAt || issue.updated_at || issue.created_at
      };

      newMilestone.githubSyncedHash = computeMilestoneSyncHash(newMilestone);
      newMilestone.baseSnapshot = createBaseSnapshot(newMilestone);

      matchedIds.add(newMilestone.id);
      working.push(newMilestone);
      importedCount++;
    }
  }

  // Push unlinked or cache-lagged local milestones if requested
  if (pushLocalChanges) {
    for (let i = 0; i < working.length; i++) {
      const m = working[i];
      const needsPush = !m.githubIssueNumber || m.githubSyncedHash !== computeMilestoneSyncHash(m);
      if (!matchedIds.has(m.id) && needsPush) {
        const assigneeLogins = resolveGitHubAssigneeLogins(m, repoAssignees, authUser?.login);
        const pushRes = await pushMilestoneToGitHub(token, repo, m, working, assigneeLogins);
        const updated: Milestone = {
          ...m,
          githubIssueNumber: pushRes.issueNumber,
          githubIssueUrl: pushRes.issueUrl,
          githubAssignee: pushRes.assigneeLogin || m.githubAssignee,
          githubUpdatedAt: pushRes.updatedAt || new Date().toISOString(),
          githubSyncedHash: computeMilestoneSyncHash(m),
          baseSnapshot: createBaseSnapshot(m),
          externalSyncSource: m.externalSyncSource || 'github'
        };
        working[i] = updated;
        pushedCount++;
      }
    }
  }

  return {
    mergedMilestones: working,
    importedCount,
    updatedCount,
    pushedCount,
    conflictsCount
  };
}

/**
 * Non-mutating pre-sync change detection for GitHub (classifies Pull and Push changes)
 */
export async function previewGitHubSync(
  token: string,
  repo: string,
  currentMilestones: Milestone[],
  defaultOwner: string,
  policy: SyncConflictPolicy = 'latest'
): Promise<GitHubSyncPreviewResult> {
  const [issues, authUser] = await Promise.all([
    fetchGitHubIssues(token, repo, 'all'),
    fetchAuthenticatedGitHubUser(token)
  ]);
  const today = getTodayStr();
  const pullItems: GitHubSyncPreviewItem[] = [];
  const pushItems: GitHubSyncPreviewItem[] = [];
  const matchedIds = new Set<string>();
  const listedIssueNumbers = new Set(issues.map(i => i.number));
  let unchangedCount = 0;

  for (const issue of issues) {
    const meta = parseHotaruMeta(issue.body);
    const parsedSubtasks = parseSubtasksFromBody(issue.body);
    const parsedBriefing = extractBriefingFromMarkdown(issue.body);
    if (isReferenceOnlyGitHubIssue(issue.number, meta?.id, currentMilestones, repo, listedIssueNumbers)) continue;
    const existing = currentMilestones.find(
      m =>
        m.githubIssueNumber === issue.number ||
        (meta?.id && m.id === meta.id && !matchedIds.has(m.id))
    );
    // Issues created outside Hotaru (no hotaru-meta) are not imported as new milestones.
    if (!existing && !meta) continue;

    const isClosed = issue.state === 'closed';
    const hasBlockerLabel = issue.labels.some(
      l =>
        l.name.toLowerCase().includes('blocker') ||
        l.name.toLowerCase().includes('blocked')
    );
    let startDate = meta?.startDate || (issue.created_at ? issue.created_at.slice(0, 10) : today);
    let endDate =
      meta?.endDate ||
      (issue.milestone?.due_on ? issue.milestone.due_on.slice(0, 10) : addDays(startDate, 10));
    if (startDate > endDate) startDate = addDays(endDate, -7);

    const issueAssignees = normalizeOwnerList([
      ...(issue.assignees || []).map(a => a.login),
      ...(issue.assignee?.login ? [issue.assignee.login] : [])
    ]);
    const issueAssignee = issueAssignees[0];
    const assignedOwners =
      Array.isArray(meta?.owners) && meta.owners.length > 0
        ? normalizeOwnerList(meta.owners)
        : meta?.owner
          ? [meta.owner]
          : issueAssignees.length > 0
            ? issueAssignees
            : existing
              ? getMilestoneOwners(existing)
              : [authUser?.login || defaultOwner];
    const ownerFields = buildOwnersFields(assignedOwners, assignedOwners.length > 1);
    const assignedOwner = ownerFields.owner;
    const status = resolveStatusFromIssue(issue, meta?.status);

    if (existing) {
      matchedIds.add(existing.id);
      const finalSubtasks =
        parsedSubtasks.length > 0
          ? parsedSubtasks.map(st => (isClosed ? { ...st, done: true } : st))
          : existing.subtasks;
      const remotePatch: Partial<Milestone> & { updatedAt?: string } = {
        title: issue.title,
        status,
        owner: ownerFields.owner,
        owners: ownerFields.owners,
        startDate: meta?.startDate || existing.startDate,
        endDate: meta?.endDate || existing.endDate,
        briefing: parsedBriefing || existing.briefing || '',
        subtasks: finalSubtasks,
        updatedAt: meta?.updatedAt || issue.updated_at || issue.created_at
      };
      const remoteCandidate: Milestone = {
        ...existing,
        ...remotePatch,
        blockers: [],
        predecessors: meta?.predecessors || existing.predecessors,
        isDiamond: meta?.isDiamond ?? existing.isDiamond
      };
      const remoteHash = computeMilestoneSyncHash(remoteCandidate);
      const localHash = computeMilestoneSyncHash(existing);
      const remoteChanged = existing.githubSyncedHash !== remoteHash;
      const localChanged = !existing.githubSyncedHash || existing.githubSyncedHash !== localHash;

      let hasDiff = false;
      if (remoteChanged) {
        const mergeRes = mergeFieldsThreeWay(existing.baseSnapshot, existing, remotePatch, policy);
        const proposed: Milestone = {
          ...mergeRes.merged,
          githubIssueNumber: issue.number,
          githubIssueUrl: issue.html_url,
          githubAssignee: issueAssignee || existing.githubAssignee,
          githubUpdatedAt: issue.updated_at || issue.created_at,
          externalSyncSource: 'github',
          predecessors: meta?.predecessors || mergeRes.merged.predecessors,
          isDiamond: meta?.isDiamond ?? mergeRes.merged.isDiamond
        };
        if (mergeRes.changedFieldsFromRemote.length > 0 || mergeRes.conflicts.length > 0) {
          hasDiff = true;
          pullItems.push({
            id: existing.id,
            title: proposed.title,
            direction: 'pull',
            action: mergeRes.conflicts.length > 0 ? 'conflict' : 'update',
            issueNumber: issue.number,
            issueUrl: issue.html_url,
            changedFields: mergeRes.changedFieldsFromRemote,
            conflicts: mergeRes.conflicts,
            proposedMilestone: proposed,
            currentMilestone: existing
          });
        }
      }

      if (localChanged && localHash !== remoteHash) {
        hasDiff = true;
        pushItems.push({
          id: existing.id,
          title: existing.title,
          direction: 'push',
          action: 'update',
          issueNumber: issue.number,
          issueUrl: issue.html_url,
          changedFields: ['로컬 수정 반영'],
          currentMilestone: existing
        });
      }

      if (!hasDiff) unchangedCount++;
    } else {
      const candidateId =
        meta?.id && !currentMilestones.some(m => m.id === meta.id)
          ? meta.id
          : `m-gh-${issue.number}`;
      const subtasks =
        parsedSubtasks.length > 0
          ? parsedSubtasks.map(st => (isClosed ? { ...st, done: true } : st))
          : [{ id: 'st-1', title: '이슈 분석 및 작업 착수', done: isClosed }];
      const proposed: Milestone = {
        id: candidateId,
        title: issue.title,
        owner: ownerFields.owner,
        ...(ownerFields.owners ? { owners: ownerFields.owners } : {}),
        status,
        startDate,
        endDate,
        isDiamond:
          meta?.isDiamond ??
          (issue.title.toLowerCase().includes('release') || issue.title.toLowerCase().includes('배포')),
        predecessors: meta?.predecessors || [],
        briefing: parsedBriefing,
        subtasks,
        blockers: hasBlockerLabel
          ? [
              {
                id: `b-gh-${issue.number}`,
                tag: '블로커 발생',
                category: 'GitHub Issue Label',
                mention: assignedOwner,
                author: 'GitHub Sync',
                message: 'GitHub 이슈에 Blocker 라벨이 지정되어 있습니다.',
                createdAt: today,
                resolved: isClosed
              }
            ]
          : [],
        githubIssueNumber: issue.number,
        githubIssueUrl: issue.html_url,
        githubAssignee: issueAssignee,
        githubUpdatedAt: issue.updated_at || issue.created_at,
        notionPageId: meta?.notionPageId,
        externalSyncSource: 'github',
        updatedAt: meta?.updatedAt || issue.updated_at || issue.created_at
      };
      pullItems.push({
        id: candidateId,
        title: issue.title,
        direction: 'pull',
        action: 'create',
        issueNumber: issue.number,
        issueUrl: issue.html_url,
        changedFields: ['신규 이슈 가져오기'],
        proposedMilestone: proposed
      });
    }
  }

  for (const m of currentMilestones) {
    if (!matchedIds.has(m.id)) {
      const needsPush = !m.githubIssueNumber || m.githubSyncedHash !== computeMilestoneSyncHash(m);
      if (needsPush) {
        pushItems.push({
          id: m.id,
          title: m.title,
          direction: 'push',
          action: m.githubIssueNumber ? 'update' : 'create',
          issueNumber: m.githubIssueNumber,
          issueUrl: m.githubIssueUrl,
          changedFields: [m.githubIssueNumber ? '로컬 수정 반영' : '신규 이슈 생성'],
          currentMilestone: m
        });
      }
    }
  }

  return {
    pullItems,
    pushItems,
    authenticatedUser: authUser,
    summary: {
      pullCount: pullItems.length,
      pushCount: pushItems.length,
      conflictCount: pullItems.filter(i => i.action === 'conflict').length,
      unchangedCount
    },
    fetchedAt: new Date().toISOString()
  };
}

export function applyGitHubPullItems(
  selectedItems: GitHubSyncPreviewItem[],
  currentMilestones: Milestone[]
): { milestones: Milestone[]; appliedCount: number } {
  const working: Milestone[] = JSON.parse(JSON.stringify(currentMilestones));
  let appliedCount = 0;

  for (const item of selectedItems) {
    if (!item.proposedMilestone) continue;
    const stamped: Milestone = {
      ...item.proposedMilestone,
      githubSyncedHash: computeMilestoneSyncHash(item.proposedMilestone),
      baseSnapshot: createBaseSnapshot(item.proposedMilestone),
      updatedAt: new Date().toISOString()
    };
    const idx = working.findIndex(
      m => m.id === stamped.id || (stamped.githubIssueNumber && m.githubIssueNumber === stamped.githubIssueNumber)
    );
    if (idx !== -1) working[idx] = stamped;
    else working.push(stamped);
    appliedCount++;
  }

  return { milestones: working, appliedCount };
}

export async function pushSelectedToGitHub(
  token: string,
  repo: string,
  currentMilestones: Milestone[],
  selectedIds: string[]
): Promise<{ milestones: Milestone[]; pushedCount: number; authenticatedUser?: { login: string; name?: string } | null }> {
  const [authUser, repoAssignees] = await Promise.all([
    fetchAuthenticatedGitHubUser(token),
    fetchRepoAssignees(token, repo)
  ]);
  const selectedSet = new Set(selectedIds);
  const working: Milestone[] = JSON.parse(JSON.stringify(currentMilestones));
  let pushedCount = 0;

  for (let i = 0; i < working.length; i++) {
    const m = working[i];
    if (!selectedSet.has(m.id)) continue;
    const assigneeLogins = resolveGitHubAssigneeLogins(m, repoAssignees, authUser?.login);
    const pushRes = await pushMilestoneToGitHub(token, repo, m, working, assigneeLogins);
    const updated: Milestone = {
      ...m,
      githubIssueNumber: pushRes.issueNumber,
      githubIssueUrl: pushRes.issueUrl,
      githubAssignee: pushRes.assigneeLogin || m.githubAssignee,
      githubUpdatedAt: pushRes.updatedAt || new Date().toISOString(),
      githubSyncedHash: computeMilestoneSyncHash(m),
      baseSnapshot: createBaseSnapshot(m),
      externalSyncSource: m.externalSyncSource || 'github'
    };
    working[i] = updated;
    pushedCount++;
  }

  return { milestones: working, pushedCount, authenticatedUser: authUser };
}

/**
 * Legacy wrapper preserved for compatibility
 */
export async function syncFromGitHub(
  token: string,
  repo: string,
  currentMilestones: Milestone[],
  defaultOwner: string
): Promise<{ mergedMilestones: Milestone[]; importedCount: number; updatedCount: number }> {
  const res = await syncGitHubBidirectional(token, repo, currentMilestones, defaultOwner, 'latest', false);
  return {
    mergedMilestones: res.mergedMilestones,
    importedCount: res.importedCount,
    updatedCount: res.updatedCount
  };
}
