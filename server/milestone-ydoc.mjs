/**
 * Field-level Yjs storage for milestones, shared by the app (src/crdt) and the sync server.
 *
 * Each milestone is a Y.Map of its fields, so two people editing different fields of the same
 * milestone while offline both keep their change after reconnecting. List fields are Y.Maps keyed
 * by item (subtask id, blocker id, plan doc path, issue, predecessor id) holding { r: rank, v: item },
 * so concurrent additions to the same list are kept as well. Editing the same field (or the same
 * list item) concurrently still keeps only one of the two values.
 *
 * The Yjs module is passed in by the caller: the server must use the instance y-websocket loads.
 */

export const MILESTONE_LIST_FIELDS = ['owners', 'subtasks', 'blockers', 'predecessors', 'planDocs', 'linkedGitHubIssues'];
const REQUIRED_LIST_FIELDS = new Set(['subtasks', 'blockers', 'predecessors']);
const RANK_STEP = 1024;

function listItemKey(field, item, index) {
  if (field === 'predecessors' || field === 'owners') return String(item);
  if (field === 'planDocs') return item?.path ? `path:${item.path}` : `@${index}`;
  if (field === 'linkedGitHubIssues') {
    return item?.repo && item?.number !== undefined ? `${String(item.repo).toLowerCase()}#${item.number}` : `@${index}`;
  }
  return item?.id ? String(item.id) : `@${index}`;
}

export function valuesEqual(a, b) {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (!valuesEqual(a[i], b[i])) return false;
    return true;
  }
  const aKeys = Object.keys(a).filter(k => a[k] !== undefined);
  const bKeys = Object.keys(b).filter(k => b[k] !== undefined);
  if (aKeys.length !== bKeys.length) return false;
  for (const k of aKeys) if (!valuesEqual(a[k], b[k])) return false;
  return true;
}

/** Drops undefined members so stored values match what JSON round trips produce. */
function toStoredValue(value) {
  return value === undefined ? undefined : JSON.parse(JSON.stringify(value));
}

function sortedListEntries(listMap) {
  return Array.from(listMap.entries())
    .filter(([, entry]) => entry && typeof entry === 'object' && 'v' in entry)
    .sort(([ka, a], [kb, b]) => (a.r - b.r) || (ka < kb ? -1 : ka > kb ? 1 : 0));
}

function readListField(Y, field, value) {
  if (!(value instanceof Y.Map)) return Array.isArray(value) ? value : undefined;
  const items = sortedListEntries(value).map(([, entry]) => entry.v);
  if (items.length === 0 && !REQUIRED_LIST_FIELDS.has(field)) return undefined;
  return items;
}

export function readMilestoneEntry(Y, entry) {
  if (!(entry instanceof Y.Map)) return entry && typeof entry === 'object' ? entry : null;
  const milestone = {};
  entry.forEach((value, key) => {
    if (MILESTONE_LIST_FIELDS.includes(key)) {
      const list = readListField(Y, key, value);
      if (list !== undefined) milestone[key] = list;
    } else if (value !== undefined) {
      milestone[key] = value;
    }
  });
  for (const field of REQUIRED_LIST_FIELDS) {
    if (!Array.isArray(milestone[field])) milestone[field] = [];
  }
  return milestone.id ? milestone : null;
}

/** All milestones in the map, in no particular order. */
export function readMilestones(Y, milestonesMap) {
  const result = [];
  milestonesMap.forEach(entry => {
    const milestone = readMilestoneEntry(Y, entry);
    if (milestone) result.push(milestone);
  });
  return result;
}

function writeListField(Y, listMap, field, items) {
  const nextItems = Array.isArray(items) ? items : [];
  const nextKeys = new Set();
  const keyed = nextItems.map((item, index) => {
    const key = listItemKey(field, item, index);
    nextKeys.add(key);
    return { key, item, existing: listMap.get(key) };
  });

  for (const key of Array.from(listMap.keys())) {
    if (!nextKeys.has(key)) listMap.delete(key);
  }

  // Keep each surviving item's rank while the order still holds; give new or moved items a rank
  // between their neighbours so a concurrent insertion elsewhere in the list keeps its place.
  let prevRank = -Infinity;
  keyed.forEach(({ key, item, existing }, i) => {
    const existingRank = existing && typeof existing.r === 'number' ? existing.r : undefined;
    let rank = existingRank;
    if (rank === undefined || rank <= prevRank) {
      let upper = Infinity;
      for (let j = i + 1; j < keyed.length; j++) {
        const r = keyed[j].existing?.r;
        if (typeof r === 'number' && r > prevRank) {
          upper = r;
          break;
        }
      }
      if (prevRank === -Infinity) rank = upper === Infinity ? 0 : upper - RANK_STEP;
      else rank = upper === Infinity ? prevRank + RANK_STEP : (prevRank + upper) / 2;
    }
    const value = toStoredValue(item);
    if (!existing || existing.r !== rank || !valuesEqual(existing.v, value)) {
      listMap.set(key, { r: rank, v: value });
    }
    prevRank = rank;
  });
}

function writeMilestoneFields(Y, entry, milestone) {
  for (const field of MILESTONE_LIST_FIELDS) {
    let listMap = entry.get(field);
    if (!(listMap instanceof Y.Map)) {
      listMap = new Y.Map();
      entry.set(field, listMap);
    }
    writeListField(Y, listMap, field, milestone[field]);
  }

  for (const key of Array.from(entry.keys())) {
    if (MILESTONE_LIST_FIELDS.includes(key)) continue;
    if (milestone[key] === undefined) entry.delete(key);
  }
  for (const [key, raw] of Object.entries(milestone)) {
    if (MILESTONE_LIST_FIELDS.includes(key) || raw === undefined) continue;
    const value = toStoredValue(raw);
    if (!valuesEqual(entry.get(key), value)) entry.set(key, value);
  }
}

/**
 * Writes only what differs from the stored state. With removeMissing, milestones absent from
 * `milestones` are deleted. Call inside a transaction.
 */
export function writeMilestones(Y, milestonesMap, milestones, { removeMissing = true } = {}) {
  const nextIds = new Set(milestones.map(m => m.id));
  if (removeMissing) {
    for (const id of Array.from(milestonesMap.keys())) {
      if (!nextIds.has(id)) milestonesMap.delete(id);
    }
  }
  for (const milestone of milestones) {
    let entry = milestonesMap.get(milestone.id);
    if (!(entry instanceof Y.Map)) {
      entry = new Y.Map();
      milestonesMap.set(milestone.id, entry);
    }
    writeMilestoneFields(Y, entry, milestone);
  }
}
