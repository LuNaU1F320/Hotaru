import { z } from 'zod';
import {
  DIVIDER_PRESET_IDS,
  MILESTONE_PHASES,
  MILESTONE_STAGES,
  deriveStage,
  diffDays,
  formatMilestoneOwners,
  getMilestoneOwners,
  getTodayStr
} from '../server/hotaru-core.mjs';
import { buildPlanDocLinkFromFile, buildPlanDocSnapshot } from './plan-doc.mjs';

const STAGE_LABELS = { todo: '할 일', in_progress: '진행 중', review: '검토', done: '완료' };
const PHASE_LABELS = { prototype: '프로토타입', alpha: '알파', beta: '베타', release: '릴리즈' };
const stageSchema = z.enum(MILESTONE_STAGES);
const phaseSchema = z.enum(MILESTONE_PHASES);
const dividerPresetSchema = z.enum(DIVIDER_PRESET_IDS);
const roomSchema = z.string().optional().describe('대상 프로젝트 방 이름 (예: "hotaru-p-xxx"). list_projects로 확인 가능, 생략 시 기본 방 사용');

function okResult(text, structured) {
  return {
    content: [{ type: 'text', text: structured ? `${text}\n\n\`\`\`json\n${JSON.stringify(structured, null, 2)}\n\`\`\`` : text }]
  };
}

function errResult(message) {
  return {
    isError: true,
    content: [{ type: 'text', text: message }]
  };
}

/**
 * Registers the 11 Model-Agnostic MCP Tools and 2 MCP Resources on any McpServer instance.
 * `backend` abstracts either direct in-process Y.Doc access (Streamable HTTP) or HTTP client calls (Stdio).
 */
export function registerHotaruMcpTools(server, backend) {
  const runInRoom = (room, fn) => {
    const trimmed = typeof room === 'string' ? room.trim() : '';
    return trimmed && typeof backend.withRoom === 'function' ? backend.withRoom(trimmed, fn) : fn();
  };

  const buildEmptyRoomHint = async (room) => {
    if (typeof backend.listProjects !== 'function') return '';
    try {
      const info = await backend.listProjects();
      const projects = (info?.projects || []).filter(p => p && p.milestoneCount > 0 && p.room !== room);
      if (projects.length === 0) return '';
      const list = projects.map(p => `${p.name || p.room} (room="${p.room}", 마일스톤 ${p.milestoneCount}개)`).join(', ');
      return `\n\n> 참고: 현재 방에 마일스톤이 없습니다. 서버에 다른 프로젝트 방이 있습니다: ${list}. \`list_projects\`로 확인하거나 \`room\` 파라미터를 지정해 조회하세요.`;
    } catch {
      return '';
    }
  };

  const buildSyncStatusNotice = async () => {
    if (typeof backend.getRoomSyncStatus !== 'function') return { header: '', status: null };
    try {
      const status = await backend.getRoomSyncStatus();
      if (!status || !status.linked) return { header: '', status };
      const lines = [
        `> 파일 동기화: \`${status.ganttPath}\` (마지막 동기화: ${status.lastSyncedAt || '미기록'}, 상태: ${status.status})`
      ];
      if (status.warning) {
        lines.push(`> ⚠️ **경고:** ${status.warning}`);
      }
      return { header: `${lines.join('\n')}\n\n`, status };
    } catch {
      return { header: '', status: null };
    }
  };

  // 0. list_projects
  server.registerTool(
    'list_projects',
    {
      title: 'List Server Projects',
      description: '현재 연결된 Hotaru 서버에 등록된 프로젝트(방) 목록과 기본 방을 조회합니다. 조회할 프로젝트 방 이름(room)을 확인할 때 호출하세요.',
      inputSchema: {}
    },
    async () => {
      try {
        if (typeof backend.listProjects !== 'function') {
          return errResult('이 서버 백엔드는 프로젝트 목록 조회를 지원하지 않습니다.');
        }
        const res = await backend.listProjects();
        const projects = res?.projects || [];
        const warnings = projects
          .filter(p => p && p.warning)
          .map(p => `- [${p.room}] ${p.warning}`);
        const warnText = warnings.length > 0 ? `\n\n⚠️ 파일 동기화 경고:\n${warnings.join('\n')}` : '';
        return okResult(
          `서버 프로젝트 ${projects.length}개 (기본 방: ${res?.defaultRoom || '미지정'})${warnText}`,
          res
        );
      } catch (err) {
        return errResult(`프로젝트 목록 조회 실패: ${err.message}`);
      }
    }
  );

  // Resource 1: Current Briefing
  server.registerResource(
    'current-briefing',
    'hotaru://briefing/current',
    {
      title: 'Current Project Briefing',
      description: '현재 프로젝트의 전체 일정, Critical Path, 블로커 및 우선 작업 요약 브리핑',
      mimeType: 'text/markdown'
    },
    async (uri) => {
      const markdown = await backend.getBriefingMarkdown();
      return {
        contents: [{ uri: uri.href, mimeType: 'text/markdown', text: markdown }]
      };
    }
  );

  // Resource 2: All Milestones
  server.registerResource(
    'all-milestones',
    'hotaru://milestones/all',
    {
      title: 'All Project Milestones',
      description: '프로젝트의 전체 마일스톤 JSON 데이터',
      mimeType: 'application/json'
    },
    async (uri) => {
      const milestones = await backend.listMilestones();
      return {
        contents: [{ uri: uri.href, mimeType: 'application/json', text: JSON.stringify(milestones, null, 2) }]
      };
    }
  );

  // Resource 3: Timeline Dividers
  server.registerResource(
    'all-dividers',
    'hotaru://dividers/all',
    {
      title: 'All Timeline Dividers',
      description: '프로젝트의 중간 태스크 날짜 구분선(프로토타입/알파/베타/릴리즈 및 커스텀) JSON 데이터',
      mimeType: 'application/json'
    },
    async (uri) => {
      const dividers = typeof backend.listDividers === 'function' ? await backend.listDividers() : [];
      return {
        contents: [{ uri: uri.href, mimeType: 'application/json', text: JSON.stringify(dividers, null, 2) }]
      };
    }
  );

  // 1. get_project_briefing
  server.registerTool(
    'get_project_briefing',
    {
      title: 'Get Project Briefing',
      description: '프로젝트 전체 요약 브리핑(Critical Path, 미해결 블로커, 금주 마감, 우선 작업 큐) 또는 특정 마일스톤 상세 브리핑을 조회합니다. 작업 시작 시 가장 먼저 호출하세요.',
      inputSchema: {
        milestoneId: z.string().optional().describe('특정 마일스톤 ID (예: "M1"). 생략 시 프로젝트 전체 브리핑 반환'),
        format: z.enum(['markdown', 'json']).optional().default('markdown').describe('출력 형식'),
        room: roomSchema
      }
    },
    async ({ milestoneId, format, room }) => {
      try {
        return await runInRoom(room, async () => {
          if (milestoneId) {
            const milestones = await backend.listMilestones();
            const m = milestones.find(item => item.id === milestoneId);
            if (!m) {
              const hint = milestones.length === 0 ? await buildEmptyRoomHint(room) : '';
              return errResult(`마일스톤 '${milestoneId}'를 찾을 수 없습니다. 사용 가능한 ID: ${milestones.map(x => x.id).join(', ') || '없음'}${hint}`);
            }
            if (format === 'json') return okResult(JSON.stringify(m, null, 2));
            const md = [
              `# [${m.id}] ${m.title}`,
              `- **기간**: ${m.startDate} ~ ${m.endDate} | **담당**: ${formatMilestoneOwners(m)} | **상태**: ${m.status} | **칸반 단계**: ${STAGE_LABELS[deriveStage(m)]} | **태스크 단계**: ${m.phase ? PHASE_LABELS[m.phase] || m.phase : '미지정'}${m.category ? ` | **기능**: ${m.category}` : ''}`,
              `- **선행 작업**: ${(m.predecessors || []).join(', ') || '없음'}`,
              m.briefing ? `\n## 📝 작업 브리핑\n${m.briefing}` : '',
              `\n## ✅ 서브태스크 (${(m.subtasks || []).filter(s => s.done).length}/${(m.subtasks || []).length})`,
              ...(m.subtasks || []).map(s => `- [${s.done ? 'x' : ' '}] (${s.id}) ${s.title}`),
              `\n## ⚠️ 블로커 (${(m.blockers || []).filter(b => !b.resolved).length} 미해결)`,
              ...(m.blockers || []).map(b => `- [${b.resolved ? '해결' : b.tag}] (${b.id}) ${b.category}: ${b.message} (@${b.mention})`),
              m.githubIssueUrl ? `\n## 🔗 GitHub\n- 대표 이슈(동기화): #${m.githubIssueNumber} ${m.githubIssueUrl}` : '',
              ...((m.linkedGitHubIssues || []).length > 0
                ? [
                    `\n## 🔗 연결된 GitHub 이슈 (${m.linkedGitHubIssues.length})`,
                    ...m.linkedGitHubIssues.map(i => `- [${i.state}] ${i.repo}#${i.number} ${i.title} (${i.url})`)
                  ]
                : [])
            ].filter(Boolean).join('\n');
            return okResult(md);
          }

          if (format === 'json') {
            const milestones = await backend.listMilestones();
            const dividers = typeof backend.listDividers === 'function' ? await backend.listDividers() : [];
            const hint = milestones.length === 0 ? await buildEmptyRoomHint(room) : '';
            const syncNotice = await buildSyncStatusNotice();
            return okResult(
              JSON.stringify(
                {
                  count: milestones.length,
                  ...(syncNotice.status?.linked ? { fileSync: syncNotice.status } : {}),
                  milestones,
                  dividers
                },
                null,
                2
              ) + hint
            );
          }
          const milestones = await backend.listMilestones();
          const markdown = await backend.getBriefingMarkdown();
          const hint = milestones.length === 0 ? await buildEmptyRoomHint(room) : '';
          const syncNotice = await buildSyncStatusNotice();
          return okResult(syncNotice.header + markdown + hint);
        });
      } catch (err) {
        return errResult(`브리핑 조회 실패: ${err.message}`);
      }
    }
  );

  // 2. list_milestones
  server.registerTool(
    'list_milestones',
    {
      title: 'List Milestones',
      description: '상태, 칸반 단계, 태스크 단계(프로토타입/알파/베타/릴리즈), 담당자, 활성 블로커 여부, 마감 기간으로 마일스톤을 필터링하여 조회합니다. 각 항목의 stage는 지정값 또는 진행률·일정으로 추정한 단계입니다.',
      inputSchema: {
        status: z.enum(['on_track', 'at_risk', 'delayed']).optional().describe('상태(건강도) 필터'),
        stage: stageSchema.optional().describe('칸반 단계 필터 (todo/in_progress/review/done)'),
        phase: z.enum([...MILESTONE_PHASES, 'unassigned']).optional().describe('태스크 단계 필터 (prototype/alpha/beta/release/unassigned)'),
        owner: z.string().optional().describe('담당자 이름(부분 일치)'),
        category: z.string().optional().describe('기능(카테고리) 이름(부분 일치)'),
        hasActiveBlocker: z.boolean().optional().describe('미해결 블로커 존재 여부'),
        dueBefore: z.string().optional().describe('종료일 상한 (YYYY-MM-DD)'),
        dueAfter: z.string().optional().describe('시작일 하한 (YYYY-MM-DD)'),
        room: roomSchema
      }
    },
    async ({ room, ...filters }) => {
      try {
        return await runInRoom(room, async () => {
          const allItems = await backend.listMilestones();
          let items = allItems.map(m => ({ ...m, stage: deriveStage(m) }));
          if (filters.status) items = items.filter(m => m.status === filters.status);
          if (filters.stage) items = items.filter(m => m.stage === filters.stage);
          if (filters.phase) {
            items = filters.phase === 'unassigned'
              ? items.filter(m => !m.phase)
              : items.filter(m => m.phase === filters.phase);
          }
          if (filters.owner) {
            const q = filters.owner.toLowerCase();
            items = items.filter(m => getMilestoneOwners(m).some(o => o.toLowerCase().includes(q)));
          }
          if (filters.category) {
            const q = filters.category.toLowerCase();
            items = items.filter(m => (m.category || '').toLowerCase().includes(q));
          }
          if (filters.hasActiveBlocker !== undefined) {
            items = items.filter(m => {
              const active = (m.blockers || []).some(b => !b.resolved && b.tag === '블로커 발생');
              return filters.hasActiveBlocker ? active : !active;
            });
          }
          if (filters.dueBefore) items = items.filter(m => m.endDate <= filters.dueBefore);
          if (filters.dueAfter) items = items.filter(m => m.startDate >= filters.dueAfter);
          const hint = allItems.length === 0 ? await buildEmptyRoomHint(room) : '';
          const syncNotice = await buildSyncStatusNotice();
          return okResult(`${syncNotice.header}조회된 마일스톤 ${items.length}개${hint}`, items);
        });
      } catch (err) {
        return errResult(`마일스톤 목록 조회 실패: ${err.message}`);
      }
    }
  );

  // 2-1. list_dividers
  server.registerTool(
    'list_dividers',
    {
      title: 'List Timeline Dividers',
      description: '타임라인에 등록된 중간 태스크 날짜 구분선(프로토타입/알파/베타/릴리즈 및 사용자 작성 구분선)을 날짜순으로 조회합니다.',
      inputSchema: {
        room: roomSchema
      }
    },
    async ({ room }) => {
      try {
        return await runInRoom(room, async () => {
          const dividers = typeof backend.listDividers === 'function' ? await backend.listDividers() : [];
          const today = getTodayStr();
          const enriched = dividers.map(d => {
            const remain = diffDays(today, d.date);
            return {
              ...d,
              daysRemaining: remain,
              dDay: remain === 0 ? 'D-Day' : remain > 0 ? `D-${remain}` : `D+${Math.abs(remain)}`
            };
          });
          return okResult(`등록된 중간 태스크 구분선 ${enriched.length}개`, enriched);
        });
      } catch (err) {
        return errResult(`구분선 목록 조회 실패: ${err.message}`);
      }
    }
  );

  // 2-2. manage_dividers
  server.registerTool(
    'manage_dividers',
    {
      title: 'Manage Timeline Dividers',
      description: '타임라인의 중간 태스크 날짜 구분선을 추가(add), 수정(update), 삭제(delete)합니다. preset(prototype/alpha/beta/release)으로 기본 구분선을 빠르게 추가하거나 label을 직접 지정할 수 있습니다.',
      inputSchema: {
        action: z.enum(['add', 'update', 'delete']).describe('수행할 작업'),
        dividerId: z.string().optional().describe('update/delete 시 대상 구분선 ID (add 시 생략하면 자동 생성)'),
        label: z.string().optional().describe('구분선 이름 (add 시 preset 미지정이면 필수)'),
        date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().describe('구분선 날짜 (YYYY-MM-DD, add 시 필수)'),
        color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional().describe('구분선 색상 (#RRGGBB)'),
        preset: dividerPresetSchema.optional().describe('기본 프리셋 (prototype/alpha/beta/release)'),
        room: roomSchema
      }
    },
    async ({ room, action, dividerId, label, date, color, preset }) => {
      try {
        return await runInRoom(room, async () => {
          if (action === 'add') {
            if (!date) return errResult('구분선 추가(add)에는 date(YYYY-MM-DD)가 필요합니다.');
            const res = await backend.createDivider({ id: dividerId, label, date, color, preset });
            return okResult(`구분선 '${res.divider.label}' (${res.divider.date}) 추가 완료.`, res);
          }
          if (action === 'update') {
            if (!dividerId) return errResult('구분선 수정(update)에는 dividerId가 필요합니다.');
            const res = await backend.updateDivider(dividerId, { label, date, color, preset });
            return okResult(`구분선 '${res.divider.label}' (${res.divider.date}) 수정 완료.`, res);
          }
          if (!dividerId) return errResult('구분선 삭제(delete)에는 dividerId가 필요합니다.');
          const res = await backend.deleteDivider(dividerId);
          return okResult(`구분선 '${dividerId}' 삭제 완료.`, res);
        });
      } catch (err) {
        return errResult(`구분선 ${action} 실패: ${err.message}`);
      }
    }
  );

  // 3. create_milestone
  server.registerTool(
    'create_milestone',
    {
      title: 'Create Milestone',
      description: '새 마일스톤을 생성합니다. 선행 작업(predecessors) 지정 시 순환 의존성을 검증하며, 선택적으로 GitHub/Notion에 즉시 반영할 수 있습니다.',
      inputSchema: {
        id: z.string().optional().describe('직접 지정할 ID (예: "P1", "UI-01"). 생략 시 단계별 자동 채번(프로토타입 P · 알파 A · 베타 B · 릴리즈 R · 미지정 M)'),
        title: z.string().min(1).describe('마일스톤 제목'),
        owner: z.string().optional().describe('대표 담당자. 생략 시 현재 앱에 접속한 계정(프로필 닉네임)으로 지정'),
        owners: z.array(z.string()).optional().describe('복수 담당자 이름 배열 (예: ["김철수", "이영희"]). 지정 시 대표 owner도 첫 번째 항목으로 자동 동기화'),
        startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).describe('시작일 (YYYY-MM-DD)'),
        endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).describe('종료일 (YYYY-MM-DD)'),
        status: z.enum(['on_track', 'at_risk', 'delayed']).optional().default('on_track'),
        stage: stageSchema.optional().describe('칸반 단계. 생략 시 진행률·일정으로 추정'),
        phase: phaseSchema.optional().describe('태스크 단계 (prototype/alpha/beta/release)'),
        ganttOrder: z.number().finite().optional().describe('간트 행 정렬 키 (숫자 오름차순)'),
        category: z.string().optional().describe('기능(카테고리) 이름 (예: "기능 개발", "전투 시스템")'),
        isDiamond: z.boolean().optional().default(false),
        predecessors: z.array(z.string()).optional().default([]),
        briefing: z.string().optional().default('').describe('작업 브리핑 및 핵심 목표'),
        syncToGitHub: z.boolean().optional().default(false),
        syncToNotion: z.boolean().optional().default(false),
        room: roomSchema
      }
    },
    async ({ room, ...args }) => {
      try {
        if (args.startDate > args.endDate) {
          return errResult(`날짜 오류: startDate(${args.startDate})가 endDate(${args.endDate})보다 늦습니다. endDate를 ${args.startDate} 이후로 수정하세요.`);
        }
        const created = await runInRoom(room, () => backend.createMilestone(args));
        const notes = [];
        if (created.githubIssueNumber) notes.push(`GitHub #${created.githubIssueNumber}`);
        if (created.notionPageId) notes.push(`Notion 연동됨`);
        if (Array.isArray(created.syncWarnings) && created.syncWarnings.length > 0) {
          notes.push(`주의: ${created.syncWarnings.join('; ')}`);
        }
        const suffix = notes.length > 0 ? ` (${notes.join(', ')})` : '';
        return okResult(`마일스톤 [${created.id}] '${created.title}' 생성 완료${suffix}.`, created);
      } catch (err) {
        return errResult(err.message);
      }
    }
  );

  // 4. simulate_schedule_shift
  server.registerTool(
    'simulate_schedule_shift',
    {
      title: 'Simulate Schedule Shift',
      description: '실제 데이터를 변경하지 않고 특정 마일스톤을 deltaDays만큼 이동/리사이즈했을 때 후행 마일스톤의 연쇄 지연(cascadeEngine) 영향도를 Dry-Run으로 미리 계산합니다.',
      inputSchema: {
        milestoneId: z.string().describe('기준 마일스톤 ID (예: "M2")'),
        deltaDays: z.number().int().describe('이동 일수 (양수=연기, 음수=앞당김)'),
        mode: z.enum(['move', 'resize']).optional().default('move'),
        room: roomSchema
      }
    },
    async ({ milestoneId, deltaDays, mode, room }) => {
      try {
        const sim = await runInRoom(room, () => backend.simulateShift(milestoneId, deltaDays, mode));
        return okResult(
          `Dry-Run 시뮬레이션: [${milestoneId}] ${deltaDays >= 0 ? `+${deltaDays}` : deltaDays}일(${mode}) 시 후행 ${Object.keys(sim.cascadeEffects).length}개 마일스톤 영향.`,
          sim
        );
      } catch (err) {
        return errResult(err.message);
      }
    }
  );

  // 5. update_milestone
  server.registerTool(
    'update_milestone',
    {
      title: 'Update Milestone',
      description: '마일스톤의 일정, 상태, 칸반 단계, 태스크 단계, 간트 행 순서, 담당자, 브리핑, 선행 의존성을 수정합니다. autoCascade=true이면 후행 일정도 자동 연쇄 조정됩니다.',
      inputSchema: {
        milestoneId: z.string().describe('대상 마일스톤 ID (예: "M2")'),
        title: z.string().optional(),
        owner: z.string().optional(),
        owners: z.array(z.string()).optional().describe('복수 담당자 이름 배열 (예: ["김철수", "이영희"]). 빈 배열이면 미지정으로 변경'),
        status: z.enum(['on_track', 'at_risk', 'delayed']).optional(),
        stage: stageSchema.optional().describe('칸반 단계 (todo/in_progress/review/done)'),
        phase: phaseSchema.nullable().optional().describe('태스크 단계 (prototype/alpha/beta/release, null로 지정 시 해제)'),
        category: z.string().nullable().optional().describe('기능(카테고리) 이름 (null로 지정 시 자동 추론으로 해제)'),
        ganttOrder: z.number().finite().optional().describe('간트 행 정렬 키 (숫자 오름차순)'),
        startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
        endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
        briefing: z.string().optional(),
        predecessors: z.array(z.string()).optional(),
        autoCascade: z.boolean().optional().default(true),
        room: roomSchema
      }
    },
    async ({ milestoneId, room, ...patch }) => {
      try {
        if (patch.startDate && patch.endDate && patch.startDate > patch.endDate) {
          return errResult(`날짜 오류: startDate(${patch.startDate})가 endDate(${patch.endDate})보다 늦습니다.`);
        }
        const res = await runInRoom(room, () => backend.updateMilestone(milestoneId, patch));
        return okResult(
          `[${milestoneId}] 수정 완료 (연쇄 조정 ${Object.keys(res.cascadeEffects || {}).length}건).`,
          res
        );
      } catch (err) {
        return errResult(err.message);
      }
    }
  );

  // 5-0. rename_milestone
  server.registerTool(
    'rename_milestone',
    {
      title: 'Rename Milestone ID',
      description: '마일스톤(태스크)의 ID/번호를 변경합니다. 다른 마일스톤의 선행 의존성(predecessors)과 공유된 계획 문서 스냅샷 키도 자동으로 함께 갱신합니다.',
      inputSchema: {
        milestoneId: z.string().describe('현재 마일스톤 ID (예: "M1")'),
        newId: z.string().min(1).describe('변경할 새 마일스톤 ID (예: "P1", "UI-01"; 공백/|/\\/ 불가, 40자 이하)'),
        room: roomSchema
      }
    },
    async ({ milestoneId, newId, room }) => {
      try {
        const res = await runInRoom(room, () => backend.renameMilestone(milestoneId, newId));
        if (!res.changed) {
          return okResult(`마일스톤 ID가 이미 '${res.newId}'여서 변경 사항이 없습니다.`, res);
        }
        return okResult(
          `마일스톤 ID 변경 완료: [${res.oldId}] → [${res.newId}] (선행 참조 ${res.updatedPredecessorCount}건, 계획 문서 스냅샷 ${res.movedPlanDocCount}건 갱신).`,
          res
        );
      } catch (err) {
        return errResult(`마일스톤 ID 변경 실패: ${err.message}`);
      }
    }
  );

  // 5-0b. delete_milestone
  server.registerTool(
    'delete_milestone',
    {
      title: 'Delete Milestone',
      description: '마일스톤(태스크)을 삭제합니다. 다른 마일스톤의 선행 의존성(predecessors) 참조와 공유된 계획 문서 스냅샷도 함께 정리합니다. GitHub/Notion 원격 항목은 삭제하거나 닫지 않습니다.',
      inputSchema: {
        milestoneId: z.string().describe('삭제할 마일스톤 ID (예: "M3")'),
        room: roomSchema
      }
    },
    async ({ milestoneId, room }) => {
      try {
        const res = await runInRoom(room, () => backend.deleteMilestone(milestoneId));
        return okResult(
          `마일스톤 [${res.deletedId}] 삭제 완료 (남은 마일스톤 ${res.remaining}개, 선행 참조 정리 ${res.updatedPredecessorCount}건, 계획 문서 스냅샷 삭제 ${res.removedPlanDocCount}건).`,
          res
        );
      } catch (err) {
        return errResult(`마일스톤 삭제 실패: ${err.message}`);
      }
    }
  );

  // 5-0c. reorder_milestones
  server.registerTool(
    'reorder_milestones',
    {
      title: 'Reorder Milestones',
      description: '간트 차트에서 마일스톤을 상하로 이동하거나 전체 행 순서를 재정렬합니다. milestoneId와 beforeId/targetIndex/deltaRows 중 하나를 지정하거나, orderedIds 배열로 전체 순서를 지정하세요.',
      inputSchema: {
        milestoneId: z.string().optional().describe('이동할 마일스톤 ID (예: "M3")'),
        beforeId: z.string().nullable().optional().describe('이 ID의 바로 앞(위)으로 이동 (null이면 맨 아래로 이동)'),
        targetIndex: z.number().int().min(0).optional().describe('이동할 0-based 행 인덱스'),
        deltaRows: z.number().int().optional().describe('상하 이동 칸 수 (음수=위로, 양수=아래로)'),
        orderedIds: z.array(z.string()).optional().describe('전체 마일스톤 ID 순서 배열 (예: ["M3", "M1", "M2"])'),
        room: roomSchema
      }
    },
    async ({ room, ...args }) => {
      try {
        const res = await runInRoom(room, () => backend.reorderMilestones(args));
        const orderSummary = (res.milestones || []).map((m, idx) => ({
          index: idx,
          id: m.id,
          title: m.title,
          phase: m.phase ?? null,
          ganttOrder: m.ganttOrder
        }));
        return okResult(
          res.changed
            ? `간트 행 순서 변경 완료: ${orderSummary.map(m => m.id).join(' → ')}`
            : `이미 해당 위치에 있어 변경 사항이 없습니다.`,
          orderSummary
        );
      } catch (err) {
        return errResult(`순서 변경 실패: ${err.message}`);
      }
    }
  );

  // 5-1. link_plan_doc
  server.registerTool(
    'link_plan_doc',
    {
      title: 'Link Plan Document',
      description: '저장소 안의 마크다운 계획 문서를 마일스톤의 "계획 문서"에 연결(add)하거나 해제(remove)합니다. 파일을 직접 읽어 제목·체크박스 수·해시·수정 시각을 자동 계산하므로 planDocs 필드를 수동으로 만들 필요가 없습니다. 같은 path가 이미 있으면 갱신합니다.',
      inputSchema: {
        milestoneId: z.string().describe('대상 마일스톤 ID (예: "M1")'),
        action: z.enum(['add', 'remove']).optional().default('add'),
        path: z.string().describe('저장소 기준 상대 경로, 슬래시 사용 (예: "docs/plan.md")'),
        repoRoot: z.string().optional().describe('저장소 루트 절대 경로. 생략 시 HOTARU_REPO_ROOT 환경변수 사용'),
        shareBody: z.boolean().optional().default(false).describe('본문을 팀 동기화 서버에 공유(읽기 전용 스냅샷). 기본값 false'),
        room: roomSchema
      }
    },
    async ({ milestoneId, action, path: relPath, repoRoot, shareBody, room }) => {
      try {
        return await runInRoom(room, async () => {
          const milestones = await backend.listMilestones();
          const target = milestones.find(m => m.id === milestoneId);
          if (!target) {
            return errResult(`마일스톤 '${milestoneId}'를 찾을 수 없습니다. 사용 가능한 ID: ${milestones.map(x => x.id).join(', ') || '없음'}`);
          }
          // Same precedence as the app's getPlanDocLinks: planDocs wins, legacy planDoc is the fallback.
          const current = target.planDocs ?? (target.planDoc ? [target.planDoc] : []);
          const normalizedPath = String(relPath).replace(/\\/g, '/');
          const others = current.filter(l => l.path !== normalizedPath);

          let next;
          let label;
          let snapshot = null;
          if (action === 'remove') {
            if (others.length === current.length) {
              return errResult(`[${milestoneId}]에 연결되지 않은 문서입니다: ${normalizedPath}`);
            }
            next = others;
            label = '해제';
          } else {
            const root = repoRoot || process.env.HOTARU_REPO_ROOT || process.env.HORIZON_REPO_ROOT;
            const link = buildPlanDocLinkFromFile({
              repoRoot: root,
              relativePath: normalizedPath,
              shareBody,
              ...(await backend.getCurrentUserName?.().then(n => (n ? { author: n } : {})) ?? {})
            });
            if (shareBody) snapshot = buildPlanDocSnapshot(link, root);
            next = [...others, link];
            label = others.length === current.length ? '연결' : '갱신';
          }

          const res = await backend.updateMilestone(milestoneId, { planDocs: next });
          await backend.setPlanDocSnapshot(milestoneId, normalizedPath, snapshot);
          const saved = res.milestone?.planDocs ?? next;
          const entry = saved.find(l => l.path === normalizedPath);
          const progress = entry ? `${entry.checkedCount}/${entry.totalCount}` : '-';
          return okResult(
            `[${milestoneId}] 계획 문서 ${label}: ${normalizedPath} (체크 ${progress}, 연결 문서 총 ${saved.length}개).`,
            saved
          );
        });
      } catch (err) {
        return errResult(`계획 문서 연결 실패: ${err.message}`);
      }
    }
  );

  // 6. manage_subtasks
  server.registerTool(
    'manage_subtasks',
    {
      title: 'Manage Subtasks',
      description: '마일스톤의 체크리스트(서브태스크)를 추가, 완료 토글, 또는 삭제합니다.',
      inputSchema: {
        milestoneId: z.string(),
        action: z.enum(['add', 'toggle', 'delete']),
        subtaskId: z.string().optional().describe('toggle/delete 시 대상 subtask ID'),
        title: z.string().optional().describe('add 시 새 서브태스크 제목'),
        done: z.boolean().optional().describe('toggle 시 완료 여부'),
        room: roomSchema
      }
    },
    async ({ room, ...args }) => {
      try {
        const updated = await runInRoom(room, () => backend.manageSubtask(args));
        return okResult(`[${args.milestoneId}] 서브태스크 ${args.action} 완료.`, updated.subtasks);
      } catch (err) {
        return errResult(err.message);
      }
    }
  );

  // 7. manage_blockers
  server.registerTool(
    'manage_blockers',
    {
      title: 'Manage Blockers',
      description: '마일스톤에 블로커/이슈를 등록하거나 기존 블로커를 해결 처리합니다.',
      inputSchema: {
        milestoneId: z.string(),
        action: z.enum(['add', 'resolve']),
        blockerId: z.string().optional().describe('resolve 시 대상 blocker ID'),
        tag: z.enum(['진행 중', '블로커 발생', '검토 대기']).optional().default('블로커 발생'),
        category: z.string().optional().default('일정/의존성'),
        mention: z.string().optional().default('PM'),
        author: z.string().optional().describe('작성자. 생략 시 현재 앱에 접속한 계정(프로필 닉네임)'),
        message: z.string().optional().describe('add 시 블로커 상세 내용'),
        room: roomSchema
      }
    },
    async ({ room, ...args }) => {
      try {
        const updated = await runInRoom(room, () => backend.manageBlocker(args));
        return okResult(`[${args.milestoneId}] 블로커 ${args.action} 완료.`, updated.blockers);
      } catch (err) {
        return errResult(err.message);
      }
    }
  );

  // 7-1. manage_github_issue_links
  server.registerTool(
    'manage_github_issue_links',
    {
      title: 'Manage Linked GitHub Issues',
      description: '이미 있는 GitHub 이슈를 마일스톤에 추가로 연결(link)·해제(unlink)하거나 연결된 이슈의 제목·상태를 새로고침(refresh)합니다. 양방향 동기화 대상인 대표 이슈(githubIssueNumber)와는 별개이며, GitHub 이슈 자체는 수정하지 않습니다.',
      inputSchema: {
        milestoneId: z.string(),
        action: z.enum(['link', 'unlink', 'refresh']),
        issue: z.string().optional().describe('link/unlink 대상: "12", "#12", "owner/repo#12" 또는 이슈 URL. 번호만 쓰면 설정된 GitHub 저장소 기준'),
        room: roomSchema
      }
    },
    async ({ room, ...args }) => {
      try {
        if (args.action !== 'refresh' && !args.issue) return errResult('link/unlink에는 issue가 필요합니다.');
        const updated = await runInRoom(room, () => backend.manageGitHubIssueLinks(args));
        return okResult(`[${args.milestoneId}] 연결 이슈 ${args.action} 완료.`, updated.linkedGitHubIssues || []);
      } catch (err) {
        return errResult(err.message);
      }
    }
  );

  // 8. sync_github
  server.registerTool(
    'sync_github',
    {
      title: 'Sync GitHub Bidirectional',
      description: 'GitHub Issues 변경 사항을 먼저 점검(preview)하거나 가져오기(pull)·올리기(push)·양방향(bidirectional) 동기화를 수행합니다.',
      inputSchema: {
        mode: z.enum(['preview', 'pull', 'push', 'bidirectional']).optional().default('preview'),
        selectedIds: z.array(z.string()).optional().describe('pull/push 시 선택할 마일스톤 ID 목록 (생략 시 전체 변경분)'),
        policy: z.enum(['latest', 'app', 'remote']).optional().default('latest'),
        pushLocalChanges: z.boolean().optional().default(true),
        room: roomSchema
      }
    },
    async ({ mode, selectedIds, policy, pushLocalChanges, room }) => {
      try {
        const res = await runInRoom(room, () => backend.syncGitHub({ mode, selectedIds, policy, pushLocalChanges }));
        if (mode === 'preview') {
          return okResult(
            `GitHub 변경 점검: 가져오기 ${res.summary.pullCount}건, 올리기 ${res.summary.pushCount}건, 충돌 ${res.summary.conflictCount}건.`,
            res
          );
        }
        return okResult(
          `GitHub '${mode}' 동기화 완료: +${res.importedCount || 0} 신규, ${res.updatedCount || 0} 업데이트, ${res.pushedCount || 0} Push.`,
          res
        );
      } catch (err) {
        return errResult(`GitHub 동기화 실패: ${err.message}`);
      }
    }
  );

  // 10. send_discord_notification
  server.registerTool(
    'send_discord_notification',
    {
      title: 'Send Discord Notification',
      description: '마일스톤에 대한 디스코드 알림을 서버 웹훅으로 보냅니다. 서버의 디스코드 알림 스위치, 이벤트 설정, 태스크별 설정을 따르며 force=true일 때만 이벤트/태스크 설정을 무시합니다. 웹훅 주소는 서버에만 저장됩니다.',
      inputSchema: {
        milestoneId: z.string().describe('알림 대상 마일스톤 ID'),
        event: z.enum(['create', 'update', 'blocker']).describe('알림 종류: 태스크 등록 / 수정 / 블로커 발생'),
        note: z.string().max(500).optional().describe('메시지에 덧붙일 설명'),
        changes: z.array(z.string().max(200)).max(10).optional().describe('update 알림에 표시할 변경 내용'),
        blockerId: z.string().optional().describe('blocker 알림에서 표시할 블로커 ID (생략 시 가장 최근 미해결 블로커)'),
        force: z.boolean().optional().default(false).describe('이벤트/태스크 설정을 무시하고 보냅니다 (마스터 스위치와 웹훅은 필요)'),
        room: roomSchema
      }
    },
    async ({ room, ...args }) => {
      try {
        const res = await runInRoom(room, () => backend.notifyDiscord(args));
        if (!res.queued) {
          const reasons = {
            disabled: '이 프로젝트의 디스코드 알림이 꺼져 있거나 서버에 웹훅이 설정되지 않았습니다.',
            event_off: '프로젝트 설정에서 이 종류의 알림이 꺼져 있습니다. (force=true로 무시할 수 있습니다)',
            task_off: '이 태스크의 알림이 꺼져 있습니다. (force=true로 무시할 수 있습니다)'
          };
          return errResult(reasons[res.reason] || '알림을 보내지 않았습니다.');
        }
        return okResult(`디스코드 알림을 ${res.coalesced ? '대기열에 추가했습니다 (몇 초 안에 한 건으로 묶어 전송)' : '전송 대기열에 추가했습니다'}.`, res);
      } catch (err) {
        return errResult(`디스코드 알림 실패: ${err.message}`);
      }
    }
  );

  // 11. set_task_notification
  server.registerTool(
    'set_task_notification',
    {
      title: 'Set Task Discord Notification',
      description: '태스크별 디스코드 알림 설정을 바꿉니다. on=이 태스크는 항상 알림, off=알림 없음, follow=프로젝트 기본값을 따름.',
      inputSchema: {
        milestoneId: z.string(),
        update: z.enum(['on', 'off', 'follow']).optional().describe('태스크 수정 알림'),
        blocker: z.enum(['on', 'off', 'follow']).optional().describe('블로커 발생 알림'),
        room: roomSchema
      }
    },
    async ({ room, ...args }) => {
      try {
        const milestone = await runInRoom(room, () => backend.setTaskNotification(args));
        return okResult(`'${args.milestoneId}' 태스크의 알림 설정을 변경했습니다.`, { discordNotify: milestone.discordNotify || {} });
      } catch (err) {
        return errResult(`알림 설정 변경 실패: ${err.message}`);
      }
    }
  );

  // 9. sync_notion
  server.registerTool(
    'sync_notion',
    {
      title: 'Sync Notion With Validation Gate',
      description: 'Notion DB 변경 사항을 먼저 점검(preview_pull: 가져오기/올리기 변경분·검증)한 뒤, apply_pull(가져오기) 또는 push_app(올리기)를 선택 실행합니다.',
      inputSchema: {
        mode: z.enum(['preview_pull', 'apply_pull', 'push_app']),
        selectedIds: z.array(z.string()).optional().describe('apply_pull 또는 push_app 시 반영할 마일스톤 ID 목록'),
        policy: z.enum(['latest', 'app', 'remote']).optional().default('latest'),
        room: roomSchema
      }
    },
    async ({ mode, selectedIds, policy, room }) => {
      try {
        const res = await runInRoom(room, () => backend.syncNotion({ mode, selectedIds, policy }));
        return okResult(`Notion '${mode}' 실행 완료.`, res);
      } catch (err) {
        return errResult(`Notion 동기화 실패: ${err.message}`);
      }
    }
  );
}
