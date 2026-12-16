import { Milestone, MilestoneBaseSnapshot, MilestoneStatus, Subtask } from '../types/milestone';
import { diffDays, getTodayStr } from '../engine/dateUtils';
import { formatMilestoneOwners, getMilestoneOwners } from '../utils/milestoneOwners';

export interface HotaruMetaPayload {
  id: string;
  startDate: string;
  endDate: string;
  status: MilestoneStatus;
  owner: string;
  owners?: string[];
  isDiamond: boolean;
  predecessors: string[];
  updatedAt?: string;
  notionPageId?: string;
}

const META_START = '<!-- hotaru-meta';
const META_END = '-->';
const BRIEFING_HEADER = '### 📝 작업 브리핑';

/**
 * Deterministic 64-bit FNV-1a hex digest usable in both Browser and Node.js
 */
export function deterministicHash(input: string): string {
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

export function computeSubtasksHash(subtasks: Subtask[]): string {
  const normalized = (subtasks || []).map(st => ({
    title: st.title.trim(),
    done: Boolean(st.done)
  }));
  return deterministicHash(JSON.stringify(normalized));
}

export function computeMilestoneSyncHash(m: Milestone): string {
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

export function createBaseSnapshot(m: Milestone): MilestoneBaseSnapshot {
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

export function serializeHotaruMeta(m: Milestone): string {
  const owners = getMilestoneOwners(m);
  const payload: HotaruMetaPayload = {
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
  return `${META_START}\n${JSON.stringify(payload, null, 2)}\n${META_END}`;
}

export function parseHotaruMeta(body: string | null): Partial<HotaruMetaPayload> | null {
  if (!body) return null;
  const regex = /<!--\s*(?:hotaru|horizon)-meta\s*([\s\S]*?)-->/i;
  const match = body.match(regex);
  if (!match) return null;
  try {
    const parsed = JSON.parse(match[1].trim());
    if (parsed && typeof parsed === 'object') {
      return parsed as Partial<HotaruMetaPayload>;
    }
  } catch {
    return null;
  }
  return null;
}

export function extractBriefingFromMarkdown(body: string | null): string {
  if (!body) return '';
  // Remove the hotaru-meta block (or the legacy horizon-meta block) first
  const withoutMeta = body.replace(/<!--\s*(?:hotaru|horizon)-meta[\s\S]*?-->/gi, '').trim();
  if (!withoutMeta) return '';

  const headerIdx = withoutMeta.indexOf(BRIEFING_HEADER);
  if (headerIdx !== -1) {
    const afterHeader = withoutMeta.slice(headerIdx + BRIEFING_HEADER.length).trim();
    const nextHeading = afterHeader.search(/\n###\s+/);
    const section = nextHeading !== -1 ? afterHeader.slice(0, nextHeading) : afterHeader;
    return section.trim();
  }

  // Fallback for plain GitHub issues written manually: strip checklists & Hotaru footer
  const lines = withoutMeta.split('\n').filter(line => {
    const trimmed = line.trim();
    if (/^[-*]\s+\[[ xX]\]\s+/.test(trimmed)) return false;
    if (/^\*Synced from (Hotaru|Project Horizon)\*$/i.test(trimmed)) return false;
    return true;
  });
  return lines.join('\n').trim();
}

export function formatGitHubIssueBody(
  m: Milestone,
  allMilestones: Milestone[] = [],
  resolvedAssignee?: string | string[]
): string {
  const parts: string[] = [];

  if (m.briefing && m.briefing.trim()) {
    parts.push(`${BRIEFING_HEADER}\n${m.briefing.trim()}`);
  }

  const predNames = (m.predecessors || []).map(pid => {
    const found = allMilestones.find(item => item.id === pid);
    return found ? `${pid} (${found.title})` : pid;
  });

  const resolvedList = Array.isArray(resolvedAssignee)
    ? resolvedAssignee.map(s => s.trim()).filter(Boolean)
    : resolvedAssignee && resolvedAssignee.trim()
      ? [resolvedAssignee.trim()]
      : [];
  const ghUser = (m.githubAssignee || '').trim();
  const ownerDisplay =
    resolvedList.length > 0
      ? resolvedList.map(u => `@${u}`).join(', ')
      : ghUser
        ? `@${ghUser}`
        : formatMilestoneOwners(m);

  const scheduleLines = [
    '### 📅 마일스톤 일정',
    `- **ID**: \`${m.id}\``,
    `- **기간**: ${m.startDate} ~ ${m.endDate}`,
    `- **담당자**: ${ownerDisplay}`,
    `- **상태**: ${m.status}`
  ];
  if (predNames.length > 0) {
    scheduleLines.push(`- **선행 작업**: ${predNames.join(', ')}`);
  }
  parts.push(scheduleLines.join('\n'));

  if (m.subtasks && m.subtasks.length > 0) {
    const checklist = ['### ✅ 체크리스트'];
    for (const st of m.subtasks) {
      checklist.push(`- [${st.done ? 'x' : ' '}] ${st.title}`);
    }
    parts.push(checklist.join('\n'));
  }

  if (m.blockers && m.blockers.length > 0) {
    const blockerLines = ['### ⚠️ 블로커 목록'];
    for (const b of m.blockers) {
      blockerLines.push(
        `- [${b.resolved ? '해결됨' : '진행중'}] **${b.category}**: ${b.message} (${b.mention})`
      );
    }
    parts.push(blockerLines.join('\n'));
  }

  parts.push(serializeHotaruMeta(m));

  return parts.join('\n\n');
}

/**
 * Generates a compact (~1-2KB) project briefing optimized for AI agents & team members.
 */
export function generateProjectBriefingMarkdown(
  projectName: string,
  milestones: Milestone[],
  targetLaunchDate?: string
): string {
  const today = getTodayStr();
  const total = milestones.length;
  let totalSubtasks = 0;
  let doneSubtasks = 0;
  const activeBlockers: Array<{ milestoneId: string; title: string; category: string; message: string; mention: string }> = [];

  for (const m of milestones) {
    totalSubtasks += m.subtasks.length;
    doneSubtasks += m.subtasks.filter(s => s.done).length;
    for (const b of m.blockers) {
      if (!b.resolved && b.tag === '블로커 발생') {
        activeBlockers.push({
          milestoneId: m.id,
          title: m.title,
          category: b.category,
          message: b.message,
          mention: b.mention
        });
      }
    }
  }

  const progressPct = totalSubtasks > 0 ? Math.round((doneSubtasks / totalSubtasks) * 100) : 0;
  const delayed = milestones.filter(m => m.status === 'delayed');
  const atRisk = milestones.filter(m => m.status === 'at_risk');

  const maxEnd = total > 0
    ? milestones.reduce((max, m) => (m.endDate > max ? m.endDate : max), milestones[0].endDate)
    : today;

  // Identify critical path candidates: milestones ending latest or blocking downstream tasks
  const depCounts: Record<string, number> = {};
  for (const m of milestones) {
    for (const p of m.predecessors) {
      depCounts[p] = (depCounts[p] || 0) + 1;
    }
  }
  const criticalChain = [...milestones]
    .sort((a, b) => (b.endDate.localeCompare(a.endDate)) || ((depCounts[b.id] || 0) - (depCounts[a.id] || 0)))
    .slice(0, 4);

  const dueThisWeek = milestones.filter(m => {
    const d = diffDays(today, m.endDate);
    return d >= 0 && d <= 7;
  });

  const lines: string[] = [
    `# Project Briefing: ${projectName}`,
    `- **기준일**: ${today}${targetLaunchDate ? ` | **목표 출시일**: ${targetLaunchDate}` : ''} | **예상 완료일**: ${maxEnd}`,
    `- **전체 마일스톤**: ${total}개 | **서브태스크 진척률**: ${progressPct}% (${doneSubtasks}/${totalSubtasks})`,
    `- **상태 요약**: 정상 ${total - delayed.length - atRisk.length} / 주의 ${atRisk.length} / 지연 ${delayed.length}`,
    ''
  ];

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

  if (criticalChain.length > 0) {
    lines.push('## 🎯 핵심 경로 & 주요 마일스톤');
    for (const m of criticalChain) {
      const done = m.subtasks.filter(s => s.done).length;
      const brief = m.briefing ? ` — ${m.briefing.replace(/\s+/g, ' ').slice(0, 70)}` : '';
      lines.push(`- **[${m.id}] ${m.title}** (${m.startDate}~${m.endDate}, ${formatMilestoneOwners(m)}, ${done}/${m.subtasks.length})${brief}`);
    }
    lines.push('');
  }

  const priorityQueue = milestones
    .filter(m => m.status !== 'on_track' || m.subtasks.some(s => !s.done))
    .sort((a, b) => {
      const score = (x: Milestone) => (x.status === 'delayed' ? 0 : x.status === 'at_risk' ? 1 : 2);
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
