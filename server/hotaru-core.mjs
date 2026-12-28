/**
 * Hotaru Shared Core Engine (Node ESM)
 * Used by server/sync-server.js and mcp/hotaru-mcp-server.mjs so Node runtime
 * never depends on a TypeScript build step.
 */

export function getTodayStr() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/**
 * Deterministic 64-bit hex hash (dual FNV-1a) for .gantt file contents.
 * Keep in sync with src/services/ganttFile.ts so app and local sync server produce identical hashes.
 */
export function computeGanttContentHash(content) {
  const normalized = String(content ?? '').replace(/\r\n/g, '\n');
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < normalized.length; i++) {
    const ch = normalized.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193) >>> 0;
    h2 ^= ch + (i & 0xff);
    h2 = Math.imul(h2, 0x85ebca6b) >>> 0;
  }
  return `${h1.toString(16).padStart(8, '0')}${h2.toString(16).padStart(8, '0')}`;
}

// --- Multi-assignee helpers (keep in sync with src/utils/milestoneOwners.ts) ---
export const UNASSIGNED_OWNER = '미지정';

export function normalizeOwnerList(owners = []) {
  const seen = new Set();
  const cleaned = [];
  for (const raw of owners) {
    if (typeof raw !== 'string') continue;
    const name = raw.trim();
    if (!name || seen.has(name)) continue;
    seen.add(name);
    cleaned.push(name);
  }
  const concrete = cleaned.filter(name => name !== UNASSIGNED_OWNER);
  return concrete.length > 0 ? concrete : cleaned.length > 0 ? [UNASSIGNED_OWNER] : [];
}

export function getMilestoneOwners(milestone) {
  if (Array.isArray(milestone?.owners) && milestone.owners.length > 0) {
    const normalized = normalizeOwnerList(milestone.owners);
    if (normalized.length > 0) return normalized;
  }
  const single = String(milestone?.owner ?? '').trim();
  return single ? [single] : [];
}

export function formatMilestoneOwners(milestone, emptyLabel = UNASSIGNED_OWNER) {
  const owners = getMilestoneOwners(milestone);
  return owners.length > 0 ? owners.join(', ') : emptyLabel;
}

export function areOwnerListsEqual(a = [], b = []) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

export function buildOwnersFields(owners = [], keepSingleArray = false) {
  const normalized = normalizeOwnerList(owners).filter(name => name !== UNASSIGNED_OWNER);
  if (normalized.length === 0) return { owner: UNASSIGNED_OWNER, owners: undefined };
  return {
    owner: normalized[0],
    ...(normalized.length > 1 || keepSingleArray ? { owners: normalized } : { owners: undefined })
  };
}

export function applyOwnersFields(milestone, resolved) {
  const next = { ...milestone, owner: resolved.owner };
  if (resolved.owners && resolved.owners.length > 0) next.owners = resolved.owners;
  else delete next.owners;
  return next;
}

export function resolveOwnersPatch(current, patch = {}) {
  const hasOwners = 'owners' in patch;
  const hasOwner = 'owner' in patch;
  if (!hasOwners && !hasOwner) return null;
  if (hasOwners && patch.owners !== undefined) {
    return buildOwnersFields(patch.owners, Array.isArray(current?.owners));
  }
  const single = String(patch.owner ?? '').trim();
  if (!single || single === UNASSIGNED_OWNER) return { owner: UNASSIGNED_OWNER, owners: undefined };
  return {
    owner: single,
    ...(Array.isArray(current?.owners) ? { owners: [single] } : { owners: undefined })
  };
}

export function parseDateMs(str) {
  const [y, m, d] = String(str).split('-').map(Number);
  return Date.UTC(y, m - 1, d);
}

export function formatDateMs(ms) {
  const dt = new Date(ms);
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function addDays(dateStr, days) {
  return formatDateMs(parseDateMs(dateStr) + days * 86400000);
}

export function diffDays(dateA, dateB) {
  return Math.round((parseDateMs(dateB) - parseDateMs(dateA)) / 86400000);
}

export function buildSuccessorsMap(milestones) {
  const map = {};
  for (const m of milestones) map[m.id] = [];
  for (const m of milestones) {
    for (const pId of m.predecessors || []) {
      if (map[pId]) map[pId].push(m.id);
    }
  }
  return map;
}

/**
 * Returns null if acyclic, or an array representing the cycle path if adding (candidatePredId -> targetId) creates a cycle.
 */
export function findCyclePath(milestones, targetId, candidatePredId) {
  if (targetId === candidatePredId) return [targetId, targetId];
  const succMap = buildSuccessorsMap(milestones);
  const visited = new Set();
  const stack = [[targetId, [targetId]]];

  while (stack.length > 0) {
    const [curr, path] = stack.pop();
    if (curr === candidatePredId) {
      return [...path, targetId];
    }
    if (visited.has(curr)) continue;
    visited.add(curr);
    for (const next of succMap[curr] || []) {
      stack.push([next, [...path, next]]);
    }
  }
  return null;
}

export function wouldCreateCycle(milestones, targetId, candidatePredId) {
  return findCyclePath(milestones, targetId, candidatePredId) !== null;
}

export function propagateCascade(milestones, sourceIds, preChangeDates) {
  const byId = {};
  milestones.forEach(m => { byId[m.id] = m; });
  const succMap = buildSuccessorsMap(milestones);
  const queue = [...sourceIds];
  const cascadeEffects = {};
  let iterations = 0;
  const maxIterations = milestones.length * milestones.length + 50;

  while (queue.length > 0 && iterations < maxIterations) {
    iterations++;
    const currId = queue.shift();
    const curr = byId[currId];
    if (!curr) continue;

    for (const succId of succMap[currId] || []) {
      const succ = byId[succId];
      if (!succ) continue;
      const requiredStart = addDays(curr.endDate, 1);
      if (diffDays(succ.startDate, requiredStart) > 0) {
        const duration = Math.max(0, diffDays(succ.startDate, succ.endDate));
        succ.startDate = requiredStart;
        succ.endDate = succ.isDiamond ? requiredStart : addDays(requiredStart, duration);
        const origStart = preChangeDates[succId] ? preChangeDates[succId].startDate : succ.startDate;
        const totalDelta = diffDays(origStart, succ.startDate);
        if (totalDelta > 0) {
          cascadeEffects[succId] = { delta: totalDelta, fromId: currId };
        }
        queue.push(succId);
      }
    }
  }
  return cascadeEffects;
}

// --- Milestone ID validation (keep in sync with validateMilestoneId in src/utils/milestoneId.ts) ---
export function validateMilestoneId(raw, existingIds = [], ignoreId) {
  const trimmed = String(raw ?? '').trim();
  if (!trimmed) return 'ID를 입력하세요.';
  if (trimmed.length > 40) return 'ID는 40자 이하로 입력하세요.';
  if (/[\s|/\\]/.test(trimmed)) return 'ID에는 공백, |, /, \\ 문자를 사용할 수 없습니다.';
  if (existingIds.some(id => id !== ignoreId && id === trimmed)) {
    return `'${trimmed}' ID는 이미 사용 중입니다.`;
  }
  return null;
}

// --- Workflow stage (Kanban columns) ---
export const MILESTONE_STAGES = ['todo', 'in_progress', 'review', 'done'];

/** Same rule as getMilestoneStage in src/utils/milestoneStage.ts. */
export function deriveStage(m, today = getTodayStr()) {
  if (MILESTONE_STAGES.includes(m.stage)) return m.stage;
  const subtasks = m.subtasks || [];
  if (subtasks.length > 0 && subtasks.every(s => s.done)) return 'done';
  if (m.startDate && m.startDate <= today) return 'in_progress';
  return 'todo';
}

export function assertValidStage(stage) {
  if (stage === undefined) return;
  if (!MILESTONE_STAGES.includes(stage)) {
    throw new Error(`stage '${stage}'는 유효하지 않습니다. 허용값: ${MILESTONE_STAGES.join(', ')}`);
  }
}

// --- Development / release phase (prototype / alpha / beta / release) ---
export const MILESTONE_PHASES = ['prototype', 'alpha', 'beta', 'release'];

export function assertValidPhase(phase) {
  if (phase === undefined || phase === null) return;
  if (!MILESTONE_PHASES.includes(phase)) {
    throw new Error(`phase '${phase}'는 유효하지 않습니다. 허용값: ${MILESTONE_PHASES.join(', ')}`);
  }
}

// --- Timeline vertical date dividers (prototype / alpha / beta / release + custom) ---
export const DIVIDER_PRESETS = [
  { id: 'prototype', label: '프로토타입', color: '#9333ea' },
  { id: 'alpha', label: '알파', color: '#0284c7' },
  { id: 'beta', label: '베타', color: '#d97706' },
  { id: 'release', label: '릴리즈', color: '#059669' }
];
export const DIVIDER_PRESET_IDS = DIVIDER_PRESETS.map(p => p.id);
const DIVIDER_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const DIVIDER_COLOR_RE = /^#[0-9a-fA-F]{6}$/;
const MAX_TIMELINE_DIVIDERS = 100;

export function sortDividers(list) {
  return [...(list || [])].sort(
    (a, b) =>
      String(a.date).localeCompare(String(b.date)) ||
      String(a.label).localeCompare(String(b.label), 'ko') ||
      String(a.id).localeCompare(String(b.id))
  );
}

export function normalizeDividers(raw) {
  if (!Array.isArray(raw)) return [];
  const seen = new Set();
  const result = [];
  for (const item of raw) {
    if (result.length >= MAX_TIMELINE_DIVIDERS) break;
    if (!item || typeof item !== 'object') continue;
    const date = typeof item.date === 'string' ? item.date.trim() : '';
    if (!DIVIDER_DATE_RE.test(date)) continue;
    const presetMeta = DIVIDER_PRESETS.find(p => p.id === item.preset);
    const rawLabel = typeof item.label === 'string' ? item.label.trim() : '';
    const label = (rawLabel || presetMeta?.label || '').slice(0, 60);
    if (!label) continue;
    const rawId = typeof item.id === 'string' ? item.id.trim().slice(0, 60) : '';
    let id = rawId || `div-${result.length + 1}`;
    while (seen.has(id)) id = `${id}-${result.length + 1}`;
    seen.add(id);
    const color =
      typeof item.color === 'string' && DIVIDER_COLOR_RE.test(item.color.trim())
        ? item.color.trim().toLowerCase()
        : presetMeta?.color || '#4f46e5';
    result.push({
      id,
      label,
      date,
      color,
      ...(presetMeta ? { preset: presetMeta.id } : {})
    });
  }
  return sortDividers(result);
}

export function createDividerEntry(existingList, input = {}) {
  const existing = normalizeDividers(existingList);
  if (existing.length >= MAX_TIMELINE_DIVIDERS) {
    throw new Error(`구분선은 최대 ${MAX_TIMELINE_DIVIDERS}개까지 추가할 수 있습니다.`);
  }
  const date = typeof input.date === 'string' ? input.date.trim() : '';
  if (!DIVIDER_DATE_RE.test(date)) {
    throw new Error('날짜(date)는 YYYY-MM-DD 형식이어야 합니다.');
  }
  if (input.preset !== undefined && !DIVIDER_PRESET_IDS.includes(input.preset)) {
    throw new Error(`preset '${input.preset}'는 유효하지 않습니다. 허용값: ${DIVIDER_PRESET_IDS.join(', ')}`);
  }
  const presetMeta = DIVIDER_PRESETS.find(p => p.id === input.preset);
  const label = ((typeof input.label === 'string' ? input.label.trim() : '') || presetMeta?.label || '').slice(0, 60);
  if (!label) {
    throw new Error('구분선 이름(label) 또는 프리셋(preset)을 지정해야 합니다.');
  }
  const used = new Set(existing.map(d => d.id));
  const requestedId = typeof input.id === 'string' ? input.id.trim().slice(0, 60) : '';
  let id = requestedId && !used.has(requestedId) ? requestedId : '';
  if (!id) {
    const base = presetMeta ? `div-${presetMeta.id}` : `div-${Date.now().toString(36)}`;
    id = base;
    let seq = 2;
    while (used.has(id)) {
      id = `${base}-${seq++}`;
    }
  }
  const color =
    typeof input.color === 'string' && DIVIDER_COLOR_RE.test(input.color.trim())
      ? input.color.trim().toLowerCase()
      : presetMeta?.color || '#4f46e5';

  const divider = {
    id,
    label,
    date,
    color,
    ...(presetMeta ? { preset: presetMeta.id } : {})
  };
  return { divider, dividers: sortDividers([...existing, divider]) };
}

export function updateDividerEntry(existingList, id, patch = {}) {
  const existing = normalizeDividers(existingList);
  const target = existing.find(d => d.id === id);
  if (!target) {
    throw new Error(`구분선 '${id}'를 찾을 수 없습니다.`);
  }
  const nextDate = patch.date !== undefined ? String(patch.date).trim() : target.date;
  if (!DIVIDER_DATE_RE.test(nextDate)) {
    throw new Error('날짜(date)는 YYYY-MM-DD 형식이어야 합니다.');
  }
  const nextLabel = patch.label !== undefined ? String(patch.label).trim().slice(0, 60) : target.label;
  if (!nextLabel) {
    throw new Error('구분선 이름(label)은 비워둘 수 없습니다.');
  }
  const nextColor =
    patch.color !== undefined && DIVIDER_COLOR_RE.test(String(patch.color).trim())
      ? String(patch.color).trim().toLowerCase()
      : target.color;
  const nextPreset =
    patch.preset !== undefined
      ? (DIVIDER_PRESET_IDS.includes(patch.preset) ? patch.preset : undefined)
      : target.preset;

  const divider = {
    id: target.id,
    label: nextLabel,
    date: nextDate,
    color: nextColor,
    ...(nextPreset ? { preset: nextPreset } : {})
  };
  return {
    divider,
    dividers: sortDividers(existing.map(d => (d.id === id ? divider : d)))
  };
}

export function deleteDividerEntry(existingList, id) {
  const existing = normalizeDividers(existingList);
  const next = existing.filter(d => d.id !== id);
  if (next.length === existing.length) {
    throw new Error(`구분선 '${id}'를 찾을 수 없습니다.`);
  }
  return { deletedId: id, dividers: next };
}

// --- Gantt row ordering ---
export const GANTT_ORDER_STEP = 1000;
const MIN_ORDER_GAP = 1e-6;

function ganttIdNumber(m) {
  return parseInt(String(m.id || '').replace(/\D/g, ''), 10) || 0;
}

/** Keep in sync with sortByGanttOrder in src/utils/ganttOrder.ts. */
export function sortByGanttOrder(list) {
  return [...list].sort((a, b) => {
    const oa = typeof a.ganttOrder === 'number' && Number.isFinite(a.ganttOrder) ? a.ganttOrder : null;
    const ob = typeof b.ganttOrder === 'number' && Number.isFinite(b.ganttOrder) ? b.ganttOrder : null;
    if (oa !== null && ob !== null && oa !== ob) return oa - ob;
    if (oa !== null && ob === null) return -1;
    if (oa === null && ob !== null) return 1;
    return ganttIdNumber(a) - ganttIdNumber(b) || String(a.id).localeCompare(String(b.id));
  });
}

export function computeGanttOrderBetween(prev, next) {
  if (prev === undefined && next === undefined) return GANTT_ORDER_STEP;
  if (prev === undefined) return next - GANTT_ORDER_STEP;
  if (next === undefined) return prev + GANTT_ORDER_STEP;
  if (next - prev < MIN_ORDER_GAP) return null;
  return (prev + next) / 2;
}

export function planGanttMove(milestones, id, beforeId, now = new Date().toISOString()) {
  const sorted = sortByGanttOrder(milestones);
  const target = sorted.find(m => m.id === id);
  if (!target || beforeId === id) return null;

  const currentIdx = sorted.findIndex(m => m.id === id);
  const currentNext = sorted[currentIdx + 1]?.id ?? null;
  if (currentNext === beforeId) return null;

  const others = sorted.filter(m => m.id !== id);
  if (beforeId !== null && !others.some(m => m.id === beforeId)) return null;
  const insertAt = beforeId ? others.findIndex(m => m.id === beforeId) : others.length;

  const prev = others[insertAt - 1];
  const next = others[insertAt];
  const allRanked = others.every(m => typeof m.ganttOrder === 'number' && Number.isFinite(m.ganttOrder));

  const changes = new Map();
  let order = null;
  if (allRanked) {
    order = computeGanttOrderBetween(prev?.ganttOrder, next?.ganttOrder);
  }
  if (order === null) {
    const ordered = [...others.slice(0, insertAt), target, ...others.slice(insertAt)];
    ordered.forEach((m, i) => {
      const r = (i + 1) * GANTT_ORDER_STEP;
      if (m.id === id) order = r;
      else if (m.ganttOrder !== r) changes.set(m.id, { ganttOrder: r });
    });
  }
  changes.set(id, { ganttOrder: order, updatedAt: now });

  return sortByGanttOrder(
    milestones.map(m => {
      const patch = changes.get(m.id);
      return patch ? { ...m, ...patch } : m;
    })
  );
}

export function deterministicHash(input) {
  let h1 = 0x811c9dc5;
  let h2 = 0x811c9dc5 ^ 0x9e3779b9;
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch + i;
    h2 = Math.imul(h2, 0x01000193);
  }
  return (h1 >>> 0).toString(16).padStart(8, '0') + (h2 >>> 0).toString(16).padStart(8, '0');
}

export function computeSubtasksHash(subtasks) {
  const normalized = (subtasks || []).map(st => ({
    title: String(st.title || '').trim(),
    done: Boolean(st.done)
  }));
  return deterministicHash(JSON.stringify(normalized));
}

export function computeMilestoneSyncHash(m) {
  const owners = getMilestoneOwners(m);
  const normalized = {
    title: (m.title || '').trim(),
    owner: owners[0] ?? '',
    owners,
    status: m.status,
    startDate: m.startDate,
    endDate: m.endDate,
    isDiamond: Boolean(m.isDiamond),
    predecessors: [...(m.predecessors || [])].sort(),
    briefing: (m.briefing || '').trim(),
    subtasks: (m.subtasks || []).map(s => ({ title: s.title.trim(), done: Boolean(s.done) })),
    blockers: (m.blockers || []).map(b => ({
      tag: b.tag,
      category: b.category,
      message: b.message.trim(),
      resolved: Boolean(b.resolved)
    }))
  };
  return deterministicHash(JSON.stringify(normalized));
}

export function createBaseSnapshot(m) {
  const owners = getMilestoneOwners(m);
  return {
    title: (m.title || '').trim(),
    startDate: m.startDate,
    endDate: m.endDate,
    status: m.status,
    owner: owners[0] ?? (m.owner || '').trim(),
    ...(owners.length > 1 || (Array.isArray(m.owners) && m.owners.length > 0) ? { owners } : {}),
    briefing: (m.briefing || '').trim(),
    subtasksHash: computeSubtasksHash(m.subtasks || [])
  };
}

export function serializeHotaruMeta(m) {
  const owners = getMilestoneOwners(m);
  const payload = {
    id: m.id,
    startDate: m.startDate,
    endDate: m.endDate,
    status: m.status,
    owner: owners[0] ?? m.owner,
    ...(owners.length > 1 ? { owners } : {}),
    isDiamond: Boolean(m.isDiamond),
    predecessors: m.predecessors || [],
    ...(m.updatedAt ? { updatedAt: m.updatedAt } : {}),
    ...(m.notionPageId ? { notionPageId: m.notionPageId } : {})
  };
  return `<!-- hotaru-meta\n${JSON.stringify(payload, null, 2)}\n-->`;
}

export function parseHotaruMeta(body) {
  if (!body) return null;
  const match = body.match(/<!--\s*(?:hotaru|horizon)-meta\s*([\s\S]*?)-->/i);
  if (!match) return null;
  try {
    const parsed = JSON.parse(match[1].trim());
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

export function extractBriefingFromMarkdown(body) {
  if (!body) return '';
  const withoutMeta = body.replace(/<!--\s*(?:hotaru|horizon)-meta[\s\S]*?-->/gi, '').trim();
  if (!withoutMeta) return '';
  const header = '### 📝 작업 브리핑';
  const idx = withoutMeta.indexOf(header);
  if (idx !== -1) {
    const after = withoutMeta.slice(idx + header.length).trim();
    const next = after.search(/\n###\s+/);
    return (next !== -1 ? after.slice(0, next) : after).trim();
  }
  return withoutMeta
    .split('\n')
    .filter(line => {
      const t = line.trim();
      return !/^[-*]\s+\[[ xX]\]\s+/.test(t) && !/^\*Synced from (Hotaru|Project Horizon)\*$/i.test(t);
    })
    .join('\n')
    .trim();
}

export function formatGitHubIssueBody(m, allMilestones = [], resolvedAssignee) {
  const parts = [];
  if (m.briefing && m.briefing.trim()) {
    parts.push(`### 📝 작업 브리핑\n${m.briefing.trim()}`);
  }
  const predNames = (m.predecessors || []).map(pid => {
    const found = allMilestones.find(item => item.id === pid);
    return found ? `${pid} (${found.title})` : pid;
  });
  const resolvedList = Array.isArray(resolvedAssignee)
    ? resolvedAssignee.map(s => String(s || '').trim()).filter(Boolean)
    : resolvedAssignee && String(resolvedAssignee).trim()
      ? [String(resolvedAssignee).trim()]
      : [];
  const ghUser = String(m.githubAssignee || '').trim();
  const ownerDisplay =
    resolvedList.length > 0
      ? resolvedList.map(u => `@${u}`).join(', ')
      : ghUser
        ? `@${ghUser}`
        : formatMilestoneOwners(m);
  const sched = [
    '### 📅 마일스톤 일정',
    `- **ID**: \`${m.id}\``,
    `- **기간**: ${m.startDate} ~ ${m.endDate}`,
    `- **담당자**: ${ownerDisplay}`,
    `- **상태**: ${m.status}`
  ];
  if (predNames.length > 0) sched.push(`- **선행 작업**: ${predNames.join(', ')}`);
  parts.push(sched.join('\n'));

  if (m.subtasks?.length > 0) {
    parts.push(
      ['### ✅ 체크리스트', ...m.subtasks.map(st => `- [${st.done ? 'x' : ' '}] ${st.title}`)].join('\n')
    );
  }
  if (m.blockers?.length > 0) {
    parts.push(
      [
        '### ⚠️ 블로커 목록',
        ...m.blockers.map(b => `- [${b.resolved ? '해결됨' : '진행중'}] **${b.category}**: ${b.message} (${b.mention})`)
      ].join('\n')
    );
  }
  parts.push(serializeHotaruMeta(m));
  return parts.join('\n\n');
}

export function generateProjectBriefingMarkdown(projectName, milestones, targetLaunchDate, dividers = []) {
  const today = getTodayStr();
  const total = milestones.length;
  let totalSub = 0;
  let doneSub = 0;
  const activeBlockers = [];

  for (const m of milestones) {
    totalSub += (m.subtasks || []).length;
    doneSub += (m.subtasks || []).filter(s => s.done).length;
    for (const b of m.blockers || []) {
      if (!b.resolved && b.tag === '블로커 발생') {
        activeBlockers.push({ milestoneId: m.id, title: m.title, ...b });
      }
    }
  }

  const pct = totalSub > 0 ? Math.round((doneSub / totalSub) * 100) : 0;
  const delayed = milestones.filter(m => m.status === 'delayed');
  const atRisk = milestones.filter(m => m.status === 'at_risk');
  const maxEnd = total > 0
    ? milestones.reduce((max, m) => (m.endDate > max ? m.endDate : max), milestones[0].endDate)
    : today;

  const dueThisWeek = milestones.filter(m => {
    const d = diffDays(today, m.endDate);
    return d >= 0 && d <= 7;
  });

  const phaseCounts = { prototype: 0, alpha: 0, beta: 0, release: 0 };
  let hasAnyPhase = false;
  for (const m of milestones) {
    if (MILESTONE_PHASES.includes(m.phase)) {
      phaseCounts[m.phase]++;
      hasAnyPhase = true;
    }
  }

  const lines = [
    `# Project Briefing: ${projectName}`,
    `- **기준일**: ${today}${targetLaunchDate ? ` | **목표 출시일**: ${targetLaunchDate}` : ''} | **예상 완료일**: ${maxEnd}`,
    `- **전체 마일스톤**: ${total}개 | **서브태스크 진척률**: ${pct}% (${doneSub}/${totalSub})`,
    `- **상태 요약**: 정상 ${total - delayed.length - atRisk.length} / 주의 ${atRisk.length} / 지연 ${delayed.length}`,
    ...(hasAnyPhase
      ? [`- **태스크 단계**: 프로토타입 ${phaseCounts.prototype} / 알파 ${phaseCounts.alpha} / 베타 ${phaseCounts.beta} / 릴리즈 ${phaseCounts.release}`]
      : []),
    ''
  ];

  const normalizedDividers = normalizeDividers(dividers);
  if (normalizedDividers.length > 0) {
    lines.push('## 🚩 중간 태스크 구분선');
    for (const d of normalizedDividers) {
      const remain = diffDays(today, d.date);
      const dDay = remain === 0 ? 'D-Day' : remain > 0 ? `D-${remain}` : `D+${Math.abs(remain)}`;
      const dueByDivider = milestones.filter(m => m.endDate && m.endDate <= d.date);
      const doneByDivider = dueByDivider.filter(m => deriveStage(m, today) === 'done').length;
      lines.push(
        `- **${d.label}** (${d.date}, ${dDay}) — 누적 마감 대상 ${dueByDivider.length}건 (완료 ${doneByDivider}건)`
      );
    }
    lines.push('');
  }

  if (activeBlockers.length > 0) {
    lines.push('## 🚨 미해결 블로커');
    for (const b of activeBlockers.slice(0, 6)) {
      lines.push(`- **[${b.milestoneId}] ${b.title}** (${b.category}, @${b.mention}): ${b.message}`);
    }
    lines.push('');
  }

  if (dueThisWeek.length > 0) {
    lines.push('## 📅 금주 마감 (7일 이내)');
    for (const m of dueThisWeek) {
      lines.push(`- **[${m.id}] ${m.title}** (~${m.endDate}, 담당: ${formatMilestoneOwners(m)}, 상태: ${m.status})`);
    }
    lines.push('');
  }

  const priorityQueue = milestones
    .filter(m => m.status !== 'on_track' || (m.subtasks || []).some(s => !s.done))
    .sort((a, b) => {
      const score = x => (x.status === 'delayed' ? 0 : x.status === 'at_risk' ? 1 : 2);
      return score(a) - score(b) || a.endDate.localeCompare(b.endDate);
    })
    .slice(0, 5);

  if (priorityQueue.length > 0) {
    lines.push('## ⚡ 우선 작업 큐');
    for (const m of priorityQueue) {
      lines.push(`1. [${m.id}] ${m.title} (${m.status}, 마감 ${m.endDate}, 담당 ${formatMilestoneOwners(m)})`);
    }
  }

  return lines.join('\n').trim();
}

export function mergeFieldsThreeWay(base, appItem, remotePatch, policy = 'latest') {
  const conflicts = [];
  const changedFieldsFromRemote = [];
  const changedFieldsFromApp = [];
  let merged = {
    ...appItem,
    subtasks: [...(appItem.subtasks || [])],
    blockers: [...(appItem.blockers || [])],
    predecessors: [...(appItem.predecessors || [])],
    ...(Array.isArray(appItem.owners) ? { owners: [...appItem.owners] } : {})
  };
  const baseline = base || createBaseSnapshot(appItem);

  const resolveConflict = (field, appVal, remoteVal) => {
    conflicts.push(field);
    if (policy === 'app') return appVal;
    if (policy === 'remote') return remoteVal;
    const appTime = appItem.updatedAt ? Date.parse(appItem.updatedAt) : 0;
    const remoteTime = remotePatch.updatedAt ? Date.parse(remotePatch.updatedAt) : 0;
    return remoteTime >= appTime ? remoteVal : appVal;
  };

  for (const field of ['title', 'startDate', 'endDate', 'status', 'briefing']) {
    if (remotePatch[field] === undefined) continue;
    const baseVal = baseline[field] ?? '';
    const appVal = appItem[field] ?? '';
    const remVal = remotePatch[field] ?? '';
    const appChanged = appVal !== baseVal;
    const remChanged = remVal !== baseVal;
    if (appChanged) changedFieldsFromApp.push(field);
    if (remChanged) changedFieldsFromRemote.push(field);
    if (remChanged && !appChanged) merged[field] = remVal;
    else if (remChanged && appChanged && remVal !== appVal) {
      merged[field] = resolveConflict(field, appVal, remVal);
    }
  }

  if (remotePatch.owners !== undefined || remotePatch.owner !== undefined) {
    const baseOwners = getMilestoneOwners(baseline);
    const appOwners = getMilestoneOwners(appItem);
    const remOwners = remotePatch.owners !== undefined
      ? normalizeOwnerList(remotePatch.owners)
      : getMilestoneOwners({ owner: remotePatch.owner ?? '' });
    const appChanged = !areOwnerListsEqual(appOwners, baseOwners);
    const remChanged = !areOwnerListsEqual(remOwners, baseOwners);
    if (appChanged) changedFieldsFromApp.push('owner');
    if (remChanged) changedFieldsFromRemote.push('owner');
    let chosenOwners = null;
    if (remChanged && !appChanged) chosenOwners = remOwners;
    else if (remChanged && appChanged && !areOwnerListsEqual(remOwners, appOwners)) {
      chosenOwners = resolveConflict('owner', appOwners, remOwners);
    }
    if (chosenOwners !== null) {
      const keepArray = Array.isArray(appItem.owners) || Array.isArray(remotePatch.owners) || chosenOwners.length > 1;
      merged = applyOwnersFields(merged, buildOwnersFields(chosenOwners, keepArray));
    }
  }

  if (remotePatch.subtasks !== undefined) {
    const appH = computeSubtasksHash(appItem.subtasks || []);
    const remH = computeSubtasksHash(remotePatch.subtasks);
    const appChanged = appH !== baseline.subtasksHash;
    const remChanged = remH !== baseline.subtasksHash;
    if (appChanged) changedFieldsFromApp.push('subtasks');
    if (remChanged) changedFieldsFromRemote.push('subtasks');
    if (remChanged && !appChanged) merged.subtasks = remotePatch.subtasks;
    else if (remChanged && appChanged && remH !== appH) {
      merged.subtasks = resolveConflict('subtasks', appItem.subtasks, remotePatch.subtasks);
    }
  }

  return { merged, conflicts, changedFieldsFromRemote, changedFieldsFromApp };
}

// --- Node HTTP Fetch + GitHub & Notion Bridge Helpers ---

async function nodeFetchJson(url, options = {}) {
  const res = await fetch(url, options);
  const headers = {};
  res.headers.forEach((v, k) => { headers[k.toLowerCase()] = v; });
  const ct = res.headers.get('content-type') || '';
  const data = ct.includes('application/json') ? await res.json() : await res.text();
  return {
    ok: res.ok,
    status: res.status,
    headers,
    data,
    error: res.ok ? undefined : (typeof data === 'object' && data?.message) || `HTTP ${res.status}`
  };
}

class NodeNotionQueue {
  constructor(minIntervalMs = 350, maxRetries = 3) {
    this.minIntervalMs = minIntervalMs;
    this.maxRetries = maxRetries;
    this.lastAt = 0;
    this.chain = Promise.resolve();
  }
  enqueue(fn) {
    const run = async () => {
      for (let attempt = 0; attempt <= this.maxRetries; attempt++) {
        const wait = Math.max(0, this.minIntervalMs - (Date.now() - this.lastAt));
        if (wait > 0) await new Promise(r => setTimeout(r, wait));
        this.lastAt = Date.now();
        const res = await fn();
        if (res.status !== 429 || attempt === this.maxRetries) return res;
        const retryAfter = Number(res.headers?.['retry-after'] || '0');
        const backoff = retryAfter > 0 ? retryAfter * 1000 : 500 * Math.pow(2, attempt);
        await new Promise(r => setTimeout(r, backoff));
      }
      throw new Error('Notion rate limit exhausted');
    };
    const next = this.chain.then(run, run);
    this.chain = next.catch(() => {});
    return next;
  }
}

const nodeNotionQueue = new NodeNotionQueue(350, 3);

export function cleanRepo(repo) {
  const stripped = String(repo || '')
    .trim()
    .replace(/^(?:https?:\/\/)?(?:www\.)?github\.com\//i, '')
    .replace(/\.git$/i, '')
    .replace(/^\/+|\/+$/g, '');
  const parts = stripped.split('/').filter(Boolean);
  return parts.length >= 2 ? `${parts[0]}/${parts[1]}` : stripped;
}

/**
 * Accepts "12", "#12", "owner/repo#12" or an issue URL. A bare number uses defaultRepo.
 * Keep in sync with parseGitHubIssueRef in src/integrations/githubClient.ts.
 */
export function parseGitHubIssueRef(input, defaultRepo) {
  const text = String(input ?? '').trim();
  const urlMatch = text.match(/github\.com\/([^/\s]+)\/([^/\s]+)\/(?:issues|pull)\/(\d+)/i);
  if (urlMatch) {
    return { repo: `${urlMatch[1]}/${urlMatch[2].replace(/\.git$/i, '')}`, number: Number(urlMatch[3]) };
  }
  const refMatch = text.match(/^([\w.-]+\/[\w.-]+)#(\d+)$/);
  if (refMatch) return { repo: refMatch[1], number: Number(refMatch[2]) };
  const numberMatch = text.match(/^#?(\d+)$/);
  const repo = cleanRepo(defaultRepo || '');
  if (numberMatch && repo.includes('/')) return { repo, number: Number(numberMatch[1]) };
  return null;
}

/** Reads one issue for linking; pull requests are refused. */
export async function fetchLinkedGitHubIssueOnServer(token, repo, issueNumber) {
  const cleaned = cleanRepo(repo);
  const res = await nodeFetchJson(`https://api.github.com/repos/${cleaned}/issues/${issueNumber}`, {
    headers: {
      Accept: 'application/vnd.github.v3+json',
      'User-Agent': 'Hotaru',
      ...(token && token.trim() ? { Authorization: `Bearer ${token.trim()}` } : {})
    }
  });
  if (!res.ok || !res.data || typeof res.data !== 'object') {
    if (res.status === 404) throw new Error(`${cleaned}#${issueNumber} 이슈를 찾을 수 없거나 접근 권한이 없습니다.`);
    throw new Error(res.error || `GitHub 이슈 조회 실패 (HTTP ${res.status})`);
  }
  if (res.data.pull_request) {
    throw new Error(`${cleaned}#${issueNumber}은 Pull Request입니다. 이슈만 연결할 수 있습니다.`);
  }
  return {
    repo: cleaned,
    number: res.data.number,
    url: res.data.html_url,
    title: res.data.title,
    state: res.data.state === 'closed' ? 'closed' : 'open',
    refreshedAt: new Date().toISOString()
  };
}

const BLOCKER_LABEL = 'blocker';

function hasActiveBlocker(milestone) {
  return (milestone.blockers || []).some(b => !b.resolved && b.tag === '블로커 발생');
}

/** Labels attached only when Hotaru creates an issue; status lives in the hotaru-meta block. */
function buildNewIssueLabels(milestone) {
  const labels = ['milestone', milestone.isDiamond ? 'release' : 'task'];
  if (hasActiveBlocker(milestone)) labels.push(BLOCKER_LABEL);
  return labels;
}

/**
 * Updates leave the issue's other labels alone: only the blocker label is added or removed.
 * Best effort, so a label failure does not fail the issue update itself.
 */
async function syncBlockerLabelOnServer(cleaned, headers, issueNumber, milestone, currentLabels = []) {
  const wantsLabel = hasActiveBlocker(milestone);
  const hasLabel = (currentLabels || []).some(l => String(l?.name || '').toLowerCase() === BLOCKER_LABEL);
  if (wantsLabel === hasLabel) return;
  const labelsUrl = `https://api.github.com/repos/${cleaned}/issues/${issueNumber}/labels`;
  try {
    await (wantsLabel
      ? nodeFetchJson(labelsUrl, { method: 'POST', headers, body: JSON.stringify({ labels: [BLOCKER_LABEL] }) })
      : nodeFetchJson(`${labelsUrl}/${BLOCKER_LABEL}`, { method: 'DELETE', headers }));
  } catch {}
}

function deriveGitHubIssueState(milestone) {
  const subtasks = milestone.subtasks || [];
  const hasSubtasks = subtasks.length > 0;
  const allDone = hasSubtasks && subtasks.every(s => s.done);
  if (allDone && milestone.status === 'on_track' && !hasActiveBlocker(milestone)) {
    return 'closed';
  }
  return 'open';
}

export async function fetchAuthenticatedGitHubUserOnServer(token) {
  if (!token || !token.trim()) return null;
  try {
    const res = await nodeFetchJson('https://api.github.com/user', {
      headers: {
        Accept: 'application/vnd.github.v3+json',
        'User-Agent': 'Hotaru',
        Authorization: `Bearer ${token.trim()}`
      }
    });
    if (res.ok && res.data?.login) {
      return { login: res.data.login, name: res.data.name || undefined };
    }
  } catch {}
  return null;
}

async function fetchRepoAssigneesOnServer(token, repo) {
  if (!token || !token.trim()) return [];
  const cleaned = cleanRepo(repo);
  try {
    const res = await nodeFetchJson(`https://api.github.com/repos/${cleaned}/assignees?per_page=100`, {
      headers: {
        Accept: 'application/vnd.github.v3+json',
        'User-Agent': 'Hotaru',
        Authorization: `Bearer ${token.trim()}`
      }
    });
    if (res.ok && Array.isArray(res.data)) {
      return res.data.map(u => u.login).filter(Boolean);
    }
  } catch {}
  return [];
}

function resolveGitHubAssigneesOnServer(milestone, repoAssignees = [], authenticatedLogin = null) {
  const lowerMap = new Map(repoAssignees.map(l => [l.toLowerCase(), l]));
  const matched = [];
  const pushUnique = login => {
    if (login && !matched.includes(login)) matched.push(login);
  };
  for (const owner of getMilestoneOwners(milestone)) {
    const resolved = lowerMap.get(owner.trim().toLowerCase());
    if (resolved) pushUnique(resolved);
  }
  const explicit = String(milestone.githubAssignee || '').trim();
  if (explicit) {
    const resolvedExplicit = lowerMap.get(explicit.toLowerCase()) || (repoAssignees.length === 0 ? explicit : undefined);
    if (resolvedExplicit) pushUnique(resolvedExplicit);
    return matched;
  }
  if (matched.length > 0) return matched;
  if (authenticatedLogin) {
    return [lowerMap.get(authenticatedLogin.toLowerCase()) || authenticatedLogin];
  }
  return [];
}

export async function pushMilestoneToGitHubOnServer(token, repo, milestone, allMilestones = [], assigneeLogin) {
  const cleaned = cleanRepo(repo);
  const headers = {
    Accept: 'application/vnd.github.v3+json',
    'User-Agent': 'Hotaru',
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token.trim()}` } : {})
  };
  let resolvedAssignees = Array.isArray(assigneeLogin)
    ? assigneeLogin.filter(Boolean)
    : assigneeLogin
      ? [assigneeLogin]
      : [];
  if (assigneeLogin === undefined && token && token.trim()) {
    const [authUser, repoAssignees] = await Promise.all([
      fetchAuthenticatedGitHubUserOnServer(token),
      fetchRepoAssigneesOnServer(token, cleaned)
    ]);
    resolvedAssignees = resolveGitHubAssigneesOnServer(milestone, repoAssignees, authUser?.login);
  }
  const body = formatGitHubIssueBody(milestone, allMilestones, resolvedAssignees);
  const state = deriveGitHubIssueState(milestone);
  const assigneesPayload = resolvedAssignees.length > 0 ? { assignees: resolvedAssignees } : {};

  if (milestone.githubIssueNumber) {
    const res = await nodeFetchJson(`https://api.github.com/repos/${cleaned}/issues/${milestone.githubIssueNumber}`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({ title: milestone.title, body, state, ...assigneesPayload })
    });
    if (res.ok) {
      await syncBlockerLabelOnServer(cleaned, headers, res.data.number, milestone, res.data.labels);
      return {
        issueNumber: res.data.number,
        issueUrl: res.data.html_url,
        updatedAt: res.data.updated_at,
        syncedHash: computeMilestoneSyncHash(milestone),
        assigneeLogin: res.data.assignee?.login || res.data.assignees?.[0]?.login || resolvedAssignees[0]
      };
    }
    if (res.status !== 404 && res.status !== 410) {
      throw new Error(res.error || 'GitHub 이슈 업데이트 실패');
    }
  }

  const res = await nodeFetchJson(`https://api.github.com/repos/${cleaned}/issues`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ title: milestone.title, body, labels: buildNewIssueLabels(milestone), ...assigneesPayload })
  });
  if (!res.ok) throw new Error(res.error || 'GitHub 이슈 생성 실패');
  if (state === 'closed' && res.data?.number) {
    await nodeFetchJson(`https://api.github.com/repos/${cleaned}/issues/${res.data.number}`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({ state: 'closed' })
    });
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
 * Issues that only serve as references to a task are never imported or used to overwrite one:
 * an issue attached through linkedGitHubIssues, or one whose hotaru-meta id names a task that already
 * tracks a different, still-listed issue. A task's own githubIssueNumber always takes precedence.
 * Keep in sync with isReferenceOnlyGitHubIssue in src/integrations/githubClient.ts.
 */
export function isReferenceOnlyGitHubIssue(issueNumber, metaId, milestones, repo, listedIssueNumbers) {
  if (milestones.some(m => m.githubIssueNumber === issueNumber)) return false;
  const repoKey = cleanRepo(repo).toLowerCase();
  return milestones.some(
    m =>
      (m.linkedGitHubIssues || []).some(l => l.number === issueNumber && cleanRepo(l.repo || '').toLowerCase() === repoKey) ||
      Boolean(metaId && m.id === metaId && m.githubIssueNumber && m.githubIssueNumber !== issueNumber && listedIssueNumbers.has(m.githubIssueNumber))
  );
}

export async function syncGitHubOnServer(token, repo, currentMilestones, defaultOwner = 'Hotaru', policy = 'latest', pushLocalChanges = true) {
  const cleaned = cleanRepo(repo);
  const headers = {
    Accept: 'application/vnd.github.v3+json',
    'User-Agent': 'Hotaru',
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token.trim()}` } : {})
  };
  const [issuesRes, authUser, repoAssignees] = await Promise.all([
    nodeFetchJson(`https://api.github.com/repos/${cleaned}/issues?state=all&per_page=100`, { headers }),
    fetchAuthenticatedGitHubUserOnServer(token),
    fetchRepoAssigneesOnServer(token, cleaned)
  ]);
  if (!issuesRes.ok || !Array.isArray(issuesRes.data)) {
    throw new Error(issuesRes.error || 'GitHub 이슈 조회 실패');
  }
  const issues = issuesRes.data.filter(i => !i.pull_request);
  const listedIssueNumbers = new Set(issues.map(i => i.number));
  const working = JSON.parse(JSON.stringify(currentMilestones));
  const today = getTodayStr();
  const matched = new Set();
  let importedCount = 0;
  let updatedCount = 0;
  let pushedCount = 0;

  for (const issue of issues) {
    const meta = parseHotaruMeta(issue.body);
    const subtasks = [];
    let stCount = 1;
    for (const line of String(issue.body || '').split('\n')) {
      const m = line.match(/^[-*]\s+\[([ xX])\]\s+(.+)$/);
      if (m) subtasks.push({ id: `st-gh-${stCount++}`, title: m[2].trim(), done: m[1].toLowerCase() === 'x' });
    }
    const briefing = extractBriefingFromMarkdown(issue.body);
    if (isReferenceOnlyGitHubIssue(issue.number, meta?.id, working, repo, listedIssueNumbers)) continue;
    const idx = working.findIndex(m => m.githubIssueNumber === issue.number || (meta?.id && m.id === meta.id && !matched.has(m.id)));
    // Issues created outside Hotaru (no hotaru-meta) are not imported as new milestones.
    if (idx === -1 && !meta) continue;
    const isClosed = issue.state === 'closed';
    const labels = (issue.labels || []).map(l => l.name.toLowerCase());
    const status = meta?.status || (isClosed ? 'on_track' : labels.some(n => n.includes('blocker') || n === 'horizon:delayed') ? 'delayed' : labels.some(n => n.includes('risk')) ? 'at_risk' : 'on_track');
    const issueAssignees = normalizeOwnerList([
      ...(issue.assignees || []).map(a => a?.login),
      ...(issue.assignee?.login ? [issue.assignee.login] : [])
    ]);
    const issueAssignee = issueAssignees[0];

    if (idx !== -1) {
      const existing = working[idx];
      matched.add(existing.id);
      const assignedOwners =
        Array.isArray(meta?.owners) && meta.owners.length > 0
          ? normalizeOwnerList(meta.owners)
          : meta?.owner
            ? [meta.owner]
            : issueAssignees.length > 0
              ? issueAssignees
              : getMilestoneOwners(existing);
      const ownerFields = buildOwnersFields(assignedOwners, assignedOwners.length > 1);
      const remotePatch = {
        title: issue.title,
        status,
        owner: ownerFields.owner,
        owners: ownerFields.owners,
        startDate: meta?.startDate || existing.startDate,
        endDate: meta?.endDate || existing.endDate,
        briefing: briefing || existing.briefing || '',
        subtasks: subtasks.length > 0 ? subtasks.map(s => (isClosed ? { ...s, done: true } : s)) : existing.subtasks,
        updatedAt: meta?.updatedAt || issue.updated_at || issue.created_at
      };
      const remoteHash = computeMilestoneSyncHash({ ...existing, ...remotePatch, blockers: [] });
      const localHash = computeMilestoneSyncHash(existing);
      const remoteChanged = existing.githubSyncedHash !== remoteHash;
      const localChanged = existing.githubSyncedHash !== localHash;
      let next = {
        ...existing,
        githubIssueNumber: issue.number,
        githubIssueUrl: issue.html_url,
        githubAssignee: issueAssignee || existing.githubAssignee,
        externalSyncSource: 'github'
      };
      if (remoteChanged) {
        const merged = mergeFieldsThreeWay(existing.baseSnapshot, existing, remotePatch, policy);
        next = {
          ...merged.merged,
          githubIssueNumber: issue.number,
          githubIssueUrl: issue.html_url,
          githubAssignee: issueAssignee || existing.githubAssignee,
          externalSyncSource: 'github'
        };
        if (merged.changedFieldsFromRemote.length > 0) updatedCount++;
      }
      if (pushLocalChanges && (localChanged || !existing.githubSyncedHash || computeMilestoneSyncHash(next) !== remoteHash)) {
        const assigneeLogins = resolveGitHubAssigneesOnServer(next, repoAssignees, authUser?.login);
        const pushRes = await pushMilestoneToGitHubOnServer(token, repo, next, working, assigneeLogins);
        next.githubIssueNumber = pushRes.issueNumber;
        next.githubIssueUrl = pushRes.issueUrl;
        next.githubUpdatedAt = pushRes.updatedAt || new Date().toISOString();
        if (pushRes.assigneeLogin) next.githubAssignee = pushRes.assigneeLogin;
        pushedCount++;
      }
      next.githubSyncedHash = computeMilestoneSyncHash(next);
      next.baseSnapshot = createBaseSnapshot(next);
      working[idx] = next;
    } else {
      const id = meta?.id && !working.some(m => m.id === meta.id) ? meta.id : `m-gh-${issue.number}`;
      const startDate = meta?.startDate || (issue.created_at ? issue.created_at.slice(0, 10) : today);
      const endDate = meta?.endDate || (issue.milestone?.due_on ? issue.milestone.due_on.slice(0, 10) : addDays(startDate, 10));
      const assignedOwners =
        Array.isArray(meta?.owners) && meta.owners.length > 0
          ? normalizeOwnerList(meta.owners)
          : meta?.owner
            ? [meta.owner]
            : issueAssignees.length > 0
              ? issueAssignees
              : [authUser?.login || defaultOwner];
      const ownerFields = buildOwnersFields(assignedOwners, assignedOwners.length > 1);
      const created = {
        id,
        title: issue.title,
        owner: ownerFields.owner,
        ...(ownerFields.owners ? { owners: ownerFields.owners } : {}),
        status,
        startDate,
        endDate: startDate > endDate ? startDate : endDate,
        isDiamond: Boolean(meta?.isDiamond),
        predecessors: meta?.predecessors || [],
        briefing,
        subtasks: subtasks.length > 0 ? subtasks : [{ id: 'st-1', title: '이슈 분석 및 작업 착수', done: isClosed }],
        blockers: [],
        githubIssueNumber: issue.number,
        githubIssueUrl: issue.html_url,
        githubAssignee: issueAssignee,
        externalSyncSource: 'github',
        updatedAt: issue.updated_at || issue.created_at
      };
      created.githubSyncedHash = computeMilestoneSyncHash(created);
      created.baseSnapshot = createBaseSnapshot(created);
      matched.add(id);
      working.push(created);
      importedCount++;
    }
  }

  if (pushLocalChanges) {
    for (let i = 0; i < working.length; i++) {
      const m = working[i];
      const needsPush = !m.githubIssueNumber || m.githubSyncedHash !== computeMilestoneSyncHash(m);
      if (!matched.has(m.id) && needsPush) {
        const assigneeLogins = resolveGitHubAssigneesOnServer(m, repoAssignees, authUser?.login);
        const pushRes = await pushMilestoneToGitHubOnServer(token, repo, m, working, assigneeLogins);
        const updated = {
          ...m,
          githubIssueNumber: pushRes.issueNumber,
          githubIssueUrl: pushRes.issueUrl,
          githubAssignee: pushRes.assigneeLogin || m.githubAssignee,
          githubUpdatedAt: pushRes.updatedAt || new Date().toISOString(),
          githubSyncedHash: pushRes.syncedHash,
          baseSnapshot: createBaseSnapshot(m),
          externalSyncSource: m.externalSyncSource || 'github'
        };
        working[i] = updated;
        pushedCount++;
      }
    }
  }

  return { mergedMilestones: working, importedCount, updatedCount, pushedCount, authenticatedUser: authUser };
}

export async function previewGitHubOnServer(token, repo, currentMilestones, defaultOwner = 'Hotaru', policy = 'latest') {
  const cleaned = cleanRepo(repo);
  const headers = {
    Accept: 'application/vnd.github.v3+json',
    'User-Agent': 'Hotaru',
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token.trim()}` } : {})
  };
  const [issuesRes, authUser] = await Promise.all([
    nodeFetchJson(`https://api.github.com/repos/${cleaned}/issues?state=all&per_page=100`, { headers }),
    fetchAuthenticatedGitHubUserOnServer(token)
  ]);
  if (!issuesRes.ok || !Array.isArray(issuesRes.data)) {
    throw new Error(issuesRes.error || 'GitHub 이슈 조회 실패');
  }
  const issues = issuesRes.data.filter(i => !i.pull_request);
  const listedIssueNumbers = new Set(issues.map(i => i.number));
  const today = getTodayStr();
  const pullItems = [];
  const pushItems = [];
  const matched = new Set();
  let unchangedCount = 0;

  for (const issue of issues) {
    const meta = parseHotaruMeta(issue.body);
    const subtasks = [];
    let stCount = 1;
    for (const line of String(issue.body || '').split('\n')) {
      const m = line.match(/^[-*]\s+\[([ xX])\]\s+(.+)$/);
      if (m) subtasks.push({ id: `st-gh-${stCount++}`, title: m[2].trim(), done: m[1].toLowerCase() === 'x' });
    }
    const briefing = extractBriefingFromMarkdown(issue.body);
    if (isReferenceOnlyGitHubIssue(issue.number, meta?.id, currentMilestones, repo, listedIssueNumbers)) continue;
    const existing = currentMilestones.find(m => m.githubIssueNumber === issue.number || (meta?.id && m.id === meta.id && !matched.has(m.id)));
    // Issues created outside Hotaru (no hotaru-meta) are not imported as new milestones.
    if (!existing && !meta) continue;
    const isClosed = issue.state === 'closed';
    const labels = (issue.labels || []).map(l => l.name.toLowerCase());
    const status = meta?.status || (isClosed ? 'on_track' : labels.some(n => n.includes('blocker') || n === 'horizon:delayed') ? 'delayed' : labels.some(n => n.includes('risk')) ? 'at_risk' : 'on_track');
    const issueAssignees = normalizeOwnerList([
      ...(issue.assignees || []).map(a => a?.login),
      ...(issue.assignee?.login ? [issue.assignee.login] : [])
    ]);
    const issueAssignee = issueAssignees[0];

    if (existing) {
      matched.add(existing.id);
      const assignedOwners =
        Array.isArray(meta?.owners) && meta.owners.length > 0
          ? normalizeOwnerList(meta.owners)
          : meta?.owner
            ? [meta.owner]
            : issueAssignees.length > 0
              ? issueAssignees
              : getMilestoneOwners(existing);
      const ownerFields = buildOwnersFields(assignedOwners, assignedOwners.length > 1);
      const remotePatch = {
        title: issue.title,
        status,
        owner: ownerFields.owner,
        owners: ownerFields.owners,
        startDate: meta?.startDate || existing.startDate,
        endDate: meta?.endDate || existing.endDate,
        briefing: briefing || existing.briefing || '',
        subtasks: subtasks.length > 0 ? subtasks.map(s => (isClosed ? { ...s, done: true } : s)) : existing.subtasks,
        updatedAt: meta?.updatedAt || issue.updated_at || issue.created_at
      };
      const remoteHash = computeMilestoneSyncHash({ ...existing, ...remotePatch, blockers: [] });
      const localHash = computeMilestoneSyncHash(existing);
      const remoteChanged = existing.githubSyncedHash !== remoteHash;
      const localChanged = !existing.githubSyncedHash || existing.githubSyncedHash !== localHash;
      let hasDiff = false;

      if (remoteChanged) {
        const merged = mergeFieldsThreeWay(existing.baseSnapshot, existing, remotePatch, policy);
        if (merged.changedFieldsFromRemote.length > 0 || merged.conflicts.length > 0) {
          hasDiff = true;
          pullItems.push({
            id: existing.id,
            title: merged.merged.title,
            direction: 'pull',
            action: merged.conflicts.length > 0 ? 'conflict' : 'update',
            issueNumber: issue.number,
            issueUrl: issue.html_url,
            changedFields: merged.changedFieldsFromRemote,
            conflicts: merged.conflicts,
            proposedMilestone: {
              ...merged.merged,
              githubIssueNumber: issue.number,
              githubIssueUrl: issue.html_url,
              githubAssignee: issueAssignee || existing.githubAssignee,
              externalSyncSource: 'github'
            }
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
          changedFields: ['로컬 수정 반영']
        });
      }
      if (!hasDiff) unchangedCount++;
    } else {
      const id = meta?.id && !currentMilestones.some(m => m.id === meta.id) ? meta.id : `m-gh-${issue.number}`;
      const startDate = meta?.startDate || (issue.created_at ? issue.created_at.slice(0, 10) : today);
      const endDate = meta?.endDate || (issue.milestone?.due_on ? issue.milestone.due_on.slice(0, 10) : addDays(startDate, 10));
      const assignedOwners =
        Array.isArray(meta?.owners) && meta.owners.length > 0
          ? normalizeOwnerList(meta.owners)
          : meta?.owner
            ? [meta.owner]
            : issueAssignees.length > 0
              ? issueAssignees
              : [authUser?.login || defaultOwner];
      const ownerFields = buildOwnersFields(assignedOwners, assignedOwners.length > 1);
      pullItems.push({
        id,
        title: issue.title,
        direction: 'pull',
        action: 'create',
        issueNumber: issue.number,
        issueUrl: issue.html_url,
        changedFields: ['신규 이슈 가져오기'],
        proposedMilestone: {
          id,
          title: issue.title,
          owner: ownerFields.owner,
          ...(ownerFields.owners ? { owners: ownerFields.owners } : {}),
          status,
          startDate,
          endDate: startDate > endDate ? startDate : endDate,
          isDiamond: Boolean(meta?.isDiamond),
          predecessors: meta?.predecessors || [],
          briefing,
          subtasks: subtasks.length > 0 ? subtasks : [{ id: 'st-1', title: '이슈 분석 및 작업 착수', done: isClosed }],
          blockers: [],
          githubIssueNumber: issue.number,
          githubIssueUrl: issue.html_url,
          githubAssignee: issueAssignee,
          externalSyncSource: 'github',
          updatedAt: issue.updated_at || issue.created_at
        }
      });
    }
  }

  for (const m of currentMilestones) {
    if (!matched.has(m.id)) {
      const needsPush = !m.githubIssueNumber || m.githubSyncedHash !== computeMilestoneSyncHash(m);
      if (needsPush) {
        pushItems.push({
          id: m.id,
          title: m.title,
          direction: 'push',
          action: m.githubIssueNumber ? 'update' : 'create',
          issueNumber: m.githubIssueNumber,
          issueUrl: m.githubIssueUrl,
          changedFields: [m.githubIssueNumber ? '로컬 수정 반영' : '신규 이슈 생성']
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

export async function pushSelectedToGitHubOnServer(token, repo, currentMilestones, selectedIds) {
  const [authUser, repoAssignees] = await Promise.all([
    fetchAuthenticatedGitHubUserOnServer(token),
    fetchRepoAssigneesOnServer(token, repo)
  ]);
  const selectedSet = selectedIds && selectedIds.length > 0 ? new Set(selectedIds) : null;
  const working = JSON.parse(JSON.stringify(currentMilestones));
  let pushedCount = 0;

  for (let i = 0; i < working.length; i++) {
    const m = working[i];
    if (selectedSet && !selectedSet.has(m.id)) continue;
    if (!selectedSet && m.githubIssueNumber && m.githubSyncedHash === computeMilestoneSyncHash(m)) continue;
    const assigneeLogins = resolveGitHubAssigneesOnServer(m, repoAssignees, authUser?.login);
    const pushRes = await pushMilestoneToGitHubOnServer(token, repo, m, working, assigneeLogins);
    working[i] = {
      ...m,
      githubIssueNumber: pushRes.issueNumber,
      githubIssueUrl: pushRes.issueUrl,
      githubAssignee: pushRes.assigneeLogin || m.githubAssignee,
      githubUpdatedAt: pushRes.updatedAt || new Date().toISOString(),
      githubSyncedHash: pushRes.syncedHash,
      baseSnapshot: createBaseSnapshot(m),
      externalSyncSource: m.externalSyncSource || 'github'
    };
    pushedCount++;
  }
  return { mergedMilestones: working, pushedCount, authenticatedUser: authUser };
}

export function formatNotionDbId(raw) {
  const withoutQuery = String(raw || '').trim().split(/[?#]/)[0];
  const m = withoutQuery.match(/([0-9a-fA-F]{8}-?[0-9a-fA-F]{4}-?[0-9a-fA-F]{4}-?[0-9a-fA-F]{4}-?[0-9a-fA-F]{12})(?:\/)?$/);
  const cleaned = m ? m[1].replace(/-/g, '') : withoutQuery.replace(/-/g, '');
  if (cleaned.length === 32 && /^[0-9a-fA-F]{32}$/.test(cleaned)) {
    return `${cleaned.slice(0, 8)}-${cleaned.slice(8, 12)}-${cleaned.slice(12, 16)}-${cleaned.slice(16, 20)}-${cleaned.slice(20)}`.toLowerCase();
  }
  return withoutQuery;
}

const HOTARU_SYNC_MARKER = '[Hotaru Sync]';
// Blocks written before the Hotaru rename still count as the managed sync block.
const LEGACY_SYNC_MARKER = '[Horizon Sync]';
const isSyncMarkerText = (text) => text.includes(HOTARU_SYNC_MARKER) || text.includes(LEGACY_SYNC_MARKER);

function getNotionHeaders(token) {
  return {
    Authorization: `Bearer ${token.trim()}`,
    'Notion-Version': '2022-06-28',
    'Content-Type': 'application/json'
  };
}

function getPlainText(richText = []) {
  return (richText || []).map(t => t.plain_text || '').join('').trim();
}

async function fetchBlockChildrenOnServer(token, blockId) {
  const res = await nodeNotionQueue.enqueue(() =>
    nodeFetchJson(`https://api.notion.com/v1/blocks/${blockId}/children?page_size=100`, {
      headers: getNotionHeaders(token)
    })
  );
  if (!res.ok || !Array.isArray(res.data?.results)) return [];
  return res.data.results;
}

function resolveNotionSchemaFromProperties(properties = {}) {
  const mapping = { titleProp: 'Name', statusOptions: [] };
  for (const key of Object.keys(properties)) {
    const prop = properties[key];
    if (!prop) continue;
    const lower = key.toLowerCase();
    if (prop.type === 'title') mapping.titleProp = key;
    else if (prop.type === 'date' && !mapping.dateProp) mapping.dateProp = key;
    else if (prop.type === 'status' && !mapping.statusProp) {
      mapping.statusProp = key;
      mapping.statusType = 'status';
      mapping.statusOptions = (prop.status?.options || []).map(o => o.name);
    } else if (prop.type === 'select' && !mapping.statusProp && (lower.includes('status') || lower.includes('상태'))) {
      mapping.statusProp = key;
      mapping.statusType = 'select';
      mapping.statusOptions = (prop.select?.options || []).map(o => o.name);
    } else if (prop.type === 'people' && !mapping.peopleProp) mapping.peopleProp = key;
    else if (prop.type === 'rich_text') {
      if (lower.includes('담당') || lower.includes('owner') || lower.includes('assignee')) mapping.ownerRichTextProp = key;
      else if (lower === 'id' || lower.includes('마일스톤') || lower.includes('hotaru') || lower.includes('horizon')) mapping.milestoneIdProp = key;
    } else if (prop.type === 'url') {
      if (lower.includes('github') || lower.includes('이슈') || lower.includes('issue')) mapping.githubUrlProp = key;
    }
  }
  return mapping;
}

async function resolveNotionSchemaOnServer(token, rawDbId) {
  let dbId = formatNotionDbId(rawDbId);
  const headers = getNotionHeaders(token);
  let res = await nodeNotionQueue.enqueue(() =>
    nodeFetchJson(`https://api.notion.com/v1/databases/${dbId}`, { headers })
  );

  if (!res.ok && (res.status === 404 || res.status === 400)) {
    const pageCheck = await nodeNotionQueue.enqueue(() =>
      nodeFetchJson(`https://api.notion.com/v1/pages/${dbId}`, { headers })
    );
    if (pageCheck.ok) {
      const blocks = await fetchBlockChildrenOnServer(token, dbId);
      const childDb = blocks.find(b => b.type === 'child_database');
      if (childDb?.id) {
        dbId = childDb.id;
        res = await nodeNotionQueue.enqueue(() =>
          nodeFetchJson(`https://api.notion.com/v1/databases/${dbId}`, { headers })
        );
      }
    }
  }

  if (!res.ok) {
    throw new Error(res.error || 'Notion DB 스키마 조회 실패');
  }
  return {
    schema: resolveNotionSchemaFromProperties(res.data?.properties || {}),
    resolvedDatabaseId: dbId
  };
}

function mapStatusToNotionOption(status, allowedOptions = []) {
  if (allowedOptions.length === 0) return null;
  const targets = {
    on_track: ['정상', 'on track', 'on_track', 'in progress', '진행 중', '완료', 'done'],
    at_risk: ['주의', '위험', 'at risk', 'at_risk', 'risk', '검토'],
    delayed: ['지연', 'delayed', 'blocked', 'blocker']
  };
  for (const keyword of targets[status] || []) {
    const matched = allowedOptions.find(opt => opt.toLowerCase().includes(keyword));
    if (matched) return matched;
  }
  return null;
}

function buildHotaruToggleBlock(milestone) {
  const children = [];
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
  for (const b of (milestone.blockers || []).filter(x => !x.resolved)) {
    children.push({
      object: 'block',
      type: 'bulleted_list_item',
      bulleted_list_item: {
        rich_text: [{ type: 'text', text: { content: `[${b.tag}] ${b.category}: ${b.message} (@${b.mention})` } }]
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
      rich_text: [{
        type: 'text',
        text: { content: `${HOTARU_SYNC_MARKER} ${milestone.id} · 상태: ${milestone.status} · 담당: ${formatMilestoneOwners(milestone)}` }
      }],
      children
    }
  };
}

async function syncNotionHotaruBlocksOnServer(token, pageId, milestone) {
  const headers = getNotionHeaders(token);
  const existingBlocks = await fetchBlockChildrenOnServer(token, pageId);
  for (const block of existingBlocks) {
    const text = block.type === 'toggle'
      ? getPlainText(block.toggle?.rich_text)
      : block.type === 'callout'
        ? getPlainText(block.callout?.rich_text)
        : '';
    if (isSyncMarkerText(text)) {
      await nodeNotionQueue.enqueue(() =>
        nodeFetchJson(`https://api.notion.com/v1/blocks/${block.id}`, { method: 'DELETE', headers })
      );
    }
  }
  const newToggle = buildHotaruToggleBlock(milestone);
  await nodeNotionQueue.enqueue(() =>
    nodeFetchJson(`https://api.notion.com/v1/blocks/${pageId}/children`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({ children: [newToggle] })
    })
  );
}

async function readHotaruSyncContentFromPageOnServer(token, pageId) {
  const topBlocks = await fetchBlockChildrenOnServer(token, pageId);
  const subtasks = [];
  let briefing = '';
  let count = 1;
  const markerBlock = topBlocks.find(b => {
    const text = b.type === 'toggle'
      ? getPlainText(b.toggle?.rich_text)
      : b.type === 'callout'
        ? getPlainText(b.callout?.rich_text)
        : '';
    return isSyncMarkerText(text);
  });
  const targetBlocks = markerBlock && markerBlock.has_children
    ? await fetchBlockChildrenOnServer(token, markerBlock.id)
    : topBlocks;
  for (const block of targetBlocks) {
    if (block.type === 'to_do' && block.to_do) {
      const title = getPlainText(block.to_do.rich_text);
      if (title) subtasks.push({ id: `st-n-${count++}`, title, done: Boolean(block.to_do.checked) });
    } else if (block.type === 'callout' && block.callout) {
      const txt = getPlainText(block.callout.rich_text);
      if (txt && !isSyncMarkerText(txt)) briefing = txt.replace(/^브리핑:\s*/i, '').trim();
    }
  }
  return { briefing, subtasks };
}

export async function previewNotionOnServer(token, rawDbId, currentMilestones, defaultOwner = 'Hotaru', policy = 'latest') {
  const { resolvedDatabaseId: dbId } = await resolveNotionSchemaOnServer(token, rawDbId);
  const headers = getNotionHeaders(token);
  const qRes = await nodeNotionQueue.enqueue(() =>
    nodeFetchJson(`https://api.notion.com/v1/databases/${dbId}/query`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ page_size: 100 })
    })
  );
  if (!qRes.ok || !Array.isArray(qRes.data?.results)) {
    throw new Error(qRes.error || 'Notion 데이터베이스 조회 실패');
  }

  const today = getTodayStr();
  const byNotionId = new Map(currentMilestones.filter(m => m.notionPageId).map(m => [m.notionPageId, m]));
  const usedIds = new Set(currentMilestones.map(m => m.id));
  const items = [];

  for (const page of qRes.data.results) {
    const props = page.properties || {};
    let rawTitle = '';
    let rawStart = '';
    let rawEnd = '';
    let explicitOwner = '';
    let explicitOwners;
    let status = 'on_track';

    for (const k of Object.keys(props)) {
      const p = props[k];
      if (!p) continue;
      const lowerKey = k.toLowerCase();
      if (p.type === 'title') rawTitle = (p.title || []).map(t => t.plain_text).join('').trim();
      else if (p.type === 'date' && p.date) {
        rawStart = (p.date.start || '').slice(0, 10);
        rawEnd = (p.date.end || p.date.start || '').slice(0, 10);
      } else if (p.type === 'status' && p.status) {
        const s = (p.status.name || '').toLowerCase();
        if (s.includes('지연') || s.includes('delay') || s.includes('block')) status = 'delayed';
        else if (s.includes('주의') || s.includes('위험') || s.includes('risk')) status = 'at_risk';
      } else if (p.type === 'select' && p.select) {
        const s = (p.select.name || '').toLowerCase();
        if (s.includes('지연') || s.includes('delay') || s.includes('block')) status = 'delayed';
        else if (s.includes('주의') || s.includes('위험') || s.includes('risk')) status = 'at_risk';
      } else if (p.type === 'people' && p.people?.length > 0) {
        const names = normalizeOwnerList(p.people.map(person => person?.name));
        if (names.length > 0) {
          explicitOwner = names[0];
          explicitOwners = names.length > 1 ? names : undefined;
        }
      } else if (p.type === 'rich_text' && (lowerKey.includes('담당') || lowerKey.includes('owner') || lowerKey.includes('assignee'))) {
        const txt = getPlainText(p.rich_text);
        if (txt) {
          const parsed = txt.includes(',') ? normalizeOwnerList(txt.split(',')) : [txt];
          if (parsed.length > 0) {
            explicitOwner = parsed[0];
            explicitOwners = parsed.length > 1 ? parsed : undefined;
          }
        }
      }
    }

    const title = rawTitle || '이름 없는 항목';
    const startDate = rawStart || today;
    const endDate = rawEnd || addDays(startDate, 7);
    const existing = byNotionId.get(page.id);
    const ownerFields = explicitOwner
      ? buildOwnersFields(explicitOwners || [explicitOwner], Boolean(explicitOwners && explicitOwners.length > 1))
      : existing
        ? buildOwnersFields(getMilestoneOwners(existing), Array.isArray(existing.owners))
        : { owner: defaultOwner, owners: undefined };
    const owner = ownerFields.owner;
    const shouldFetchBlocks = !existing || !existing.notionLastEditedTime || existing.notionLastEditedTime !== page.last_edited_time;
    let briefing;
    let subtasks;
    if (shouldFetchBlocks) {
      const blockContent = await readHotaruSyncContentFromPageOnServer(token, page.id);
      if (blockContent.briefing) briefing = blockContent.briefing;
      if (blockContent.subtasks.length > 0) subtasks = blockContent.subtasks;
    }

    const validationErrors = [];
    const validationWarnings = [];

    if (!rawTitle) validationErrors.push('Notion 페이지 제목이 비어 있습니다.');
    if (rawStart && rawEnd && diffDays(rawStart, rawEnd) < 0) {
      validationErrors.push(`날짜 역전 오류: 시작일(${rawStart}) > 종료일(${rawEnd})`);
    }

    if (existing) {
      const remotePatch = {
        title,
        startDate,
        endDate,
        owner,
        owners: ownerFields.owners,
        status,
        ...(briefing !== undefined && briefing !== '' ? { briefing } : {}),
        ...(subtasks && subtasks.length > 0 ? { subtasks } : {}),
        updatedAt: page.last_edited_time
      };
      const remoteHash = computeMilestoneSyncHash({ ...existing, ...remotePatch });
      if (existing.notionSyncedHash === remoteHash) {
        items.push({
          id: existing.id,
          notionPageId: page.id,
          notionPageUrl: page.url,
          notionLastEditedTime: page.last_edited_time,
          action: 'unchanged',
          validationErrors,
          validationWarnings,
          changedFields: [],
          proposedMilestone: existing,
          currentMilestone: existing
        });
        continue;
      }
      const mergeRes = mergeFieldsThreeWay(existing.baseSnapshot, existing, remotePatch, policy);
      const proposed = {
        ...mergeRes.merged,
        notionPageId: page.id,
        notionPageUrl: page.url,
        notionLastEditedTime: page.last_edited_time,
        externalSyncSource: 'notion',
        updatedAt: page.last_edited_time || new Date().toISOString()
      };
      if (mergeRes.conflicts.length > 0) {
        validationWarnings.push(`3-Way 충돌 감지 (${mergeRes.conflicts.join(', ')})`);
      }
      let cascadeImpact;
      if (proposed.startDate !== existing.startDate || proposed.endDate !== existing.endDate) {
        const cloned = JSON.parse(JSON.stringify(currentMilestones));
        const pre = {};
        cloned.forEach(m => { pre[m.id] = { startDate: m.startDate, endDate: m.endDate }; });
        const idx = cloned.findIndex(m => m.id === existing.id);
        if (idx !== -1) {
          cloned[idx] = { ...proposed };
          const cRes = propagateCascade(cloned, [existing.id], pre);
          if (Object.keys(cRes).length > 0) {
            cascadeImpact = cRes;
            const maxD = Math.max(...Object.values(cRes).map(v => v.delta));
            validationWarnings.push(`후행 마일스톤 ${Object.keys(cRes).length}개 연쇄 지연 (+최대 ${maxD}일)`);
          }
        }
      }
      items.push({
        id: existing.id,
        notionPageId: page.id,
        notionPageUrl: page.url,
        notionLastEditedTime: page.last_edited_time,
        action: mergeRes.conflicts.length > 0 ? 'conflict' : mergeRes.changedFieldsFromRemote.length > 0 ? 'update' : 'unchanged',
        validationErrors,
        validationWarnings,
        changedFields: mergeRes.changedFieldsFromRemote,
        conflicts: mergeRes.conflicts,
        cascadeImpact,
        proposedMilestone: proposed,
        currentMilestone: existing
      });
    } else {
      const compactId = page.id.replace(/-/g, '');
      let id = `m-notion-${compactId.slice(-12)}`;
      let suffix = 2;
      while (usedIds.has(id)) {
        id = `m-notion-${compactId.slice(-12)}-${suffix++}`;
      }
      usedIds.add(id);
      const proposed = {
        id,
        title,
        owner,
        ...(ownerFields.owners ? { owners: ownerFields.owners } : {}),
        status,
        startDate,
        endDate,
        isDiamond: false,
        predecessors: [],
        briefing: briefing || '',
        subtasks: subtasks && subtasks.length > 0 ? subtasks : [{ id: 'st-n-1', title: '요구사항 검토 및 계획 수립', done: false }],
        blockers: [],
        notionPageId: page.id,
        notionPageUrl: page.url,
        notionLastEditedTime: page.last_edited_time,
        externalSyncSource: 'notion',
        updatedAt: page.last_edited_time || new Date().toISOString()
      };
      items.push({
        id,
        notionPageId: page.id,
        notionPageUrl: page.url,
        notionLastEditedTime: page.last_edited_time,
        action: 'create',
        validationErrors,
        validationWarnings,
        changedFields: ['title', 'startDate', 'endDate', 'owner', 'status'],
        proposedMilestone: proposed
      });
    }
  }

  const pushItems = currentMilestones.map(m => {
    const localHash = computeMilestoneSyncHash(m);
    if (!m.notionPageId) {
      return { id: m.id, title: m.title, action: 'create', changedFields: ['신규 페이지 생성'] };
    }
    if (m.notionSyncedHash !== localHash) {
      return { id: m.id, title: m.title, action: 'update', notionPageId: m.notionPageId, notionPageUrl: m.notionPageUrl, changedFields: ['로컬 변경사항 반영'] };
    }
    return { id: m.id, title: m.title, action: 'unchanged', notionPageId: m.notionPageId, notionPageUrl: m.notionPageUrl, changedFields: [] };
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
      errorCount: items.reduce((s, i) => s + i.validationErrors.length, 0),
      warningCount: items.reduce((s, i) => s + i.validationWarnings.length, 0)
    },
    fetchedAt: new Date().toISOString()
  };
}

export async function pushMilestoneToNotionOnServer(token, rawDbId, milestone, cachedResolved) {
  const headers = getNotionHeaders(token);
  const { schema, resolvedDatabaseId: dbId } = cachedResolved || await resolveNotionSchemaOnServer(token, rawDbId);

  const pageProps = {
    [schema.titleProp]: { title: [{ text: { content: milestone.title } }] },
    ...(schema.dateProp
      ? { [schema.dateProp]: { date: { start: milestone.startDate, end: milestone.endDate !== milestone.startDate ? milestone.endDate : null } } }
      : {})
  };
  if (schema.statusProp && schema.statusType) {
    const mapped = mapStatusToNotionOption(milestone.status, schema.statusOptions);
    if (mapped) {
      pageProps[schema.statusProp] = schema.statusType === 'status' ? { status: { name: mapped } } : { select: { name: mapped } };
    }
  }
  if (schema.ownerRichTextProp) {
    pageProps[schema.ownerRichTextProp] = { rich_text: [{ text: { content: formatMilestoneOwners(milestone) } }] };
  }
  if (schema.milestoneIdProp) {
    pageProps[schema.milestoneIdProp] = { rich_text: [{ text: { content: milestone.id } }] };
  }
  if (schema.githubUrlProp && milestone.githubIssueUrl) {
    pageProps[schema.githubUrlProp] = { url: milestone.githubIssueUrl };
  }

  const res = milestone.notionPageId
    ? await nodeNotionQueue.enqueue(() =>
        nodeFetchJson(`https://api.notion.com/v1/pages/${milestone.notionPageId}`, {
          method: 'PATCH',
          headers,
          body: JSON.stringify({ properties: pageProps })
        })
      )
    : await nodeNotionQueue.enqueue(() =>
        nodeFetchJson(`https://api.notion.com/v1/pages`, {
          method: 'POST',
          headers,
          body: JSON.stringify({ parent: { database_id: dbId }, properties: pageProps })
        })
      );
  if (!res.ok) throw new Error(res.error || 'Notion 페이지 쓰기 실패');

  await syncNotionHotaruBlocksOnServer(token, res.data.id, milestone);

  return {
    pageId: res.data.id,
    pageUrl: res.data.url,
    lastEditedTime: res.data.last_edited_time || new Date().toISOString(),
    syncedHash: computeMilestoneSyncHash(milestone)
  };
}

export async function pushSelectedToNotionOnServer(token, rawDbId, milestones, selectedIds) {
  const resolved = await resolveNotionSchemaOnServer(token, rawDbId);
  const selectedSet = selectedIds && selectedIds.length > 0 ? new Set(selectedIds) : null;
  const updated = [];
  let pushedCount = 0;
  for (const m of milestones) {
    if (selectedSet && !selectedSet.has(m.id)) {
      updated.push(m);
      continue;
    }
    const res = await pushMilestoneToNotionOnServer(token, resolved.resolvedDatabaseId, m, resolved);
    const next = {
      ...m,
      notionPageId: res.pageId,
      notionPageUrl: res.pageUrl,
      notionLastEditedTime: res.lastEditedTime,
      notionSyncedHash: res.syncedHash,
      externalSyncSource: m.externalSyncSource || 'notion'
    };
    next.baseSnapshot = createBaseSnapshot(next);
    updated.push(next);
    pushedCount++;
  }
  return { updatedMilestones: updated, pushedCount };
}

export async function pushAllToNotionOnServer(token, rawDbId, milestones) {
  return pushSelectedToNotionOnServer(token, rawDbId, milestones);
}
