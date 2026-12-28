import { describe, expect, it } from 'vitest';
import { computeGanttContentHash as frontendHash } from '../../services/ganttFile';
// @ts-expect-error Node ESM shared core has no .d.ts file
import { computeGanttContentHash as serverHash } from '../../../server/hotaru-core.mjs';
import {
  analyzeGanttServerConflict,
  buildDefaultMergeChoices,
  buildMergedMilestones
} from '../ganttSyncDiff';
import type { Milestone, ProjectData } from '../../types/milestone';

function makeMilestone(overrides: Partial<Milestone> & { id: string }): Milestone {
  return {
    title: `Task ${overrides.id}`,
    owner: '김철수',
    status: 'on_track',
    startDate: '2026-12-01',
    endDate: '2026-12-10',
    isDiamond: false,
    predecessors: [],
    subtasks: [],
    blockers: [],
    ...overrides
  };
}

function makeProject(milestones: Milestone[]): ProjectData {
  return {
    id: 'proj-1',
    name: 'Hotaru',
    description: '',
    targetLaunchDate: '2027-01-31',
    members: [],
    milestones,
    settings: { calendarMode: 'calendar', autoCascade: true },
    createdAt: '2026-12-01',
    updatedAt: '2026-12-28'
  };
}

describe('ganttSyncDiff & content hash', () => {
  it('produces identical hashes across frontend and server with CRLF normalization', () => {
    const lf = '{\n  "name": "Hotaru",\n  "milestones": []\n}\n';
    const crlf = lf.replace(/\n/g, '\r\n');
    expect(frontendHash(lf)).toBe(serverHash(lf));
    expect(frontendHash(crlf)).toBe(frontendHash(lf));
    expect(serverHash(crlf)).toBe(serverHash(lf));
  });

  it('ignores updatedAt-only differences but detects ganttOrder regression', () => {
    const mFile = makeMilestone({ id: 'M1', ganttOrder: 1000, updatedAt: '2026-12-24T00:00:00Z' });
    const mServerSame = makeMilestone({ id: 'M1', ganttOrder: 1000, updatedAt: '2026-12-28T08:54:00Z' });
    const mServerRegressed = makeMilestone({ id: 'M1', ganttOrder: 1, updatedAt: '2026-12-28T08:54:00Z' });

    const same = analyzeGanttServerConflict(makeProject([mFile]), [mServerSame]);
    expect(same.hasDifference).toBe(false);

    const diff = analyzeGanttServerConflict(makeProject([mFile]), [mServerRegressed]);
    expect(diff.hasDifference).toBe(true);
    expect(diff.modifiedCount).toBe(1);
    expect(diff.items[0].changedFields).toContain('ganttOrder');
  });

  it('detects ID-rename duplicates via githubIssueNumber and remaps predecessors on merge', () => {
    const fileA002 = makeMilestone({
      id: 'A002',
      title: '인증 리팩토링',
      githubIssueNumber: 42,
      ganttOrder: 1000
    });
    const fileChild = makeMilestone({
      id: 'A003',
      title: '후행 작업',
      predecessors: ['A002'],
      ganttOrder: 2000
    });

    const serverP3 = makeMilestone({
      id: 'P3',
      title: '인증 리팩토링',
      githubIssueNumber: 42,
      ganttOrder: 1
    });
    const serverChild = makeMilestone({
      id: 'A003',
      title: '후행 작업',
      predecessors: ['P3'],
      ganttOrder: 2
    });

    const analysis = analyzeGanttServerConflict(makeProject([fileA002, fileChild]), [serverP3, serverChild]);
    expect(analysis.hasDifference).toBe(true);
    expect(analysis.duplicatePairs).toHaveLength(1);
    expect(analysis.duplicatePairs[0].reason).toBe('github_issue');
    expect(analysis.duplicatePairs[0].fileMilestone.id).toBe('A002');
    expect(analysis.duplicatePairs[0].serverMilestone.id).toBe('P3');

    const choices = buildDefaultMergeChoices(analysis);
    const merged = buildMergedMilestones([fileA002, fileChild], [serverP3, serverChild], analysis, choices);
    expect(merged.map(m => m.id)).toEqual(['A002', 'A003']);
    expect(merged.find(m => m.id === 'A002')?.previousIds).toContain('P3');
    expect(merged.find(m => m.id === 'A003')?.predecessors).toEqual(['A002']);
  });
});
