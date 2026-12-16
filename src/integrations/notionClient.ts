import {
  Milestone,
  MilestoneStatus,
  NotionPushPreviewItem,
  NotionSyncPreviewItem,
  NotionValidationResult,
  Subtask,
  SyncConflictPolicy
} from '../types/milestone';
import { universalFetch, HttpResponse } from './httpClient';
import { getTodayStr, addDays, diffDays } from '../engine/dateUtils';
import { propagateCascade } from '../engine/cascadeEngine';
import {
  computeMilestoneSyncHash,
  createBaseSnapshot
} from './briefingFormatter';
import { mergeFieldsThreeWay } from './threeWayMerge';
import {
  areOwnerListsEqual,
  buildOwnersFields,
  formatMilestoneOwners,
  getMilestoneOwners,
  normalizeOwnerList
} from '../utils/milestoneOwners';

export interface NotionTestResult {
  success: boolean;
  databaseTitle?: string;
  error?: string;
}

export interface NotionPage {
  id: string;
  url: string;
  last_edited_time?: string;
  properties: Record<string, any>;
}

export interface NotionBlock {
  id: string;
  type: string;
  has_children?: boolean;
  [key: string]: any;
}

export interface NotionSchemaMapping {
  titleProp: string;
  dateProp?: string;
  statusProp?: string;
  statusType?: 'status' | 'select';
  statusOptions: string[];
  ownerRichTextProp?: string;
  peopleProp?: string;
  milestoneIdProp?: string;
  githubUrlProp?: string;
}

export interface NotionIncomingCandidate {
  page: NotionPage;
  rawTitle: string;
  title: string;
  rawStartDate: string;
  rawEndDate: string;
  startDate: string;
  endDate: string;
  owner: string;
  owners?: string[];
  status: MilestoneStatus;
  briefing?: string;
  subtasks?: Subtask[];
}

const HOTARU_SYNC_MARKER = '[Hotaru Sync]';
// Blocks written before the Hotaru rename still count as the managed sync block.
const LEGACY_SYNC_MARKER = '[Horizon Sync]';
const isSyncMarkerText = (text: string): boolean => text.includes(HOTARU_SYNC_MARKER) || text.includes(LEGACY_SYNC_MARKER);

function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

/**
 * Rate-limited Notion API request queue (~3 req/sec) with 429 Retry-After backoff
 */
export class NotionRequestQueue {
  private lastRequestAt = 0;
  private chain: Promise<any> = Promise.resolve();

  constructor(
    private minIntervalMs = 350,
    private maxRetries = 3
  ) {}

  enqueue<T>(fn: () => Promise<HttpResponse<T>>): Promise<HttpResponse<T>> {
    const run = async (): Promise<HttpResponse<T>> => {
      for (let attempt = 0; attempt <= this.maxRetries; attempt++) {
        const now = Date.now();
        const waitMs = Math.max(0, this.minIntervalMs - (now - this.lastRequestAt));
        if (waitMs > 0) {
          await sleep(waitMs);
        }
        this.lastRequestAt = Date.now();

        const res = await fn();
        if (res.status !== 429 || attempt === this.maxRetries) {
          return res;
        }

        const retryAfterSec = Number(res.headers?.['retry-after'] || '0');
        const backoffMs =
          retryAfterSec > 0 ? retryAfterSec * 1000 : 500 * Math.pow(2, attempt);
        await sleep(backoffMs);
      }
      throw new Error('Notion API rate limit retry exhausted');
    };

    const next = this.chain.then(run, run);
    this.chain = next.catch(() => {});
    return next;
  }
}

export const notionQueue = new NotionRequestQueue(350, 3);

function buildNotionHeaders(token: string): Record<string, string> {
  return {
    Authorization: `Bearer ${token.trim()}`,
    'Notion-Version': '2022-06-28',
    'Content-Type': 'application/json'
  };
}

/**
 * Clean Notion Database ID (supports notion.so, app.notion.com/p/..., *.notion.site, or 32-char UUID)
 */
export function formatNotionDatabaseId(raw: string): string {
  const withoutQuery = raw.trim().split(/[?#]/)[0];
  const uuidMatch = withoutQuery.match(
    /([0-9a-fA-F]{8}-?[0-9a-fA-F]{4}-?[0-9a-fA-F]{4}-?[0-9a-fA-F]{4}-?[0-9a-fA-F]{12})(?:\/)?$/
  );
  let cleaned = uuidMatch ? uuidMatch[1].replace(/-/g, '') : withoutQuery.replace(/-/g, '');

  if (cleaned.length === 32 && /^[0-9a-fA-F]{32}$/.test(cleaned)) {
    return `${cleaned.slice(0, 8)}-${cleaned.slice(8, 12)}-${cleaned.slice(12, 16)}-${cleaned.slice(16, 20)}-${cleaned.slice(20)}`.toLowerCase();
  }
  return withoutQuery;
}

/**
 * Detect database column names and allowed options dynamically
 */
export function resolveNotionSchemaFromProperties(
  properties: Record<string, any> = {}
): NotionSchemaMapping {
  const mapping: NotionSchemaMapping = {
    titleProp: 'Name',
    statusOptions: []
  };

  for (const key of Object.keys(properties)) {
    const prop = properties[key];
    if (!prop) continue;
    const lower = key.toLowerCase();

    if (prop.type === 'title') {
      mapping.titleProp = key;
    } else if (prop.type === 'date' && !mapping.dateProp) {
      mapping.dateProp = key;
    } else if (prop.type === 'status' && !mapping.statusProp) {
      mapping.statusProp = key;
      mapping.statusType = 'status';
      mapping.statusOptions = (prop.status?.options || []).map((o: any) => o.name);
    } else if (prop.type === 'select' && !mapping.statusProp && (lower.includes('status') || lower.includes('상태'))) {
      mapping.statusProp = key;
      mapping.statusType = 'select';
      mapping.statusOptions = (prop.select?.options || []).map((o: any) => o.name);
    } else if (prop.type === 'people' && !mapping.peopleProp) {
      mapping.peopleProp = key;
    } else if (prop.type === 'rich_text') {
      if (lower.includes('담당') || lower.includes('owner') || lower.includes('assignee')) {
        mapping.ownerRichTextProp = key;
      } else if (lower === 'id' || lower.includes('마일스톤') || lower.includes('hotaru') || lower.includes('horizon')) {
        mapping.milestoneIdProp = key;
      }
    } else if (prop.type === 'url') {
      if (lower.includes('github') || lower.includes('이슈') || lower.includes('issue')) {
        mapping.githubUrlProp = key;
      }
    }
  }

  return mapping;
}

export async function resolveNotionSchema(
  token: string,
  rawDbId: string
): Promise<{ schema: NotionSchemaMapping; databaseTitle: string; resolvedDatabaseId: string }> {
  let dbId = formatNotionDatabaseId(rawDbId);
  let res = await notionQueue.enqueue(() =>
    universalFetch(`https://api.notion.com/v1/databases/${dbId}`, {
      headers: buildNotionHeaders(token)
    })
  );

  // If user pasted a Notion Page URL (e.g. app.notion.com/p/...) containing an inline database,
  // check the page and auto-resolve its first child_database block.
  if (!res.ok && (res.status === 404 || res.status === 400)) {
    const pageCheck = await notionQueue.enqueue(() =>
      universalFetch(`https://api.notion.com/v1/pages/${dbId}`, {
        headers: buildNotionHeaders(token)
      })
    );
    if (pageCheck.ok) {
      const blocks = await fetchBlockChildren(token, dbId);
      const childDb = blocks.find(b => b.type === 'child_database');
      if (childDb?.id) {
        dbId = childDb.id;
        res = await notionQueue.enqueue(() =>
          universalFetch(`https://api.notion.com/v1/databases/${dbId}`, {
            headers: buildNotionHeaders(token)
          })
        );
      } else {
        throw new Error(
          '입력하신 링크는 Notion 일반 페이지이며 내부 데이터베이스가 없습니다. 페이지 안에 데이터베이스(표/보드)를 만들거나 데이터베이스 자체 링크를 입력해주세요.'
        );
      }
    }
  }

  if (!res.ok) {
    if (res.status === 401) {
      throw new Error('Notion 통합 토큰(API Key)이 유효하지 않습니다. (401)');
    }
    if (res.status === 404) {
      throw new Error(
        'Notion 데이터베이스를 찾을 수 없거나 통합 앱 연결 권한이 없습니다. (404) — 해당 페이지 우측 상단 ••• > 연결(Connections)에서 통합 앱을 추가해주세요.'
      );
    }
    throw new Error(res.error || 'Notion 스키마 조회 실패');
  }

  const titleArray = res.data?.title || [];
  const databaseTitle =
    titleArray.map((t: any) => t.plain_text).join('') || 'Notion Database';
  const schema = resolveNotionSchemaFromProperties(res.data?.properties || {});

  return { schema, databaseTitle, resolvedDatabaseId: dbId };
}

/**
 * Test Notion connection and verify database access
 */
export async function testNotionConnection(
  token: string,
  rawDbId: string
): Promise<NotionTestResult> {
  try {
    const { databaseTitle } = await resolveNotionSchema(token, rawDbId);
    return {
      success: true,
      databaseTitle
    };
  } catch (err: any) {
    return {
      success: false,
      error: err?.message || 'Notion API 연결 실패'
    };
  }
}

/**
 * Fetch pages from Notion database via rate-limited queue
 */
export async function fetchNotionDatabasePages(
  token: string,
  rawDbId: string
): Promise<NotionPage[]> {
  const { resolvedDatabaseId: dbId } = await resolveNotionSchema(token, rawDbId);
  const res = await notionQueue.enqueue(() =>
    universalFetch<{ results: NotionPage[] }>(
      `https://api.notion.com/v1/databases/${dbId}/query`,
      {
        method: 'POST',
        headers: buildNotionHeaders(token),
        body: JSON.stringify({ page_size: 100 })
      }
    )
  );

  if (!res.ok || !res.data?.results) {
    throw new Error(res.error || 'Notion 데이터베이스 항목을 불러오지 못했습니다.');
  }

  return res.data.results;
}

function getPlainText(richText: any[] = []): string {
  return richText.map((t: any) => t.plain_text || '').join('').trim();
}

export async function fetchBlockChildren(
  token: string,
  blockId: string
): Promise<NotionBlock[]> {
  const res = await notionQueue.enqueue(() =>
    universalFetch<{ results: NotionBlock[] }>(
      `https://api.notion.com/v1/blocks/${blockId}/children?page_size=100`,
      {
        headers: buildNotionHeaders(token)
      }
    )
  );
  if (!res.ok || !Array.isArray(res.data?.results)) {
    return [];
  }
  return res.data.results;
}

/**
 * Extract briefing & to_do subtasks from Notion page blocks without touching user content
 */
export async function readHotaruSyncContentFromPage(
  token: string,
  pageId: string
): Promise<{ briefing: string; subtasks: Subtask[] }> {
  const topBlocks = await fetchBlockChildren(token, pageId);
  const subtasks: Subtask[] = [];
  let briefing = '';
  let count = 1;

  const markerBlock = topBlocks.find(b => {
    const text =
      b.type === 'toggle'
        ? getPlainText(b.toggle?.rich_text)
        : b.type === 'callout'
          ? getPlainText(b.callout?.rich_text)
          : '';
    return isSyncMarkerText(text);
  });

  const targetBlocks =
    markerBlock && markerBlock.has_children
      ? await fetchBlockChildren(token, markerBlock.id)
      : topBlocks;

  for (const block of targetBlocks) {
    if (block.type === 'to_do' && block.to_do) {
      const title = getPlainText(block.to_do.rich_text);
      if (title) {
        subtasks.push({
          id: `st-n-${count++}`,
          title,
          done: Boolean(block.to_do.checked)
        });
      }
    } else if (block.type === 'callout' && block.callout) {
      const txt = getPlainText(block.callout.rich_text);
      if (txt && !isSyncMarkerText(txt)) {
        briefing = txt.replace(/^브리핑:\s*/i, '').trim();
      }
    }
  }

  return { briefing, subtasks };
}

/**
 * Helper to extract values from diverse Notion property structures
 */
export function extractNotionProperties(
  props: Record<string, any>,
  defaultOwner: string,
  defaultOwners?: string[]
): {
  rawTitle: string;
  title: string;
  rawStartDate: string;
  rawEndDate: string;
  startDate: string;
  endDate: string;
  owner: string;
  owners?: string[];
  status: MilestoneStatus;
} {
  let rawTitle = '';
  let rawStartDate = '';
  let rawEndDate = '';
  let owner = defaultOwner;
  let owners: string[] | undefined =
    defaultOwners && defaultOwners.length > 1 ? normalizeOwnerList(defaultOwners) : undefined;
  let status: MilestoneStatus = 'on_track';

  for (const key of Object.keys(props)) {
    const p = props[key];
    if (!p) continue;
    const lowerKey = key.toLowerCase();

    if (p.type === 'title' && Array.isArray(p.title)) {
      rawTitle = p.title.map((t: any) => t.plain_text).join('').trim();
    } else if (p.type === 'date' && p.date) {
      rawStartDate = (p.date.start || '').slice(0, 10);
      rawEndDate = (p.date.end || p.date.start || '').slice(0, 10);
    } else if (p.type === 'status' && p.status) {
      const sName = (p.status.name || '').toLowerCase();
      if (sName.includes('완료') || sName.includes('done') || sName.includes('정상') || sName.includes('on_track') || sName.includes('on track')) {
        status = 'on_track';
      } else if (sName.includes('지연') || sName.includes('block') || sName.includes('delayed')) {
        status = 'delayed';
      } else if (sName.includes('위험') || sName.includes('주의') || sName.includes('risk')) {
        status = 'at_risk';
      }
    } else if (p.type === 'select' && p.select) {
      const sName = (p.select.name || '').toLowerCase();
      if (sName.includes('지연') || sName.includes('block') || sName.includes('delayed')) {
        status = 'delayed';
      } else if (sName.includes('위험') || sName.includes('주의') || sName.includes('risk')) {
        status = 'at_risk';
      }
    } else if (p.type === 'people' && p.people?.length > 0) {
      const names = normalizeOwnerList(p.people.map((person: any) => person?.name));
      if (names.length > 0) {
        owner = names[0];
        owners = names.length > 1 ? names : undefined;
      }
    } else if (
      p.type === 'rich_text' &&
      (lowerKey.includes('담당') || lowerKey.includes('owner') || lowerKey.includes('assignee'))
    ) {
      const txt = getPlainText(p.rich_text);
      if (txt) {
        const parsed = txt.includes(',') ? normalizeOwnerList(txt.split(',')) : [txt];
        if (parsed.length > 0) {
          owner = parsed[0];
          owners = parsed.length > 1 ? parsed : undefined;
        }
      }
    }
  }

  const today = getTodayStr();
  const title = rawTitle || '이름 없는 항목';
  const startDate = rawStartDate || today;
  const endDate = rawEndDate || addDays(startDate, 7);

  return {
    rawTitle,
    title,
    rawStartDate,
    rawEndDate,
    startDate,
    endDate,
    owner,
    ...(owners ? { owners } : {}),
    status
  };
}

/**
 * Pure validation & diff preview gate for incoming Notion candidates.
 * Never mutates currentMilestones directly.
 */
export function validateNotionIncomingChanges(
  candidates: NotionIncomingCandidate[],
  currentMilestones: Milestone[],
  policy: SyncConflictPolicy = 'latest'
): NotionValidationResult {
  const byNotionId = new Map<string, Milestone>();
  const usedIds = new Set<string>();
  for (const m of currentMilestones) {
    usedIds.add(m.id);
    if (m.notionPageId) byNotionId.set(m.notionPageId, m);
  }

  const items: NotionSyncPreviewItem[] = [];

  for (const c of candidates) {
    const existing = byNotionId.get(c.page.id);
    const validationErrors: string[] = [];
    const validationWarnings: string[] = [];

    if (!c.rawTitle.trim()) {
      validationErrors.push('Notion 페이지 제목이 비어 있습니다.');
    }
    if (c.rawStartDate && c.rawEndDate && diffDays(c.rawStartDate, c.rawEndDate) < 0) {
      validationErrors.push(`날짜 역전 오류: 시작일(${c.rawStartDate})이 종료일(${c.rawEndDate})보다 늦습니다.`);
    }

    if (existing) {
      const ownerFields = buildOwnersFields(
        c.owners && c.owners.length > 0 ? c.owners : [c.owner],
        Boolean(c.owners && c.owners.length > 1)
      );
      const remotePatch: Partial<Milestone> & { updatedAt?: string } = {
        title: c.title,
        startDate: c.startDate,
        endDate: c.endDate,
        owner: ownerFields.owner,
        owners: ownerFields.owners,
        status: c.status,
        ...(c.briefing !== undefined && c.briefing !== '' ? { briefing: c.briefing } : {}),
        ...(c.subtasks && c.subtasks.length > 0 ? { subtasks: c.subtasks } : {}),
        updatedAt: c.page.last_edited_time
      };

      const remoteCandidate: Milestone = {
        ...existing,
        ...remotePatch
      };
      const remoteHash = computeMilestoneSyncHash(remoteCandidate);

      if (existing.notionSyncedHash && existing.notionSyncedHash === remoteHash) {
        items.push({
          id: existing.id,
          notionPageId: c.page.id,
          notionPageUrl: c.page.url,
          notionLastEditedTime: c.page.last_edited_time,
          action: 'unchanged',
          validationErrors,
          validationWarnings,
          changedFields: [],
          proposedMilestone: existing,
          currentMilestone: existing
        });
        continue;
      }

      const mergeResult = mergeFieldsThreeWay(
        existing.baseSnapshot,
        existing,
        remotePatch,
        policy
      );

      const proposed: Milestone = {
        ...mergeResult.merged,
        notionPageId: c.page.id,
        notionPageUrl: c.page.url,
        notionLastEditedTime: c.page.last_edited_time,
        externalSyncSource: 'notion',
        updatedAt: c.page.last_edited_time || new Date().toISOString()
      };

      const changedFields = mergeResult.changedFieldsFromRemote.filter(field => {
        if (field === 'owner') {
          return !areOwnerListsEqual(getMilestoneOwners(existing), getMilestoneOwners(proposed));
        }
        return JSON.stringify((existing as any)[field]) !== JSON.stringify((proposed as any)[field]);
      });

      let cascadeImpact: Record<string, { delta: number; fromId: string }> | undefined;
      if (proposed.startDate !== existing.startDate || proposed.endDate !== existing.endDate) {
        const cloned: Milestone[] = JSON.parse(JSON.stringify(currentMilestones));
        const preDates: Record<string, { startDate: string; endDate: string }> = {};
        cloned.forEach(m => {
          preDates[m.id] = { startDate: m.startDate, endDate: m.endDate };
        });
        const idx = cloned.findIndex(m => m.id === existing.id);
        if (idx !== -1) {
          cloned[idx] = { ...proposed };
          const cascadeRes = propagateCascade(cloned, [existing.id], preDates);
          if (Object.keys(cascadeRes).length > 0) {
            cascadeImpact = cascadeRes;
            const maxDelta = Math.max(...Object.values(cascadeRes).map(v => v.delta));
            validationWarnings.push(
              `후행 마일스톤 ${Object.keys(cascadeRes).length}개 연쇄 지연 (+최대 ${maxDelta}일)`
            );
          }
        }
      }

      if (mergeResult.conflicts.length > 0) {
        validationWarnings.push(`3-Way 충돌 감지 (${mergeResult.conflicts.join(', ')})`);
      }

      const action: NotionSyncPreviewItem['action'] =
        mergeResult.conflicts.length > 0
          ? 'conflict'
          : changedFields.length === 0
            ? 'unchanged'
            : 'update';

      items.push({
        id: existing.id,
        notionPageId: c.page.id,
        notionPageUrl: c.page.url,
        notionLastEditedTime: c.page.last_edited_time,
        action,
        validationErrors,
        validationWarnings,
        changedFields,
        conflicts: mergeResult.conflicts,
        cascadeImpact,
        proposedMilestone: proposed,
        currentMilestone: existing
      });
    } else {
      const compactId = c.page.id.replace(/-/g, '');
      let newId = `m-notion-${compactId.slice(-12)}`;
      let suffix = 2;
      while (usedIds.has(newId)) {
        newId = `m-notion-${compactId.slice(-12)}-${suffix++}`;
      }
      usedIds.add(newId);
      const subtasks: Subtask[] =
        c.subtasks && c.subtasks.length > 0
          ? c.subtasks
          : [
              { id: 'st-n-1', title: '요구사항 검토 및 계획 수립', done: false },
              { id: 'st-n-2', title: '실행 및 피드백 반영', done: false },
              { id: 'st-n-3', title: '최종 검토 및 완료', done: false }
            ];

      const ownerFields = buildOwnersFields(
        c.owners && c.owners.length > 0 ? c.owners : [c.owner],
        Boolean(c.owners && c.owners.length > 1)
      );
      const proposed: Milestone = {
        id: newId,
        title: c.title,
        owner: ownerFields.owner,
        ...(ownerFields.owners ? { owners: ownerFields.owners } : {}),
        status: c.status,
        startDate: c.startDate,
        endDate: c.endDate,
        isDiamond:
          c.title.toLowerCase().includes('배포') ||
          c.title.toLowerCase().includes('launch') ||
          c.title.toLowerCase().includes('마일스톤'),
        predecessors: [],
        briefing: c.briefing || '',
        subtasks,
        blockers: [],
        notionPageId: c.page.id,
        notionPageUrl: c.page.url,
        notionLastEditedTime: c.page.last_edited_time,
        externalSyncSource: 'notion',
        updatedAt: c.page.last_edited_time || new Date().toISOString()
      };

      items.push({
        id: newId,
        notionPageId: c.page.id,
        notionPageUrl: c.page.url,
        notionLastEditedTime: c.page.last_edited_time,
        action: 'create',
        validationErrors,
        validationWarnings,
        changedFields: ['title', 'startDate', 'endDate', 'owner', 'status'],
        proposedMilestone: proposed
      });
    }
  }

  const pushItems: NotionPushPreviewItem[] = currentMilestones.map(m => {
    const localHash = computeMilestoneSyncHash(m);
    if (!m.notionPageId) {
      return {
        id: m.id,
        title: m.title,
        action: 'create',
        changedFields: ['신규 페이지 생성']
      };
    }
    if (m.notionSyncedHash !== localHash) {
      return {
        id: m.id,
        title: m.title,
        action: 'update',
        notionPageId: m.notionPageId,
        notionPageUrl: m.notionPageUrl,
        changedFields: ['로컬 변경사항 반영']
      };
    }
    return {
      id: m.id,
      title: m.title,
      action: 'unchanged',
      notionPageId: m.notionPageId,
      notionPageUrl: m.notionPageUrl,
      changedFields: []
    };
  });

  return {
    items,
    pushItems,
    summary: {
      total: items.length,
      create: items.filter(i => i.action === 'create').length,
      update: items.filter(i => i.action === 'update').length,
      conflict: items.filter(i => i.action === 'conflict').length,
      unchanged: items.filter(i => i.action === 'unchanged').length,
      pushCount: pushItems.filter(i => i.action !== 'unchanged').length,
      errorCount: items.reduce((sum, i) => sum + i.validationErrors.length, 0),
      warningCount: items.reduce((sum, i) => sum + i.validationWarnings.length, 0)
    },
    fetchedAt: new Date().toISOString()
  };
}

/**
 * Fetch Notion DB changes + selectively load blocks for edited pages + run validation gate
 */
export async function previewNotionChanges(
  token: string,
  rawDbId: string,
  currentMilestones: Milestone[],
  defaultOwner: string,
  policy: SyncConflictPolicy = 'latest'
): Promise<NotionValidationResult> {
  const pages = await fetchNotionDatabasePages(token, rawDbId);
  const existingByPage = new Map<string, Milestone>();
  currentMilestones.forEach(m => {
    if (m.notionPageId) existingByPage.set(m.notionPageId, m);
  });

  const candidates: NotionIncomingCandidate[] = [];

  for (const page of pages) {
    const existing = existingByPage.get(page.id);
    const props = extractNotionProperties(
      page.properties,
      existing?.owner || defaultOwner,
      existing ? getMilestoneOwners(existing) : undefined
    );
    const shouldFetchBlocks =
      !existing ||
      !existing.notionLastEditedTime ||
      existing.notionLastEditedTime !== page.last_edited_time;

    let briefing: string | undefined;
    let subtasks: Subtask[] | undefined;

    if (shouldFetchBlocks) {
      const blockContent = await readHotaruSyncContentFromPage(token, page.id);
      if (blockContent.briefing) briefing = blockContent.briefing;
      if (blockContent.subtasks.length > 0) subtasks = blockContent.subtasks;
    }

    candidates.push({
      page,
      ...props,
      briefing,
      subtasks
    });
  }

  return validateNotionIncomingChanges(candidates, currentMilestones, policy);
}

function buildHotaruToggleBlock(milestone: Milestone) {
  const children: any[] = [];

  if (milestone.briefing && milestone.briefing.trim()) {
    children.push({
      object: 'block',
      type: 'callout',
      callout: {
        icon: { type: 'emoji', emoji: '📝' },
        rich_text: [{ type: 'text', text: { content: `브리핑: ${milestone.briefing.trim()}` } }]
      }
    });
  }

  for (const st of milestone.subtasks || []) {
    children.push({
      object: 'block',
      type: 'to_do',
      to_do: {
        rich_text: [{ type: 'text', text: { content: st.title } }],
        checked: Boolean(st.done)
      }
    });
  }

  const activeBlockers = (milestone.blockers || []).filter(b => !b.resolved);
  for (const b of activeBlockers) {
    children.push({
      object: 'block',
      type: 'bulleted_list_item',
      bulleted_list_item: {
        rich_text: [
          {
            type: 'text',
            text: { content: `[${b.tag}] ${b.category}: ${b.message} (@${b.mention})` }
          }
        ]
      }
    });
  }

  if (children.length === 0) {
    children.push({
      object: 'block',
      type: 'paragraph',
      paragraph: {
        rich_text: [{ type: 'text', text: { content: `Hotaru 동기화 완료 (${milestone.id})` } }]
      }
    });
  }

  return {
    object: 'block',
    type: 'toggle',
    toggle: {
      rich_text: [
        {
          type: 'text',
          text: {
            content: `${HOTARU_SYNC_MARKER} ${milestone.id} · 상태: ${milestone.status} · 담당: ${formatMilestoneOwners(milestone)}`
          }
        }
      ],
      children
    }
  };
}

/**
 * Replace only the [Hotaru Sync] toggle/callout block on a Notion page so user notes stay intact
 */
export async function syncNotionHotaruBlocks(
  token: string,
  pageId: string,
  milestone: Milestone
): Promise<void> {
  const headers = buildNotionHeaders(token);
  const existingBlocks = await fetchBlockChildren(token, pageId);

  for (const block of existingBlocks) {
    const text =
      block.type === 'toggle'
        ? getPlainText(block.toggle?.rich_text)
        : block.type === 'callout'
          ? getPlainText(block.callout?.rich_text)
          : '';
    if (isSyncMarkerText(text)) {
      await notionQueue.enqueue(() =>
        universalFetch(`https://api.notion.com/v1/blocks/${block.id}`, {
          method: 'DELETE',
          headers
        })
      );
    }
  }

  const newToggle = buildHotaruToggleBlock(milestone);
  await notionQueue.enqueue(() =>
    universalFetch(`https://api.notion.com/v1/blocks/${pageId}/children`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({ children: [newToggle] })
    })
  );
}

function mapStatusToNotionOption(
  status: MilestoneStatus,
  allowedOptions: string[]
): string | null {
  if (allowedOptions.length === 0) return null;
  const targets: Record<MilestoneStatus, string[]> = {
    on_track: ['정상', 'on track', 'on_track', 'in progress', '진행 중', '완료', 'done'],
    at_risk: ['주의', '위험', 'at risk', 'at_risk', 'risk', '검토'],
    delayed: ['지연', 'delayed', 'blocked', 'blocker']
  };
  for (const keyword of targets[status]) {
    const matched = allowedOptions.find(opt => opt.toLowerCase().includes(keyword));
    if (matched) return matched;
  }
  return null;
}

/**
 * Push or export a milestone to Notion database (dynamic schema + safe block isolation)
 */
export async function pushMilestoneToNotion(
  token: string,
  rawDbId: string,
  milestone: Milestone,
  cachedSchema?: NotionSchemaMapping
): Promise<{
  pageId: string;
  pageUrl: string;
  lastEditedTime?: string;
  syncedHash: string;
}> {
  const headers = buildNotionHeaders(token);
  const resolved = cachedSchema
    ? { schema: cachedSchema, resolvedDatabaseId: formatNotionDatabaseId(rawDbId) }
    : await resolveNotionSchema(token, rawDbId);
  const schema = resolved.schema;
  const dbId = resolved.resolvedDatabaseId;

  const properties: Record<string, any> = {
    [schema.titleProp]: {
      title: [{ text: { content: milestone.title } }]
    }
  };

  if (schema.dateProp) {
    properties[schema.dateProp] = {
      date: {
        start: milestone.startDate,
        end: milestone.endDate !== milestone.startDate ? milestone.endDate : null
      }
    };
  }

  if (schema.statusProp && schema.statusType) {
    const mappedOption = mapStatusToNotionOption(milestone.status, schema.statusOptions);
    if (mappedOption) {
      properties[schema.statusProp] =
        schema.statusType === 'status'
          ? { status: { name: mappedOption } }
          : { select: { name: mappedOption } };
    }
  }

  if (schema.ownerRichTextProp) {
    properties[schema.ownerRichTextProp] = {
      rich_text: [{ text: { content: formatMilestoneOwners(milestone) } }]
    };
  }

  if (schema.milestoneIdProp) {
    properties[schema.milestoneIdProp] = {
      rich_text: [{ text: { content: milestone.id } }]
    };
  }

  if (schema.githubUrlProp && milestone.githubIssueUrl) {
    properties[schema.githubUrlProp] = {
      url: milestone.githubIssueUrl
    };
  }

  let pageId = milestone.notionPageId || '';
  let pageUrl = milestone.notionPageUrl || '';
  let lastEditedTime = milestone.notionLastEditedTime;

  if (pageId) {
    const res = await notionQueue.enqueue(() =>
      universalFetch(`https://api.notion.com/v1/pages/${pageId}`, {
        method: 'PATCH',
        headers,
        body: JSON.stringify({ properties })
      })
    );

    if (!res.ok) {
      throw new Error(res.error || 'Notion 페이지 수정에 실패했습니다.');
    }

    pageId = res.data.id;
    pageUrl = res.data.url;
    lastEditedTime = res.data.last_edited_time;
  } else {
    const res = await notionQueue.enqueue(() =>
      universalFetch(`https://api.notion.com/v1/pages`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          parent: { database_id: dbId },
          properties
        })
      })
    );

    if (!res.ok) {
      throw new Error(res.error || 'Notion 페이지 생성에 실패했습니다.');
    }

    pageId = res.data.id;
    pageUrl = res.data.url;
    lastEditedTime = res.data.last_edited_time;
  }

  await syncNotionHotaruBlocks(token, pageId, milestone);

  return {
    pageId,
    pageUrl,
    lastEditedTime,
    syncedHash: computeMilestoneSyncHash(milestone)
  };
}

/**
 * Push all or selected milestones to Notion database
 */
export async function pushSelectedToNotion(
  token: string,
  rawDbId: string,
  milestones: Milestone[],
  selectedIds?: string[]
): Promise<{ updatedMilestones: Milestone[]; pushedCount: number }> {
  const { schema, resolvedDatabaseId } = await resolveNotionSchema(token, rawDbId);
  const selectedSet = selectedIds ? new Set(selectedIds) : null;
  const updatedMilestones: Milestone[] = [];
  let pushedCount = 0;

  for (const m of milestones) {
    if (selectedSet && !selectedSet.has(m.id)) {
      updatedMilestones.push(m);
      continue;
    }
    const res = await pushMilestoneToNotion(token, resolvedDatabaseId, m, schema);
    const next: Milestone = {
      ...m,
      notionPageId: res.pageId,
      notionPageUrl: res.pageUrl,
      notionLastEditedTime: res.lastEditedTime || new Date().toISOString(),
      notionSyncedHash: res.syncedHash,
      externalSyncSource: m.externalSyncSource || 'notion'
    };
    next.baseSnapshot = createBaseSnapshot(next);
    updatedMilestones.push(next);
    pushedCount++;
  }

  return { updatedMilestones, pushedCount };
}

export async function pushAllToNotion(
  token: string,
  rawDbId: string,
  milestones: Milestone[]
): Promise<{ updatedMilestones: Milestone[]; pushedCount: number }> {
  return pushSelectedToNotion(token, rawDbId, milestones);
}

/**
 * Legacy immediate sync wrapper (kept for compatibility)
 */
export async function syncFromNotion(
  token: string,
  rawDbId: string,
  currentMilestones: Milestone[],
  defaultOwner: string
): Promise<{ mergedMilestones: Milestone[]; importedCount: number; updatedCount: number }> {
  const preview = await previewNotionChanges(token, rawDbId, currentMilestones, defaultOwner);
  const working = [...currentMilestones];
  let importedCount = 0;
  let updatedCount = 0;

  for (const item of preview.items) {
    if (item.validationErrors.length > 0 || item.action === 'unchanged') continue;
    const stamped: Milestone = {
      ...item.proposedMilestone,
      notionSyncedHash: computeMilestoneSyncHash(item.proposedMilestone),
      baseSnapshot: createBaseSnapshot(item.proposedMilestone)
    };
    const idx = working.findIndex(m => m.id === stamped.id);
    if (idx !== -1) {
      working[idx] = stamped;
      updatedCount++;
    } else {
      working.push(stamped);
      importedCount++;
    }
  }

  return {
    mergedMilestones: working,
    importedCount,
    updatedCount
  };
}
