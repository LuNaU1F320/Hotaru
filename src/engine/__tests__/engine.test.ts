import { describe, it, expect } from 'vitest';
import { diffDays, addDays, parseDateMs, formatDateMs, calculateTimelineRange, getTodayStr } from '../dateUtils';
import { wouldCreateCycle } from '../cycleDetector';
import { propagateCascade } from '../cascadeEngine';
import { createSoftwareDevTemplate, createMarketingTemplate, createBlankProject } from '../../templates/sampleTemplates';
import { Milestone } from '../../types/milestone';

describe('Date Utilities & Dynamic Timeline Range', () => {
  it('correctly calculates day differences (continuous calendar)', () => {
    expect(diffDays('2026-11-11', '2026-11-18')).toBe(7);
    expect(diffDays('2026-11-18', '2026-11-11')).toBe(-7);
    expect(diffDays('2026-11-30', '2026-12-01')).toBe(1);
    expect(diffDays('2026-12-31', '2027-01-01')).toBe(1);
  });

  it('correctly adds and subtracts days', () => {
    expect(addDays('2026-11-11', 7)).toBe('2026-11-18');
    expect(addDays('2026-11-18', -7)).toBe('2026-11-11');
    expect(addDays('2026-11-30', 1)).toBe('2026-12-01');
  });

  it('returns valid YYYY-MM-DD for real today', () => {
    const today = getTodayStr();
    expect(today).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('calculates dynamic timeline bounds covering today and milestones', () => {
    const today = getTodayStr();
    const milestones = [
      { startDate: today, endDate: addDays(today, 10) },
      { startDate: addDays(today, 12), endDate: addDays(today, 25) }
    ];

    const range = calculateTimelineRange(milestones, addDays(today, 30));
    expect(range.startDate <= today).toBe(true);
    expect(range.totalDays).toBeGreaterThanOrEqual(40);
  });
});

describe('Cycle Detector', () => {
  const sampleMilestones: Milestone[] = [
    { id: 'M1', title: 'M1', owner: 'A', status: 'on_track', startDate: '2026-11-01', endDate: '2026-11-05', isDiamond: false, predecessors: [], subtasks: [], blockers: [] },
    { id: 'M2', title: 'M2', owner: 'B', status: 'on_track', startDate: '2026-11-06', endDate: '2026-11-10', isDiamond: false, predecessors: ['M1'], subtasks: [], blockers: [] },
    { id: 'M3', title: 'M3', owner: 'C', status: 'on_track', startDate: '2026-11-11', endDate: '2026-11-15', isDiamond: false, predecessors: ['M2'], subtasks: [], blockers: [] }
  ];

  it('detects self-loop as cycle', () => {
    expect(wouldCreateCycle(sampleMilestones, 'M1', 'M1')).toBe(true);
  });

  it('detects indirect cycle (M1 -> M2 -> M3 -> M1)', () => {
    expect(wouldCreateCycle(sampleMilestones, 'M1', 'M3')).toBe(true);
  });

  it('allows valid non-cyclic addition', () => {
    const branching: Milestone[] = [
      ...sampleMilestones,
      { id: 'M4', title: 'M4', owner: 'D', status: 'on_track', startDate: '2026-11-06', endDate: '2026-11-10', isDiamond: false, predecessors: ['M1'], subtasks: [], blockers: [] }
    ];
    expect(wouldCreateCycle(branching, 'M3', 'M4')).toBe(false);
  });
});

describe('Cascade Delay Engine', () => {
  it('propagates delay downstream preserving task durations', () => {
    const milestones: Milestone[] = [
      { id: 'M1', title: 'M1', owner: 'A', status: 'on_track', startDate: '2026-11-01', endDate: '2026-11-05', isDiamond: false, predecessors: [], subtasks: [], blockers: [] },
      { id: 'M2', title: 'M2', owner: 'B', status: 'on_track', startDate: '2026-11-06', endDate: '2026-11-10', isDiamond: false, predecessors: ['M1'], subtasks: [], blockers: [] },
      { id: 'M3', title: 'M3', owner: 'C', status: 'on_track', startDate: '2026-11-11', endDate: '2026-11-15', isDiamond: false, predecessors: ['M2'], subtasks: [], blockers: [] }
    ];

    const snapshot = {
      M1: { startDate: '2026-11-01', endDate: '2026-11-05' },
      M2: { startDate: '2026-11-06', endDate: '2026-11-10' },
      M3: { startDate: '2026-11-11', endDate: '2026-11-15' }
    };

    // Delay M1 by 3 days
    milestones[0].startDate = '2026-11-04';
    milestones[0].endDate = '2026-11-08';

    const cascadeResult = propagateCascade(milestones, ['M1'], snapshot);

    expect(milestones[1].startDate).toBe('2026-11-09');
    expect(milestones[1].endDate).toBe('2026-11-13');
    expect(cascadeResult['M2'].delta).toBe(3);

    expect(milestones[2].startDate).toBe('2026-11-14');
    expect(milestones[2].endDate).toBe('2026-11-18');
    expect(cascadeResult['M3'].delta).toBe(3);
  });
});

describe('Templates Generator', () => {
  it('creates software dev template with valid dates and predecessors', () => {
    const proj = createSoftwareDevTemplate('김철수');
    expect(proj.name).toBeDefined();
    expect(proj.milestones.length).toBe(6);
    expect(proj.members.some(m => m.name === '김철수')).toBe(true);
    expect(proj.milestones[1].predecessors).toContain('M1');
  });

  it('creates marketing template with valid structure', () => {
    const proj = createMarketingTemplate('이영희');
    expect(proj.milestones.length).toBe(4);
    expect(proj.members.some(m => m.name === '이영희')).toBe(true);
  });

  it('creates clean blank project', () => {
    const proj = createBlankProject('내 프로젝트', '2026-12-31', '홍길동');
    expect(proj.milestones.length).toBe(0);
    expect(proj.name).toBe('내 프로젝트');
    expect(proj.targetLaunchDate).toBe('2026-12-31');
  });
});

describe('Notion Database ID Formatter', () => {
  it('formats raw 32-character hex string into standard UUID', async () => {
    const { formatNotionDatabaseId } = await import('../../integrations/notionClient');
    const raw = '2b7c4d5e8f1a2b3c4d5e6f7a8b9c0d1e';
    expect(formatNotionDatabaseId(raw)).toBe('2b7c4d5e-8f1a-2b3c-4d5e-6f7a8b9c0d1e');
  });

  it('extracts database UUID from full Notion URL', async () => {
    const { formatNotionDatabaseId } = await import('../../integrations/notionClient');
    const url = 'https://www.notion.so/my-workspace/2b7c4d5e8f1a2b3c4d5e6f7a8b9c0d1e?v=123';
    expect(formatNotionDatabaseId(url)).toBe('2b7c4d5e-8f1a-2b3c-4d5e-6f7a8b9c0d1e');
  });
});
