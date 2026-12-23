import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  serializeHotaruMeta,
  parseHotaruMeta,
  computeMilestoneSyncHash,
  createBaseSnapshot,
  formatGitHubIssueBody,
  extractBriefingFromMarkdown,
  generateProjectBriefingMarkdown
} from '../briefingFormatter';
import { mergeFieldsThreeWay } from '../threeWayMerge';
import {
  NotionRequestQueue,
  resolveNotionSchemaFromProperties,
  extractNotionProperties,
  validateNotionIncomingChanges,
  syncNotionHotaruBlocks,
  formatNotionDatabaseId,
  testNotionConnection
} from '../notionClient';
import {
  syncGitHubBidirectional,
  closeGitHubIssue,
  cleanGitHubRepo,
  testGitHubConnection,
  previewGitHubSync,
  resolveGitHubAssigneeLogin,
  resolveGitHubAssigneeLogins,
  parseGitHubIssueRef,
  fetchLinkedGitHubIssue,
  pushMilestoneToGitHub
} from '../githubClient';
import { getCategoryOptions, getFilteredMilestones, getUniqueCategories, inferMilestoneCategory } from '../../utils/milestoneFilters';
import { Milestone } from '../../types/milestone';

const baseMilestone = (overrides: Partial<Milestone> = {}): Milestone => ({
  id: 'M1',
  title: 'API 설계 및 스키마 확정',
  owner: '김철수',
  status: 'on_track',
  startDate: '2026-11-01',
  endDate: '2026-11-05',
  isDiamond: false,
  predecessors: [],
  briefing: 'REST 및 WebSocket 스키마를 확정합니다.',
  subtasks: [
    { id: 'st-1', title: 'ERD 초안 작성', done: true },
    { id: 'st-2', title: 'API 리뷰 완료', done: false }
  ],
  blockers: [],
  updatedAt: '2026-11-01T10:00:00.000Z',
  ...overrides
});

describe('briefingFormatter', () => {
  it('serializes and parses <!-- hotaru-meta --> accurately', () => {
    const m = baseMilestone({ predecessors: ['M0'], isDiamond: true });
    const metaBlock = serializeHotaruMeta(m);
    const parsed = parseHotaruMeta(`본문 내용\n\n${metaBlock}\n\n*Synced from Hotaru*`);
    expect(parsed).not.toBeNull();
    expect(parsed?.id).toBe('M1');
    expect(parsed?.startDate).toBe('2026-11-01');
    expect(parsed?.endDate).toBe('2026-11-05');
    expect(parsed?.isDiamond).toBe(true);
    expect(parsed?.predecessors).toEqual(['M0']);

    const legacyBody = metaBlock.replace('hotaru-meta', 'horizon-meta');
    expect(metaBlock).toContain('<!-- hotaru-meta');
    expect(parseHotaruMeta(legacyBody)?.id).toBe('M1');
  });

  it('produces identical echo-prevention hash when normalized fields match', () => {
    const m1 = baseMilestone({ title: '  API 설계 및 스키마 확정  ' });
    const m2 = baseMilestone({ title: 'API 설계 및 스키마 확정', updatedAt: '2026-11-10T00:00:00Z' });
    expect(computeMilestoneSyncHash(m1)).toBe(computeMilestoneSyncHash(m2));
  });

  it('keeps Kanban stage and board order out of the external sync hash and base snapshot', () => {
    const plain = baseMilestone();
    const moved = baseMilestone({ stage: 'review', boardRank: 1500 });
    expect(computeMilestoneSyncHash(moved)).toBe(computeMilestoneSyncHash(plain));
    expect(createBaseSnapshot(moved)).toEqual(createBaseSnapshot(plain));
  });

  it('formats GitHub issue body and extracts briefing back cleanly', () => {
    const m = baseMilestone();
    const body = formatGitHubIssueBody(m, [m]);
    expect(body).toContain('### 📝 작업 브리핑');
    expect(body).toContain('- [x] ERD 초안 작성');
    expect(body).toContain('<!-- hotaru-meta');
    expect(extractBriefingFromMarkdown(body)).toBe('REST 및 WebSocket 스키마를 확정합니다.');
  });

  it('generates compact project briefing markdown with blockers and priority queue', () => {
    const m1 = baseMilestone({
      status: 'delayed',
      blockers: [
        {
          id: 'b-1',
          tag: '블로커 발생',
          category: '외부 API',
          mention: '이영희',
          author: '김철수',
          message: 'OAuth 키 승인 대기',
          createdAt: '2026-11-02',
          resolved: false
        }
      ]
    });
    const md = generateProjectBriefingMarkdown('Hotaru Core', [m1], '2026-11-30');
    expect(md).toContain('# Project Briefing: Hotaru Core');
    expect(md).toContain('미해결 블로커');
    expect(md).toContain('OAuth 키 승인 대기');
    expect(md).toContain('우선 작업 큐');
  });
});

describe('threeWayMerge', () => {
  it('merges non-conflicting changes from app and remote cleanly', () => {
    const original = baseMilestone();
    const snap = createBaseSnapshot(original);
    const appEdited = { ...original, owner: '이영희', updatedAt: '2026-11-02T10:00:00Z' };
    const remotePatch = {
      title: 'API v2 스키마 확정',
      updatedAt: '2026-11-02T09:00:00Z'
    };

    const res = mergeFieldsThreeWay(snap, appEdited, remotePatch, 'latest');
    expect(res.conflicts).toEqual([]);
    expect(res.merged.owner).toBe('이영희');
    expect(res.merged.title).toBe('API v2 스키마 확정');
  });

  it('detects conflict when both app and remote modify the same field', () => {
    const original = baseMilestone();
    const snap = createBaseSnapshot(original);
    const appEdited = { ...original, title: '앱 수정 제목', updatedAt: '2026-11-02T12:00:00Z' };
    const remotePatch = { title: '원격 수정 제목', updatedAt: '2026-11-02T11:00:00Z' };

    const latestRes = mergeFieldsThreeWay(snap, appEdited, remotePatch, 'latest');
    expect(latestRes.conflicts).toEqual(['title']);
    expect(latestRes.merged.title).toBe('앱 수정 제목');

    const remoteWins = mergeFieldsThreeWay(snap, appEdited, remotePatch, 'remote');
    expect(remoteWins.merged.title).toBe('원격 수정 제목');
  });
});

describe('notionClient validation gate, rate limiter, and block isolation', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('enforces NotionRequestQueue interval and retries on 429 Retry-After', async () => {
    const queue = new NotionRequestQueue(10, 2);
    let calls = 0;
    const res = await queue.enqueue<{ ok?: boolean }>(async () => {
      calls++;
      if (calls === 1) {
        return {
          ok: false,
          status: 429,
          data: {},
          headers: { 'retry-after': '0' } as Record<string, string>,
          error: 'rate limited'
        };
      }
      return {
        ok: true,
        status: 200,
        data: { ok: true },
        headers: {} as Record<string, string>
      };
    });
    expect(calls).toBe(2);
    expect(res.ok).toBe(true);
  });

  it('resolves dynamic Notion database schema properties safely', () => {
    const schema = resolveNotionSchemaFromProperties({
      '작업명': { type: 'title' },
      '일정': { type: 'date' },
      '진행 상태': { type: 'status', status: { options: [{ name: '정상' }, { name: '지연' }] } },
      '담당자(텍스트)': { type: 'rich_text' },
      '담당자': { type: 'people' },
      'Hotaru ID': { type: 'rich_text' },
      'GitHub Issue': { type: 'url' }
    });
    expect(schema.titleProp).toBe('작업명');
    expect(schema.dateProp).toBe('일정');
    expect(schema.statusProp).toBe('진행 상태');
    expect(schema.ownerRichTextProp).toBe('담당자(텍스트)');
    expect(schema.milestoneIdProp).toBe('Hotaru ID');
    expect(schema.githubUrlProp).toBe('GitHub Issue');
  });

  it('validates reversed dates, empty titles, 3-way conflicts, and cascade delay warnings', () => {
    const m1 = baseMilestone({
      id: 'M1',
      startDate: '2026-11-01',
      endDate: '2026-11-05',
      notionPageId: 'page-1',
      baseSnapshot: createBaseSnapshot(baseMilestone())
    });
    const m2 = baseMilestone({
      id: 'M2',
      title: '프론트엔드 연동',
      startDate: '2026-11-06',
      endDate: '2026-11-10',
      predecessors: ['M1']
    });

    const validation = validateNotionIncomingChanges(
      [
        {
          page: { id: 'page-1', url: 'https://notion.so/p1', last_edited_time: '2026-11-03T00:00:00Z', properties: {} },
          rawTitle: 'API 설계 및 스키마 확정',
          title: 'API 설계 및 스키마 확정',
          rawStartDate: '2026-11-01',
          rawEndDate: '2026-11-08',
          startDate: '2026-11-01',
          endDate: '2026-11-08',
          owner: '김철수',
          status: 'on_track'
        },
        {
          page: { id: 'page-bad', url: 'https://notion.so/pbad', last_edited_time: '2026-11-03T00:00:00Z', properties: {} },
          rawTitle: '',
          title: '이름 없는 항목',
          rawStartDate: '2026-11-10',
          rawEndDate: '2026-11-05',
          startDate: '2026-11-10',
          endDate: '2026-11-05',
          owner: '김철수',
          status: 'on_track'
        }
      ],
      [m1, m2]
    );

    expect(validation.summary.errorCount).toBe(2);
    const item1 = validation.items.find(i => i.notionPageId === 'page-1')!;
    expect(item1.action).toBe('update');
    expect(item1.cascadeImpact?.M2.delta).toBe(3);
    expect(item1.validationWarnings.some(w => w.includes('연쇄 지연'))).toBe(true);

    const badItem = validation.items.find(i => i.notionPageId === 'page-bad')!;
    expect(badItem.validationErrors.length).toBe(2);
  });

  it('preserves user-authored Notion blocks and only replaces the legacy [Horizon Sync] block', async () => {
    const fetchCalls: Array<{ url: string; method: string }> = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      const method = init?.method || 'GET';
      fetchCalls.push({ url, method });
      if (url.includes('/children') && method === 'GET') {
        return new Response(
          JSON.stringify({
            results: [
              { id: 'user-note-block', type: 'paragraph', paragraph: { rich_text: [{ plain_text: '회의록 메모' }] } },
              { id: 'sync-block-old', type: 'toggle', toggle: { rich_text: [{ plain_text: '[Horizon Sync] M1' }] } }
            ]
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      }
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { 'content-type': 'application/json' }
      });
    }));

    await syncNotionHotaruBlocks('ntn_test', 'page-1', baseMilestone());

    const deletes = fetchCalls.filter(c => c.method === 'DELETE');
    expect(deletes).toHaveLength(1);
    expect(deletes[0].url).toContain('sync-block-old');
    expect(deletes[0].url).not.toContain('user-note-block');
    expect(fetchCalls.some(c => c.method === 'PATCH' && c.url.includes('/blocks/page-1/children'))).toBe(true);
  });

  it('parses app.notion.com/p/ URLs and auto-resolves inline child_database blocks', async () => {
    expect(
      formatNotionDatabaseId('https://app.notion.com/p/0123456789abcdef0123456789abcdef?source=copy_link')
    ).toBe('01234567-89ab-cdef-0123-456789abcdef');

    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url.includes('/v1/databases/01234567-89ab-cdef-0123-456789abcdef')) {
        return new Response(JSON.stringify({ message: 'Provided ID is a page' }), {
          status: 400,
          headers: { 'content-type': 'application/json' }
        });
      }
      if (url.includes('/v1/pages/01234567-89ab-cdef-0123-456789abcdef')) {
        return new Response(JSON.stringify({ id: '01234567-89ab-cdef-0123-456789abcdef' }), {
          status: 200,
          headers: { 'content-type': 'application/json' }
        });
      }
      if (url.includes('/v1/blocks/01234567-89ab-cdef-0123-456789abcdef/children')) {
        return new Response(
          JSON.stringify({ results: [{ id: 'child-db-1111', type: 'child_database' }] }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      }
      if (url.includes('/v1/databases/child-db-1111')) {
        return new Response(
          JSON.stringify({
            title: [{ plain_text: '테스트 프로젝트 DB' }],
            properties: { Name: { type: 'title' } }
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      }
      return new Response('{}', { status: 404, headers: { 'content-type': 'application/json' } });
    }));

    const res = await testNotionConnection(
      'ntn_test',
      'https://app.notion.com/p/0123456789abcdef0123456789abcdef?source=copy_link'
    );
    expect(res.success).toBe(true);
    expect(res.databaseTitle).toBe('테스트 프로젝트 DB');
  });
});

describe('githubClient bidirectional sync', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('pulls issue updates, pushes local milestone to new issue, and closes issue cleanly', async () => {
    const requests: Array<{ url: string; method: string; body?: any }> = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      const method = init?.method || 'GET';
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;
      requests.push({ url, method, body });

      if (url.includes('/issues?') && method === 'GET') {
        return new Response(
          JSON.stringify([
            {
              id: 101,
              number: 12,
              title: '원격 업데이트된 제목',
              state: 'open',
              html_url: 'https://github.com/org/repo/issues/12',
              body: `### 📝 작업 브리핑\n원격 브리핑\n\n### ✅ 체크리스트\n- [x] 작업1\n\n${serializeHotaruMeta(
                baseMilestone({ id: 'M1', title: '원격 업데이트된 제목' })
              )}`,
              created_at: '2026-11-01T00:00:00Z',
              updated_at: '2026-11-05T00:00:00Z',
              closed_at: null,
              labels: [{ name: 'milestone', color: 'ededed' }]
            }
          ]),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      }

      if (url.endsWith('/issues') && method === 'POST') {
        return new Response(
          JSON.stringify({
            number: 13,
            html_url: 'https://github.com/org/repo/issues/13',
            updated_at: '2026-11-05T01:00:00Z'
          }),
          { status: 201, headers: { 'content-type': 'application/json' } }
        );
      }

      return new Response(
        JSON.stringify({
          number: 12,
          html_url: 'https://github.com/org/repo/issues/12',
          updated_at: '2026-11-05T01:00:00Z'
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );
    }));

    const m1 = baseMilestone({
      id: 'M1',
      githubIssueNumber: 12,
      baseSnapshot: createBaseSnapshot(baseMilestone())
    });
    const m2 = baseMilestone({
      id: 'M2',
      title: '신규 로컬 마일스톤',
      status: 'delayed',
      blockers: [
        {
          id: 'b-1',
          tag: '블로커 발생',
          category: '인프라',
          mention: 'DevOps',
          author: '김철수',
          message: '서버 할당 지연',
          createdAt: '2026-11-02',
          resolved: false
        }
      ]
    });

    const result = await syncGitHubBidirectional('ghp_test', 'org/repo', [m1, m2], '김철수', 'latest', true);
    expect(result.updatedCount).toBe(1);
    expect(result.pushedCount).toBeGreaterThanOrEqual(1);
    const syncedM1 = result.mergedMilestones.find(m => m.id === 'M1')!;
    expect(syncedM1.title).toBe('원격 업데이트된 제목');
    expect(syncedM1.briefing).toBe('원격 브리핑');

    const postReq = requests.find(r => r.method === 'POST' && r.url.endsWith('/issues'));
    expect(postReq).toBeDefined();
    expect(postReq?.body.labels).toContain('blocker');
    expect(postReq?.body.labels).not.toContain('horizon:delayed');
    const issuePatch = requests.find(r => r.method === 'PATCH' && r.url.endsWith('/issues/12'));
    expect(issuePatch).toBeDefined();
    expect(issuePatch?.body.labels).toBeUndefined();

    const closed = await closeGitHubIssue('ghp_test', 'org/repo', 12);
    expect(closed).toBe(true);
    expect(requests.some(r => r.method === 'PATCH' && r.body?.state === 'closed')).toBe(true);
  });

  it('normalizes GitHub repository URLs and gives clear private-repo 404 diagnostics', async () => {
    expect(cleanGitHubRepo('https://github.com/example-org/hotaru')).toBe('example-org/hotaru');
    expect(cleanGitHubRepo('https://github.com/example-org/hotaru.git')).toBe('example-org/hotaru');
    expect(cleanGitHubRepo('https://github.com/example-org/hotaru/issues')).toBe('example-org/hotaru');
    expect(cleanGitHubRepo('github.com/example-org/hotaru/')).toBe('example-org/hotaru');

    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ message: 'Not Found' }), {
      status: 404,
      headers: { 'content-type': 'application/json' }
    })));

    const noTokenRes = await testGitHubConnection('', 'https://github.com/example-org/hotaru');
    expect(noTokenRes.success).toBe(false);
    expect(noTokenRes.error).toContain('비공개(Private)');

    const withTokenRes = await testGitHubConnection('ghp_abc', 'https://github.com/example-org/hotaru');
    expect(withTokenRes.success).toBe(false);
    expect(withTokenRes.error).toContain('접근 권한');
  });

  it('uses @githubUser when linked, omits Synced from Hotaru footer, and resolves real GitHub assignee', () => {
    const m = baseMilestone({
      owner: '김철수',
      blockers: [
        {
          id: 'b-1',
          tag: '블로커 발생',
          category: 'API',
          mention: 'PM',
          author: '김철수',
          message: '대기 중',
          createdAt: '2026-11-26',
          resolved: false
        }
      ]
    });
    const bodyNoGh = formatGitHubIssueBody(m, [m]);
    expect(bodyNoGh).toContain('- **담당자**: 김철수');
    expect(bodyNoGh).not.toContain('@김철수');
    expect(bodyNoGh).not.toContain('@PM');
    expect(bodyNoGh).not.toContain('Synced from Hotaru');

    const bodyWithGh = formatGitHubIssueBody(m, [m], 'octocat');
    expect(bodyWithGh).toContain('- **담당자**: @octocat');

    expect(resolveGitHubAssigneeLogin(m, ['octocat', 'alice'], 'octocat')).toBe('octocat');
    expect(resolveGitHubAssigneeLogin(baseMilestone({ owner: 'alice' }), ['octocat', 'alice'], 'octocat')).toBe('alice');
  });

  it('skips GitHub issues without hotaru-meta unless already linked, but imports meta issues', async () => {
    const issue = (number: number, body: string) => ({
      id: 300 + number,
      number,
      title: `이슈 ${number}`,
      state: 'open',
      html_url: `https://github.com/org/repo/issues/${number}`,
      body,
      created_at: '2026-11-20T00:00:00Z',
      updated_at: '2026-11-20T00:00:00Z',
      closed_at: null,
      labels: []
    });
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url.includes('/issues?')) {
        return new Response(JSON.stringify([
          issue(3, '외부에서 생성된 일반 이슈'),
          issue(4, `연결된 일반 이슈`),
          issue(7, serializeHotaruMeta(baseMilestone({ id: 'M7', title: '이슈 7' })))
        ]), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      return new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } });
    }));

    const linked = baseMilestone({ id: 'M4', title: '이슈 4', githubIssueNumber: 4 });
    const result = await syncGitHubBidirectional('ghp_test', 'org/repo', [linked], '김철수', 'latest', false);
    const ids = result.mergedMilestones.map(m => m.id);
    expect(ids).not.toContain('m-gh-3');
    expect(ids).toContain('M4');
    expect(ids).toContain('M7');
    expect(result.importedCount).toBe(1);
  });

  it('previews GitHub pull and push changes without mutating before selection', async () => {
    const calls: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      const method = (init?.method || 'GET').toUpperCase();
      calls.push(`${method} ${url}`);
      if (url.endsWith('/user')) {
        return new Response(JSON.stringify({ login: 'octocat' }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      if (url.includes('/issues?')) {
        return new Response(JSON.stringify([
          {
            id: 201,
            number: 5,
            title: '원격 신규 이슈',
            state: 'open',
            html_url: 'https://github.com/org/repo/issues/5',
            body: `원격에서 생성됨

${serializeHotaruMeta(baseMilestone({ id: 'M5', title: '원격 신규 이슈' }))}`,
            created_at: '2026-11-26T00:00:00Z',
            updated_at: '2026-11-26T00:00:00Z',
            closed_at: null,
            assignee: { login: 'octocat' },
            labels: []
          },
          {
            id: 202,
            number: 6,
            title: 'gh CLI로 만든 일반 이슈',
            state: 'open',
            html_url: 'https://github.com/org/repo/issues/6',
            body: 'hotaru-meta 없음',
            created_at: '2026-11-26T00:00:00Z',
            updated_at: '2026-11-26T00:00:00Z',
            closed_at: null,
            labels: []
          }
        ]), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      return new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } });
    }));

    const localOnly = baseMilestone({ id: 'M9', title: '로컬 신규 작업' });
    const preview = await previewGitHubSync('ghp_test', 'org/repo', [localOnly], '김철수', 'latest');
    expect(preview.authenticatedUser?.login).toBe('octocat');
    expect(preview.pullItems).toHaveLength(1);
    expect(preview.pullItems[0].id).toBe('M5');
    expect(preview.pullItems.some(item => item.id === 'm-gh-6')).toBe(false);
    expect(preview.pushItems).toHaveLength(1);
    expect(calls.some(c => c.startsWith('POST ') || c.startsWith('PATCH '))).toBe(false);
  });
});

describe('Gantt milestone filtering (owner, feature, task)', () => {
  it('filters milestones by owner, feature category, and task state/id', () => {
    const list: Milestone[] = [
      baseMilestone({ id: 'M1', title: 'OAuth 기능 개발', owner: 'Alice', category: '기능 개발', subtasks: [{ id: '1', title: 'a', done: true }] }),
      baseMilestone({ id: 'M2', title: '동기화 버그 수정', owner: 'Bob', category: '버그 수정', status: 'at_risk', subtasks: [{ id: '2', title: 'b', done: false }] }),
      baseMilestone({ id: 'M3', title: '배포 릴리즈', owner: 'Alice', isDiamond: true, subtasks: [{ id: '3', title: 'c', done: false }] })
    ];

    expect(inferMilestoneCategory(list[2])).toBe('QA/릴리즈');
    expect(getFilteredMilestones(list, { searchQuery: '', filterOwner: 'Alice', filterFeature: 'all', filterTask: 'all' }).map(m => m.id)).toEqual(['M1', 'M3']);
    expect(getFilteredMilestones(list, { searchQuery: '', filterOwner: 'all', filterFeature: '버그 수정', filterTask: 'all' }).map(m => m.id)).toEqual(['M2']);
    expect(getFilteredMilestones(list, { searchQuery: '', filterOwner: 'all', filterFeature: 'all', filterTask: 'at_risk' }).map(m => m.id)).toEqual(['M2']);
    expect(getFilteredMilestones(list, { searchQuery: '', filterOwner: 'all', filterFeature: 'all', filterTask: 'completed' }).map(m => m.id)).toEqual(['M1']);
    expect(getFilteredMilestones(list, { searchQuery: '', filterOwner: 'all', filterFeature: 'all', filterTask: 'diamond' }).map(m => m.id)).toEqual(['M3']);
  });

  it('includes custom categories in options and unique filter list without duplicates', () => {
    const list: Milestone[] = [
      baseMilestone({ id: 'M1', title: '스킬 구현', owner: 'Alice', category: '전투 시스템' }),
      baseMilestone({ id: 'M2', title: '타격감 조정', owner: 'Bob', category: ' 전투 시스템 ' }),
      baseMilestone({ id: 'M3', title: '일반 작업', owner: 'Alice', category: '기능 개발' })
    ];

    const options = getCategoryOptions(list);
    expect(options).toContain('전투 시스템');
    expect(options.filter(c => c === '전투 시스템')).toHaveLength(1);
    expect(getUniqueCategories(list)).toEqual(['전투 시스템', '기능 개발']);
    expect(getFilteredMilestones(list, { searchQuery: '', filterOwner: 'all', filterFeature: '전투 시스템', filterTask: 'all' }).map(m => m.id)).toEqual(['M1', 'M2']);
  });
});

describe('linked GitHub issues', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('parses issue references the same way in the app and on the server', async () => {
    // @ts-expect-error Node ESM bridge core without .d.ts
    const core: any = await import('../../../server/hotaru-core.mjs');
    const cases: Array<[string, string, { repo: string; number: number } | null]> = [
      ['12', 'org/repo', { repo: 'org/repo', number: 12 }],
      ['#12', 'https://github.com/org/repo', { repo: 'org/repo', number: 12 }],
      ['other/lib#7', 'org/repo', { repo: 'other/lib', number: 7 }],
      ['https://github.com/other/lib/issues/9', '', { repo: 'other/lib', number: 9 }],
      ['12', '', null],
      ['not an issue', 'org/repo', null]
    ];
    for (const [input, repo, expected] of cases) {
      expect(parseGitHubIssueRef(input, repo)).toEqual(expected);
      expect(core.parseGitHubIssueRef(input, repo)).toEqual(expected);
    }
  });

  it('reads an issue for linking and refuses pull requests', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      const body = url.endsWith('/issues/5')
        ? { number: 5, title: '로그인 오류', state: 'closed', html_url: 'https://github.com/org/repo/issues/5' }
        : { number: 6, title: 'PR', state: 'open', html_url: 'https://github.com/org/repo/pull/6', pull_request: {} };
      return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
    }));

    const issue = await fetchLinkedGitHubIssue('ghp_test', 'org/repo', 5);
    expect(issue).toMatchObject({ repo: 'org/repo', number: 5, title: '로그인 오류', state: 'closed' });
    await expect(fetchLinkedGitHubIssue('ghp_test', 'org/repo', 6)).rejects.toThrow('Pull Request');
  });

  it('updates an issue without replacing its labels and only removes the blocker label', async () => {
    const requests: Array<{ method: string; url: string; body?: any }> = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      const method = init?.method || 'GET';
      requests.push({ method, url, body: init?.body ? JSON.parse(String(init.body)) : undefined });
      const data = method === 'PATCH'
        ? { number: 12, html_url: 'https://github.com/org/repo/issues/12', labels: [{ name: 'bug' }, { name: 'blocker' }] }
        : {};
      return new Response(JSON.stringify(data), { status: 200, headers: { 'content-type': 'application/json' } });
    }));

    await pushMilestoneToGitHub('ghp_test', 'org/repo', baseMilestone({ githubIssueNumber: 12 }), [], 'octocat');

    const patch = requests.find(r => r.method === 'PATCH');
    expect(patch?.body.labels).toBeUndefined();
    const removals = requests.filter(r => r.method === 'DELETE');
    expect(removals).toHaveLength(1);
    expect(removals[0].url).toMatch(/\/issues\/12\/labels\/blocker$/);
  });

  it('연결 이슈는 가져오기 제외', async () => {
    // @ts-expect-error Node ESM bridge core without .d.ts
    const core: any = await import('../../../server/hotaru-core.mjs');
    const issue = (number: number, metaId: string, subtaskTitle: string) => ({
      id: 400 + number,
      number,
      title: `이슈 ${number}`,
      state: 'open',
      html_url: `https://github.com/org/repo/issues/${number}`,
      body: `- [x] ${subtaskTitle}\n\n${serializeHotaruMeta(baseMilestone({ id: metaId, title: `이슈 ${number}` }))}`,
      created_at: '2026-11-20T00:00:00Z',
      updated_at: '2026-11-20T00:00:00Z',
      closed_at: null,
      labels: []
    });
    const requests: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      requests.push(`${(init?.method || 'GET').toUpperCase()} ${url}`);
      if (url.includes('/issues?')) {
        return new Response(JSON.stringify([
          issue(116, 'A10d', '다른 이슈의 서브태스크'),
          issue(114, 'A10d', 'ERD 초안 작성'),
          issue(72, 'M13', '흡수된 작업'),
          issue(80, 'M80', '새 작업')
        ]), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      return new Response('[]', { status: 200, headers: { 'content-type': 'application/json' } });
    }));

    const owner = baseMilestone({
      id: 'A10',
      title: '이슈 71',
      githubIssueNumber: 71,
      linkedGitHubIssues: [{ repo: 'ORG/Repo', number: 72, url: 'u', title: '이슈 72', state: 'open', linkedAt: 'now' }]
    });
    const duplicate = baseMilestone({
      id: 'A10d',
      title: '이슈 114',
      githubIssueNumber: 114,
      subtasks: [{ id: 'st-gh-1', title: 'ERD 초안 작성', done: true }]
    });
    duplicate.githubSyncedHash = computeMilestoneSyncHash(duplicate);
    duplicate.baseSnapshot = createBaseSnapshot(duplicate);
    const local = [owner, duplicate];

    const appPreview = await previewGitHubSync('ghp_test', 'https://github.com/org/repo', local, '김철수', 'latest');
    const serverPreview = await core.previewGitHubOnServer('ghp_test', 'org/repo', local, '김철수', 'latest');
    for (const preview of [appPreview, serverPreview]) {
      expect(preview.pullItems.map((item: { id: string }) => item.id)).toEqual(['M80']);
    }

    const appSync = await syncGitHubBidirectional('ghp_test', 'org/repo', local, '김철수', 'latest', false);
    const serverSync = await core.syncGitHubOnServer('ghp_test', 'org/repo', local, '김철수', 'latest', false);
    for (const result of [appSync, serverSync]) {
      expect(result.mergedMilestones.map((m: Milestone) => m.id)).toEqual(['A10', 'A10d', 'M80']);
      const a10d = result.mergedMilestones.find((m: Milestone) => m.id === 'A10d');
      expect(a10d.githubIssueNumber).toBe(114);
      expect(a10d.subtasks.map((s: { title: string }) => s.title)).not.toContain('다른 이슈의 서브태스크');
    }
    expect(requests.some(r => r.startsWith('POST ') || r.startsWith('PATCH '))).toBe(false);
  });

  it('preserves multi-owner assignees across hotaru-meta, 3-way merge, GitHub assignees, and Notion people', () => {
    const multi = baseMilestone({ owner: 'alice', owners: ['alice', 'bob'] });
    const parsedMeta = parseHotaruMeta(serializeHotaruMeta(multi));
    expect(parsedMeta?.owners).toEqual(['alice', 'bob']);
    expect(formatGitHubIssueBody(multi, [multi])).toContain('- **담당자**: alice, bob');
    expect(resolveGitHubAssigneeLogins(multi, ['octocat', 'alice', 'bob'], 'octocat')).toEqual(['alice', 'bob']);

    const snap = createBaseSnapshot(baseMilestone({ owner: 'alice' }));
    const merged = mergeFieldsThreeWay(
      snap,
      baseMilestone({ owner: 'alice', updatedAt: '2026-11-01T10:00:00Z' }),
      { owner: 'alice', owners: ['alice', 'bob'], updatedAt: '2026-11-02T10:00:00Z' },
      'latest'
    );
    expect(merged.conflicts).toEqual([]);
    expect(merged.changedFieldsFromRemote).toEqual(['owner']);
    expect(merged.merged.owner).toBe('alice');
    expect(merged.merged.owners).toEqual(['alice', 'bob']);

    const notionProps = extractNotionProperties(
      {
        이름: { type: 'title', title: [{ plain_text: '협업 작업' }] },
        담당자: { type: 'people', people: [{ name: '김철수' }, { name: '이영희' }] }
      },
      '기본값'
    );
    expect(notionProps.owner).toBe('김철수');
    expect(notionProps.owners).toEqual(['김철수', '이영희']);
  });
});
