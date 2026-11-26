import { describe, it, expect } from 'vitest';
import {
  PLAN_SNAPSHOT_MAX_CHARS,
  buildGitHubPlanUrl,
  buildPlanRefresh,
  getPlanDocLinks,
  summarizePlanMarkdown,
  toRepoRelativePath
} from '../planDocs';
import { Milestone, PlanDocLink, PlanDocSnapshot } from '../../types/milestone';

const PLAN = '# 전투 시스템 계획\n\n- [x] 설계\n- [ ] 구현\n* [X] 리뷰\n';

const linkWith = (body: string, overrides: Partial<PlanDocLink> = {}): PlanDocLink => ({
  path: 'docs/plan.md',
  shareBody: true,
  ...summarizePlanMarkdown(body),
  sourceModifiedMs: 1000,
  ...overrides
});

const baseMilestone = (overrides: Partial<Milestone>): Milestone => ({
  id: 'M1',
  title: 'M1',
  owner: '',
  status: 'on_track',
  startDate: '2026-11-01',
  endDate: '2026-11-05',
  isDiamond: false,
  predecessors: [],
  subtasks: [],
  blockers: [],
  ...overrides
});

describe('planDocs', () => {
  it('summarizes title and checkbox progress, ignoring line endings', () => {
    const summary = summarizePlanMarkdown(PLAN);
    expect(summary.title).toBe('전투 시스템 계획');
    expect(summary.checkedCount).toBe(2);
    expect(summary.totalCount).toBe(3);
    expect(summarizePlanMarkdown(PLAN.replace(/\n/g, '\r\n')).contentHash).toBe(summary.contentHash);
  });

  it('reads the 1.0.1 single link and the new link list', () => {
    const single = linkWith(PLAN);
    const other = linkWith(PLAN, { path: 'docs/other.md' });
    expect(getPlanDocLinks(baseMilestone({}))).toEqual([]);
    expect(getPlanDocLinks(baseMilestone({ planDoc: single }))).toEqual([single]);
    expect(getPlanDocLinks(baseMilestone({ planDoc: single, planDocs: [other] }))).toEqual([other]);
  });

  it('converts absolute paths to repository-relative paths', () => {
    expect(toRepoRelativePath('F:\\repo', 'F:\\repo\\docs\\plan.md')).toBe('docs/plan.md');
    expect(toRepoRelativePath('f:/repo/', 'F:/Repo/plan.md')).toBe('plan.md');
    expect(toRepoRelativePath('F:\\repo', 'F:\\repo2\\plan.md')).toBeNull();
    expect(toRepoRelativePath('F:\\repo', 'F:\\repo')).toBeNull();
  });

  it('builds GitHub blob links only for owner/repo values', () => {
    expect(buildGitHubPlanUrl('a/b', 'docs/계획.md')).toBe(
      `https://github.com/a/b/blob/HEAD/docs/${encodeURIComponent('계획.md')}`
    );
    expect(buildGitHubPlanUrl('not a repo', 'x.md')).toBeNull();
  });

  it('publishes a first snapshot and updates the summary for newer changes', () => {
    const link = linkWith(PLAN);
    const first = buildPlanRefresh(link, { content: PLAN, modifiedMs: 1000 }, undefined, 'A');
    expect(first.link).toBeUndefined();
    expect(first.snapshot?.body).toBe(PLAN);

    const edited = PLAN + '- [x] 배포\n';
    const second = buildPlanRefresh(link, { content: edited, modifiedMs: 2000 }, first.snapshot!, 'A');
    expect(second.link?.checkedCount).toBe(3);
    expect(second.snapshot?.body).toBe(edited);
  });

  it('does not overwrite shared state with an older local file', () => {
    const newer = PLAN + '- [ ] 추가\n';
    const link = linkWith(newer, { sourceModifiedMs: 5000 });
    const shared: PlanDocSnapshot = {
      path: 'docs/plan.md',
      body: newer,
      contentHash: summarizePlanMarkdown(newer).contentHash,
      sourceModifiedMs: 5000,
      publishedBy: 'B',
      publishedAt: '2026-11-26T00:00:00.000Z'
    };
    const result = buildPlanRefresh(link, { content: PLAN, modifiedMs: 1000 }, shared, 'A');
    expect(result).toEqual({});
  });

  it('removes the shared body when sharing is off or the file is too large', () => {
    const shared: PlanDocSnapshot = {
      path: 'docs/plan.md',
      body: PLAN,
      contentHash: summarizePlanMarkdown(PLAN).contentHash,
      sourceModifiedMs: 1000,
      publishedBy: 'A',
      publishedAt: '2026-11-26T00:00:00.000Z'
    };
    const off = buildPlanRefresh(linkWith(PLAN, { shareBody: false }), { content: PLAN, modifiedMs: 1000 }, shared, 'A');
    expect(off.snapshot).toBeNull();

    const huge = '#'.repeat(PLAN_SNAPSHOT_MAX_CHARS + 1);
    const big = buildPlanRefresh(linkWith(PLAN), { content: huge, modifiedMs: 2000 }, shared, 'A');
    expect(big.snapshot).toBeNull();
    expect(big.link).toBeDefined();
  });
});
