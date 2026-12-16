import { describe, it, expect } from 'vitest';
import * as Y from 'yjs';
import { readMilestones, writeMilestones } from '../../../server/milestone-ydoc.mjs';
import { Milestone } from '../../types/milestone';

const ms = (id: string, overrides: Partial<Milestone> = {}): Milestone => ({
  id,
  title: `${id} 제목`,
  owner: 'PM',
  status: 'on_track',
  startDate: '2026-11-01',
  endDate: '2026-11-05',
  isDiamond: false,
  predecessors: [],
  subtasks: [{ id: `${id}-t1`, title: '첫 작업', done: false }],
  blockers: [],
  ...overrides
});

const mapOf = (doc: Y.Doc) => doc.getMap<unknown>('milestones');
const read = (doc: Y.Doc) => readMilestones(Y, mapOf(doc)).sort((a, b) => a.id.localeCompare(b.id));
const write = (doc: Y.Doc, list: Milestone[]) => doc.transact(() => writeMilestones(Y, mapOf(doc), list));
const find = (doc: Y.Doc, id: string) => read(doc).find(m => m.id === id)!;

/** Two replicas that start from the same state, then edit without exchanging updates. */
function offlinePair(initial: Milestone[]) {
  const a = new Y.Doc();
  write(a, initial);
  const b = new Y.Doc();
  Y.applyUpdate(b, Y.encodeStateAsUpdate(a));
  return {
    a,
    b,
    reconnect() {
      const fromA = Y.encodeStateAsUpdate(a, Y.encodeStateVector(b));
      const fromB = Y.encodeStateAsUpdate(b, Y.encodeStateVector(a));
      Y.applyUpdate(b, fromA);
      Y.applyUpdate(a, fromB);
    }
  };
}

describe('field-level milestone storage', () => {
  it('round-trips milestones unchanged', () => {
    const doc = new Y.Doc();
    const list = [
      ms('M1', { predecessors: ['M2'], briefing: '브리핑', baseSnapshot: { title: 't', startDate: 'a', endDate: 'b', status: 'on_track', owner: 'o', briefing: '', subtasksHash: 'h' } }),
      ms('M2', {
        linkedGitHubIssues: [{ repo: 'org/repo', number: 3, url: 'u', title: 'i', state: 'open', linkedAt: 'now' }],
        planDocs: [{ path: 'docs/a.md', shareBody: true, checkedCount: 0, totalCount: 1, contentHash: 'x' }]
      })
    ];
    write(doc, list);
    expect(read(doc)).toEqual(list);
  });

  it('writes nothing when the list has not changed', () => {
    const doc = new Y.Doc();
    const list = [ms('M1'), ms('M2')];
    write(doc, list);
    let updates = 0;
    doc.on('update', () => { updates += 1; });
    write(doc, read(doc));
    expect(updates).toBe(0);
  });

  it('keeps both offline edits to different fields of the same milestone', () => {
    const pair = offlinePair([ms('M1')]);
    write(pair.a, [{ ...find(pair.a, 'M1'), title: 'A가 바꾼 제목' }]);
    write(pair.b, [{ ...find(pair.b, 'M1'), endDate: '2026-11-20' }]);
    pair.reconnect();

    for (const doc of [pair.a, pair.b]) {
      expect(find(doc, 'M1')).toMatchObject({ title: 'A가 바꾼 제목', endDate: '2026-11-20' });
    }
  });

  it('keeps one value on both replicas when the same field is edited offline', () => {
    const pair = offlinePair([ms('M1')]);
    write(pair.a, [{ ...find(pair.a, 'M1'), owner: 'A' }]);
    write(pair.b, [{ ...find(pair.b, 'M1'), owner: 'B' }]);
    pair.reconnect();

    const owner = find(pair.a, 'M1').owner;
    expect(['A', 'B']).toContain(owner);
    expect(find(pair.b, 'M1').owner).toBe(owner);
  });

  it('keeps subtasks and blockers added offline on both sides, in the same order everywhere', () => {
    const pair = offlinePair([ms('M1')]);
    const base = find(pair.a, 'M1');
    write(pair.a, [{ ...base, subtasks: [...base.subtasks, { id: 'a-new', title: 'A 작업', done: false }] }]);
    const blocker = { id: 'b-1', tag: '블로커 발생' as const, category: '일반', mention: 'PM', author: 'B', message: '막힘', createdAt: 'now', resolved: false };
    write(pair.b, [{ ...base, subtasks: [...base.subtasks, { id: 'b-new', title: 'B 작업', done: false }], blockers: [blocker] }]);
    pair.reconnect();

    const merged = find(pair.a, 'M1');
    expect(merged.subtasks.map(s => s.id).sort()).toEqual(['M1-t1', 'a-new', 'b-new']);
    expect(merged.subtasks[0].id).toBe('M1-t1');
    expect(merged.blockers).toEqual([blocker]);
    expect(find(pair.b, 'M1')).toEqual(merged);
  });

  it('keeps a subtask toggled offline while the other side adds one', () => {
    const pair = offlinePair([ms('M1')]);
    const base = find(pair.a, 'M1');
    write(pair.a, [{ ...base, subtasks: [{ ...base.subtasks[0], done: true }] }]);
    write(pair.b, [{ ...base, subtasks: [...base.subtasks, { id: 'b-new', title: 'B 작업', done: false }] }]);
    pair.reconnect();

    expect(find(pair.a, 'M1').subtasks).toEqual([
      { id: 'M1-t1', title: '첫 작업', done: true },
      { id: 'b-new', title: 'B 작업', done: false }
    ]);
  });

  it('applies list reordering, field removal and milestone deletion', () => {
    const doc = new Y.Doc();
    const subtasks = ['s1', 's2', 's3'].map(id => ({ id, title: id, done: false }));
    write(doc, [ms('M1', { subtasks, stage: 'review' }), ms('M2')]);

    const { stage: _stage, ...withoutStage } = find(doc, 'M1');
    write(doc, [{ ...withoutStage, subtasks: [subtasks[2], subtasks[0], subtasks[1]] }]);

    expect(read(doc).map(m => m.id)).toEqual(['M1']);
    expect(find(doc, 'M1').stage).toBeUndefined();
    expect(find(doc, 'M1').subtasks.map(s => s.id)).toEqual(['s3', 's1', 's2']);
  });

  it('reads whole-value milestones stored by the v2 format', () => {
    const legacy = new Y.Doc();
    const legacyMap = legacy.getMap<unknown>('milestones');
    legacyMap.set('M1', ms('M1'));
    expect(readMilestones(Y, legacyMap)).toEqual([ms('M1')]);

    const migrated = new Y.Doc();
    write(migrated, readMilestones(Y, legacyMap));
    expect(read(migrated)).toEqual([ms('M1')]);
  });

  it('merges concurrent offline additions to multi-owner lists without breaking single-owner round-trips', () => {
    const pair = offlinePair([ms('M1', { owner: 'Alice' })]);
    const baseA = find(pair.a, 'M1');
    const baseB = find(pair.b, 'M1');
    write(pair.a, [{ ...baseA, owner: 'Alice', owners: ['Alice', 'Bob'] }]);
    write(pair.b, [{ ...baseB, owner: 'Alice', owners: ['Alice', 'Charlie'] }]);
    pair.reconnect();

    const mergedA = find(pair.a, 'M1');
    const mergedB = find(pair.b, 'M1');
    expect(mergedA.owners?.slice().sort()).toEqual(['Alice', 'Bob', 'Charlie']);
    expect(mergedB.owners).toEqual(mergedA.owners);
  });
});
