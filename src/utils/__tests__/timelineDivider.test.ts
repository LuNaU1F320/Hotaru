import { describe, expect, it } from 'vitest';
import {
  DIVIDER_PRESETS,
  createDividerId,
  sanitizeDividers,
  sortDividers
} from '../timelineDivider';
import { calculateTimelineRange, addDays, getTodayStr } from '../../engine/dateUtils';
import {
  parseGanttFileContent,
  serializeProjectForGanttFile
} from '../../services/ganttFile';
import type { ProjectData } from '../../types/milestone';
// @ts-expect-error - plain Node module shared with the sync server
import { createDividerEntry, deleteDividerEntry, generateProjectBriefingMarkdown, updateDividerEntry } from '../../../server/hotaru-core.mjs';
// @ts-expect-error - plain Node module shared with the MCP server
import { registerHotaruMcpTools } from '../../../mcp/mcp-tools.mjs';

describe('timelineDivider utilities', () => {
  it('provides the 4 built-in presets (prototype, alpha, beta, release)', () => {
    expect(DIVIDER_PRESETS.map(p => p.id)).toEqual(['prototype', 'alpha', 'beta', 'release']);
    expect(DIVIDER_PRESETS.map(p => p.label)).toEqual(['프로토타입', '알파', '베타', '릴리즈']);
  });

  it('sanitizes, deduplicates IDs, and sorts dividers by date ascending', () => {
    const cleaned = sanitizeDividers([
      { id: 'd1', label: '베타', date: '2026-05-10', color: '#d97706', preset: 'beta' },
      { id: 'd1', label: '알파', date: '2026-04-01', color: 'invalid', preset: 'alpha' },
      { id: 'bad', label: '무효 날짜', date: '2026/01/01', color: '#000000' },
      { id: 'd2', label: 'QA 마감', date: '2026-04-20', color: '#E11D48' }
    ]);

    expect(cleaned).toHaveLength(3);
    expect(cleaned.map(d => d.label)).toEqual(['알파', 'QA 마감', '베타']);
    expect(cleaned[0].color).toBe('#0284c7'); // fallback to alpha preset color
    expect(cleaned[1].color).toBe('#e11d48');
    expect(new Set(cleaned.map(d => d.id)).size).toBe(3);
  });

  it('generates unique preset and custom divider IDs', () => {
    const first = createDividerId([], 'prototype');
    expect(first).toBe('div-prototype');
    const second = createDividerId([{ id: 'div-prototype' }], 'prototype');
    expect(second).toBe('div-prototype-2');
    expect(sortDividers([])).toEqual([]);
  });
});

describe('timeline range & gantt file persistence with dividers', () => {
  it('expands timeline bounds to cover divider dates outside milestone range', () => {
    const today = getTodayStr();
    const farFuture = addDays(today, 120);
    const bounds = calculateTimelineRange(
      [{ startDate: today, endDate: addDays(today, 10) }],
      addDays(today, 20),
      60,
      [farFuture]
    );
    const endOfRange = addDays(bounds.startDate, bounds.totalDays);
    expect(endOfRange >= farFuture).toBe(true);
  });

  it('round-trips dividers through .gantt file serialization and parsing', () => {
    const project: ProjectData = {
      id: 'proj-div-1',
      name: 'Divider Test',
      description: '',
      targetLaunchDate: '2026-06-30',
      dividers: [
        { id: 'div-prototype', label: '프로토타입', date: '2026-03-15', color: '#9333ea', preset: 'prototype' },
        { id: 'div-qa', label: 'QA 동결', date: '2026-06-10', color: '#e11d48' }
      ],
      members: [],
      milestones: [],
      settings: { calendarMode: 'calendar', autoCascade: true },
      createdAt: '2026-01-01',
      updatedAt: '2026-01-01'
    };

    const json = serializeProjectForGanttFile(project);
    const parsed = parseGanttFileContent(json);
    expect(parsed?.dividers).toEqual(project.dividers);
  });
});

describe('hotaru-core & MCP divider integration', () => {
  it('supports CRUD entries and includes dividers in project briefing markdown', () => {
    const r1 = createDividerEntry([], { preset: 'prototype', date: '2026-04-01' });
    expect(r1.divider.label).toBe('프로토타입');
    expect(r1.divider.color).toBe('#9333ea');

    const r2 = createDividerEntry(r1.dividers, { label: '사내 시연', date: '2026-04-15', color: '#e11d48' });
    expect(r2.dividers).toHaveLength(2);

    const r3 = updateDividerEntry(r2.dividers, r2.divider.id, { label: '임원 시연', date: '2026-04-18' });
    expect(r3.divider.label).toBe('임원 시연');
    expect(r3.divider.date).toBe('2026-04-18');

    const md = generateProjectBriefingMarkdown(
      'Hotaru',
      [
        {
          id: 'P1',
          title: '초기 프로토타입',
          owner: '민수',
          status: 'on_track',
          stage: 'done',
          startDate: '2026-03-20',
          endDate: '2026-03-31',
          subtasks: [],
          blockers: []
        }
      ],
      '2026-06-01',
      r3.dividers
    );
    expect(md).toContain('## 🚩 중간 태스크 구분선');
    expect(md).toContain('**프로토타입** (2026-04-01');
    expect(md).toContain('**임원 시연** (2026-04-18');
    expect(md).toContain('누적 마감 대상 1건 (완료 1건)');

    const r4 = deleteDividerEntry(r3.dividers, r1.divider.id);
    expect(r4.dividers).toHaveLength(1);
    expect(r4.dividers[0].label).toBe('임원 시연');
  });

  it('registers list_dividers and manage_dividers MCP tools and returns dividers in briefing', async () => {
    let dividers: ReturnType<typeof sanitizeDividers> = [];
    const registeredTools = new Map<string, (args: Record<string, unknown>) => Promise<unknown>>();
    const registeredResources = new Map<string, (uri: URL) => Promise<unknown>>();

    const fakeServer = {
      registerTool(name: string, _meta: unknown, handler: (args: Record<string, unknown>) => Promise<unknown>) {
        registeredTools.set(name, handler);
      },
      registerResource(name: string, _uri: string, _meta: unknown, handler: (uri: URL) => Promise<unknown>) {
        registeredResources.set(name, handler);
      }
    };

    const fakeBackend = {
      async listMilestones() {
        return [];
      },
      async listDividers() {
        return dividers;
      },
      async createDivider(input: Record<string, unknown>) {
        const res = createDividerEntry(dividers, input);
        dividers = res.dividers;
        return res;
      },
      async updateDivider(id: string, patch: Record<string, unknown>) {
        const res = updateDividerEntry(dividers, id, patch);
        dividers = res.dividers;
        return res;
      },
      async deleteDivider(id: string) {
        const res = deleteDividerEntry(dividers, id);
        dividers = res.dividers;
        return res;
      },
      async getBriefingMarkdown() {
        return generateProjectBriefingMarkdown('Hotaru', [], '2026-06-01', dividers);
      }
    };

    registerHotaruMcpTools(fakeServer, fakeBackend);

    expect(registeredTools.has('list_dividers')).toBe(true);
    expect(registeredTools.has('manage_dividers')).toBe(true);
    expect(registeredResources.has('all-dividers')).toBe(true);

    const manage = registeredTools.get('manage_dividers')!;
    const list = registeredTools.get('list_dividers')!;
    const briefing = registeredTools.get('get_project_briefing')!;

    await manage({ action: 'add', preset: 'alpha', date: '2026-05-01' });
    await manage({ action: 'add', label: 'QA 시작', date: '2026-05-12', color: '#e11d48' });

    const listRes = (await list({})) as { content: [{ text: string }] };
    expect(listRes.content[0].text).toContain('등록된 중간 태스크 구분선 2개');
    expect(listRes.content[0].text).toContain('알파');
    expect(listRes.content[0].text).toContain('QA 시작');

    const jsonBriefing = (await briefing({ format: 'json' })) as { content: [{ text: string }] };
    expect(jsonBriefing.content[0].text).toContain('"dividers"');
    expect(jsonBriefing.content[0].text).toContain('div-alpha');

    await manage({ action: 'update', dividerId: 'div-alpha', label: '알파 1차' });
    await manage({ action: 'delete', dividerId: 'div-alpha' });
    expect(dividers).toHaveLength(1);
    expect(dividers[0].label).toBe('QA 시작');
  });
});
