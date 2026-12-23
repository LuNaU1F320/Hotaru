import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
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
} from './shared/hotaru-core.mjs';
import { buildPlanDocFromInlineBody } from './shared/plan-doc-pure.mjs';

const STAGE_LABELS = { todo: '할 일', in_progress: '진행 중', review: '검토', done: '완료' };
const PHASE_LABELS = { prototype: '프로토타입', alpha: '알파', beta: '베타', release: '릴리즈' };
const stageSchema = z.enum(MILESTONE_STAGES);
const phaseSchema = z.enum(MILESTONE_PHASES);
const dividerPresetSchema = z.enum(DIVIDER_PRESET_IDS);

function okResult(text, structured) {
  return {
    content: [{ type: 'text', text: structured ? `${text}\n\n\`\`\`json\n${JSON.stringify(structured, null, 2)}\n\`\`\`` : text }]
  };
}

function errResult(message) {
  return { isError: true, content: [{ type: 'text', text: message }] };
}

function registerWorkerMcpTools(server, backend, listProjects) {
  server.registerTool(
    'list_projects',
    {
      title: 'List Server Projects',
      description: '현재 연결된 Cloudflare Hotaru 서버의 프로젝트(방) 목록을 조회합니다.',
      inputSchema: {}
    },
    async () => {
      try {
        if (typeof listProjects !== 'function') {
          return errResult('프로젝트 목록 조회가 지원되지 않습니다.');
        }
        const res = await listProjects();
        return okResult(`서버 프로젝트 ${(res.projects || []).length}개 (현재 방: ${res.defaultRoom || '미지정'})`, res);
      } catch (err) {
        return errResult(`프로젝트 목록 조회 실패: ${err.message}`);
      }
    }
  );

  server.registerResource(
    'current-briefing',
    'hotaru://briefing/current',
    {
      title: 'Current Project Briefing',
      description: '현재 프로젝트의 전체 일정, Critical Path, 블로커 및 우선 작업 요약 브리핑',
      mimeType: 'text/markdown'
    },
    async uri => ({ contents: [{ uri: uri.href, mimeType: 'text/markdown', text: await backend.getBriefingMarkdown() }] })
  );

  server.registerResource(
    'all-milestones',
    'hotaru://milestones/all',
    {
      title: 'All Project Milestones',
      description: '프로젝트의 전체 마일스톤 JSON 데이터',
      mimeType: 'application/json'
    },
    async uri => ({ contents: [{ uri: uri.href, mimeType: 'application/json', text: JSON.stringify(await backend.listMilestones(), null, 2) }] })
  );

  server.registerResource(
    'all-dividers',
    'hotaru://dividers/all',
    {
      title: 'All Timeline Dividers',
      description: '프로젝트의 중간 태스크 날짜 구분선 JSON 데이터',
      mimeType: 'application/json'
    },
    async uri => ({ contents: [{ uri: uri.href, mimeType: 'application/json', text: JSON.stringify(await backend.listDividers(), null, 2) }] })
  );

  server.registerTool(
    'get_project_briefing',
    {
      title: 'Get Project Briefing',
      description: '프로젝트 전체 요약 브리핑 또는 특정 마일스톤 상세 브리핑을 조회합니다.',
      inputSchema: {
        milestoneId: z.string().optional(),
        format: z.enum(['markdown', 'json']).optional().default('markdown')
      }
    },
    async ({ milestoneId, format }) => {
      try {
        if (milestoneId) {
          const milestones = await backend.listMilestones();
          const m = milestones.find(item => item.id === milestoneId);
          if (!m) return errResult(`마일스톤 '${milestoneId}'를 찾을 수 없습니다.`);
          if (format === 'json') return okResult(`마일스톤 ${m.id} 상세 데이터:`, m);
          const stage = deriveStage(m);
          return okResult([
            `# ${m.id}: ${m.title}`,
            `- 담당자: ${formatMilestoneOwners(m)} | 상태: ${m.status} | 단계: ${STAGE_LABELS[stage] || stage}`,
            `- 기간: ${m.startDate} ~ ${m.endDate}`,
            m.briefing ? `\n## 브리핑\n${m.briefing}` : ''
          ].filter(Boolean).join('\n'));
        }
        if (format === 'json') {
          const milestones = await backend.listMilestones();
          const dividers = typeof backend.listDividers === 'function' ? await backend.listDividers() : [];
          return okResult(`전체 마일스톤 ${milestones.length}건, 구분선 ${dividers.length}건`, { milestones, dividers });
        }
        return okResult(await backend.getBriefingMarkdown());
      } catch (err) {
        return errResult(`브리핑 조회 실패: ${err.message}`);
      }
    }
  );

  server.registerTool(
    'list_milestones',
    {
      title: 'List Milestones',
      description: '필터 조건에 맞는 마일스톤 목록을 조회합니다.',
      inputSchema: {
        status: z.enum(['on_track', 'at_risk', 'delayed', 'completed']).optional(),
        stage: stageSchema.optional(),
        phase: z.union([phaseSchema, z.literal('unassigned')]).optional(),
        owner: z.string().optional(),
        owners: z.array(z.string()).optional(),
        hasOpenBlockers: z.boolean().optional()
      }
    },
    async ({ status, stage, phase, owner, hasOpenBlockers }) => {
      try {
        let items = await backend.listMilestones();
        if (status) items = items.filter(m => m.status === status);
        if (stage) items = items.filter(m => deriveStage(m) === stage);
        if (phase === 'unassigned') items = items.filter(m => !m.phase);
        else if (phase) items = items.filter(m => m.phase === phase);
        if (owner) items = items.filter(m => getMilestoneOwners(m).some(o => o.toLowerCase().includes(owner.toLowerCase())));
        if (hasOpenBlockers) items = items.filter(m => (m.blockers || []).some(b => !b.resolved));
        return okResult(`조회된 마일스톤: ${items.length}건`, items);
      } catch (err) {
        return errResult(`목록 조회 실패: ${err.message}`);
      }
    }
  );

  server.registerTool(
    'list_dividers',
    {
      title: 'List Timeline Dividers',
      description: '타임라인에 등록된 중간 태스크 날짜 구분선 목록을 날짜순으로 조회합니다.',
      inputSchema: {}
    },
    async () => {
      try {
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
        return okResult(`등록된 중간 태스크 구분선 ${enriched.length}건`, enriched);
      } catch (err) {
        return errResult(`구분선 조회 실패: ${err.message}`);
      }
    }
  );

  server.registerTool(
    'manage_dividers',
    {
      title: 'Manage Timeline Dividers',
      description: '타임라인의 중간 태스크 날짜 구분선을 추가·수정·삭제합니다.',
      inputSchema: {
        action: z.enum(['add', 'update', 'delete']),
        dividerId: z.string().optional(),
        label: z.string().optional(),
        date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
        color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
        preset: dividerPresetSchema.optional()
      }
    },
    async ({ action, dividerId, label, date, color, preset }) => {
      try {
        if (action === 'add') {
          if (!date) return errResult('구분선 추가(add)에는 date(YYYY-MM-DD)가 필요합니다.');
          const res = await backend.createDivider({ id: dividerId, label, date, color, preset });
          return okResult(`구분선 '${res.divider.label}' (${res.divider.date}) 추가 완료`, res);
        }
        if (action === 'update') {
          if (!dividerId) return errResult('구분선 수정(update)에는 dividerId가 필요합니다.');
          const res = await backend.updateDivider(dividerId, { label, date, color, preset });
          return okResult(`구분선 '${res.divider.label}' (${res.divider.date}) 수정 완료`, res);
        }
        if (!dividerId) return errResult('구분선 삭제(delete)에는 dividerId가 필요합니다.');
        const res = await backend.deleteDivider(dividerId);
        return okResult(`구분선 '${dividerId}' 삭제 완료`, res);
      } catch (err) {
        return errResult(`구분선 ${action} 실패: ${err.message}`);
      }
    }
  );

  server.registerTool(
    'create_milestone',
    {
      title: 'Create Milestone',
      description: '새 마일스톤을 생성합니다.',
      inputSchema: {
        id: z.string().optional(),
        title: z.string(),
        startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        owner: z.string().optional(),
        owners: z.array(z.string()).optional(),
        status: z.enum(['on_track', 'at_risk', 'delayed', 'completed']).optional(),
        stage: stageSchema.optional(),
        phase: phaseSchema.optional(),
        ganttOrder: z.number().optional(),
        isDiamond: z.boolean().optional(),
        predecessors: z.array(z.string()).optional(),
        briefing: z.string().optional(),
        syncToGitHub: z.boolean().optional(),
        syncToNotion: z.boolean().optional()
      }
    },
    async input => {
      try {
        const created = await backend.createMilestone(input);
        return okResult(`마일스톤 '${created.id} (${created.title})' 생성 완료`, created);
      } catch (err) {
        return errResult(`마일스톤 생성 실패: ${err.message}`);
      }
    }
  );

  server.registerTool(
    'simulate_schedule_shift',
    {
      title: 'Simulate Schedule Shift',
      description: '마일스톤 일정 변경 시 후행 마일스톤에 미치는 연쇄 영향을 시뮬레이션합니다.',
      inputSchema: {
        milestoneId: z.string(),
        deltaDays: z.number().int(),
        mode: z.enum(['move', 'resize']).optional().default('move')
      }
    },
    async ({ milestoneId, deltaDays, mode }) => {
      try {
        const sim = await backend.simulateShift(milestoneId, deltaDays, mode);
        return okResult(`시뮬레이션 결과 (${milestoneId}, ${deltaDays >= 0 ? '+' : ''}${deltaDays}일)`, sim);
      } catch (err) {
        return errResult(`시뮬레이션 실패: ${err.message}`);
      }
    }
  );

  server.registerTool(
    'update_milestone',
    {
      title: 'Update Milestone',
      description: '기존 마일스톤의 필드를 수정합니다.',
      inputSchema: {
        milestoneId: z.string(),
        title: z.string().optional(),
        owner: z.string().optional(),
        owners: z.array(z.string()).optional(),
        status: z.enum(['on_track', 'at_risk', 'delayed', 'completed']).optional(),
        stage: stageSchema.optional(),
        phase: z.union([phaseSchema, z.null()]).optional(),
        ganttOrder: z.number().optional(),
        startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
        endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
        predecessors: z.array(z.string()).optional(),
        briefing: z.string().optional(),
        autoCascade: z.boolean().optional().default(true)
      }
    },
    async ({ milestoneId, ...patch }) => {
      try {
        const res = await backend.updateMilestone(milestoneId, patch);
        return okResult(`마일스톤 '${milestoneId}' 수정 완료`, res);
      } catch (err) {
        return errResult(`마일스톤 수정 실패: ${err.message}`);
      }
    }
  );

  server.registerTool(
    'rename_milestone',
    {
      title: 'Rename Milestone ID',
      description: '마일스톤(태스크) ID/번호를 변경하고 선행 의존성 참조와 계획 문서 스냅샷 키를 함께 갱신합니다.',
      inputSchema: {
        milestoneId: z.string(),
        newId: z.string().min(1)
      }
    },
    async ({ milestoneId, newId }) => {
      try {
        const res = await backend.renameMilestone(milestoneId, newId);
        return okResult(
          res.changed ? `마일스톤 ID 변경 완료: '${res.oldId}' → '${res.newId}'` : `이미 '${res.newId}' ID여서 변경 사항이 없습니다.`,
          res
        );
      } catch (err) {
        return errResult(`마일스톤 ID 변경 실패: ${err.message}`);
      }
    }
  );

  server.registerTool(
    'delete_milestone',
    {
      title: 'Delete Milestone',
      description: '마일스톤(태스크)을 삭제하고 선행 의존성 참조와 계획 문서 스냅샷을 함께 정리합니다.',
      inputSchema: {
        milestoneId: z.string()
      }
    },
    async ({ milestoneId }) => {
      try {
        const res = await backend.deleteMilestone(milestoneId);
        return okResult(`마일스톤 '${res.deletedId}' 삭제 완료 (남은 마일스톤 ${res.remaining}건)`, res);
      } catch (err) {
        return errResult(`마일스톤 삭제 실패: ${err.message}`);
      }
    }
  );

  server.registerTool(
    'reorder_milestones',
    {
      title: 'Reorder Milestones',
      description: '간트 차트에서 마일스톤 행 순서를 변경합니다.',
      inputSchema: {
        milestoneId: z.string().optional(),
        beforeId: z.union([z.string(), z.null()]).optional(),
        targetIndex: z.number().int().optional(),
        deltaRows: z.number().int().optional(),
        orderedIds: z.array(z.string()).optional()
      }
    },
    async input => {
      try {
        const res = await backend.reorderMilestones(input);
        return okResult(res.changed ? '순서를 변경했습니다.' : '순서 변동이 없습니다.', res);
      } catch (err) {
        return errResult(`순서 변경 실패: ${err.message}`);
      }
    }
  );

  server.registerTool(
    'link_plan_doc',
    {
      title: 'Link Plan Doc',
      description: '마일스톤에 마크다운 계획 문서를 연결합니다. Cloudflare 서버에서는 인라인 body를 전달해야 합니다.',
      inputSchema: {
        milestoneId: z.string(),
        action: z.enum(['link', 'unlink']).default('link'),
        path: z.string(),
        body: z.string().optional().describe('마크다운 본문 (Cloudflare 원격 서버에서는 필수)'),
        shareBody: z.boolean().optional().default(false)
      }
    },
    async ({ milestoneId, action, path: docPath, body, shareBody }) => {
      try {
        const milestones = await backend.listMilestones();
        const target = milestones.find(m => m.id === milestoneId);
        if (!target) return errResult(`마일스톤 '${milestoneId}'를 찾을 수 없습니다.`);
        const existing = target.planDocs || [];
        if (action === 'unlink') {
          const normalized = docPath.replace(/\\/g, '/');
          const next = existing.filter(d => d.path !== normalized);
          await backend.updateMilestone(milestoneId, { planDocs: next });
          await backend.setPlanDocSnapshot(milestoneId, normalized, null);
          return okResult(`계획 문서 '${normalized}' 연결을 해제했습니다.`);
        }
        const author = (await backend.getCurrentUserName()) || 'AI Agent';
        const { link, snapshot } = buildPlanDocFromInlineBody({ relativePath: docPath, body, shareBody, author });
        const next = [...existing.filter(d => d.path !== link.path), link];
        await backend.updateMilestone(milestoneId, { planDocs: next });
        if (snapshot) await backend.setPlanDocSnapshot(milestoneId, link.path, snapshot);
        return okResult(`계획 문서 '${link.path}'를 '${milestoneId}'에 연결했습니다.`, link);
      } catch (err) {
        return errResult(`계획 문서 연결 실패: ${err.message}`);
      }
    }
  );

  server.registerTool(
    'manage_subtasks',
    {
      title: 'Manage Subtasks',
      description: '마일스톤의 서브태스크를 추가·토글·삭제합니다.',
      inputSchema: {
        milestoneId: z.string(),
        action: z.enum(['add', 'toggle', 'delete']),
        subtaskId: z.string().optional(),
        title: z.string().optional(),
        done: z.boolean().optional()
      }
    },
    async input => {
      try {
        const updated = await backend.manageSubtask(input);
        return okResult(`서브태스크 ${input.action} 완료`, updated);
      } catch (err) {
        return errResult(`서브태스크 처리 실패: ${err.message}`);
      }
    }
  );

  server.registerTool(
    'manage_blockers',
    {
      title: 'Manage Blockers',
      description: '마일스톤의 블로커를 등록하거나 해결 처리합니다.',
      inputSchema: {
        milestoneId: z.string(),
        action: z.enum(['add', 'resolve']),
        blockerId: z.string().optional(),
        tag: z.enum(['블로커 발생', '이슈 해결', '진행 중', '승인 대기']).optional(),
        category: z.string().optional(),
        mention: z.string().optional(),
        author: z.string().optional(),
        message: z.string().optional()
      }
    },
    async input => {
      try {
        const updated = await backend.manageBlocker(input);
        return okResult(`블로커 ${input.action} 완료`, updated);
      } catch (err) {
        return errResult(`블로커 처리 실패: ${err.message}`);
      }
    }
  );

  server.registerTool(
    'manage_github_issue_links',
    {
      title: 'Manage GitHub Issue Links',
      description: '마일스톤에 참조 GitHub 이슈를 연결·해제·새로고침합니다.',
      inputSchema: {
        milestoneId: z.string(),
        action: z.enum(['link', 'unlink', 'refresh']),
        issue: z.string().optional()
      }
    },
    async input => {
      try {
        const updated = await backend.manageGitHubIssueLinks(input);
        return okResult(`GitHub 이슈 연결(${input.action}) 완료`, updated.linkedGitHubIssues || []);
      } catch (err) {
        return errResult(`GitHub 이슈 연결 실패: ${err.message}`);
      }
    }
  );

  server.registerTool(
    'sync_github',
    {
      title: 'Sync GitHub',
      description: '서버에 설정된 GitHub 저장소와 마일스톤을 동기화합니다.',
      inputSchema: {
        mode: z.enum(['preview', 'pull', 'push', 'bidirectional']).optional().default('bidirectional'),
        selectedIds: z.array(z.string()).optional(),
        policy: z.enum(['latest', 'app_wins', 'remote_wins']).optional().default('latest'),
        pushLocalChanges: z.boolean().optional().default(true)
      }
    },
    async input => {
      try {
        const res = await backend.syncGitHub(input);
        return okResult(`GitHub 동기화(${input.mode}) 완료`, res);
      } catch (err) {
        return errResult(`GitHub 동기화 실패: ${err.message}`);
      }
    }
  );

  server.registerTool(
    'sync_notion',
    {
      title: 'Sync Notion',
      description: '서버에 설정된 Notion 데이터베이스와 마일스톤을 동기화합니다.',
      inputSchema: {
        mode: z.enum(['preview_pull', 'apply_pull', 'push_app']),
        selectedIds: z.array(z.string()).optional(),
        policy: z.enum(['latest', 'app_wins', 'remote_wins']).optional().default('latest')
      }
    },
    async input => {
      try {
        const res = await backend.syncNotion(input);
        return okResult(`Notion 동기화(${input.mode}) 완료`, res);
      } catch (err) {
        return errResult(`Notion 동기화 실패: ${err.message}`);
      }
    }
  );

  server.registerTool(
    'notify_discord',
    {
      title: 'Notify Discord',
      description: '프로젝트의 디스코드 웹훅으로 알림을 보냅니다.',
      inputSchema: {
        event: z.enum(['create', 'update', 'blocker']),
        milestoneId: z.string(),
        changes: z.array(z.string()).optional(),
        blockerId: z.string().optional(),
        note: z.string().optional(),
        force: z.boolean().optional().default(false)
      }
    },
    async input => {
      try {
        const res = await backend.notifyDiscord({ ...input, source: 'mcp' });
        return okResult(res.queued ? '디스코드 알림을 전송했습니다.' : `알림을 건너뛰었습니다 (${res.reason || 'disabled'}).`, res);
      } catch (err) {
        return errResult(`디스코드 알림 실패: ${err.message}`);
      }
    }
  );

  server.registerTool(
    'set_task_notification',
    {
      title: 'Set Task Notification',
      description: '특정 태스크의 디스코드 수정/블로커 알림 오버라이드를 설정합니다.',
      inputSchema: {
        milestoneId: z.string(),
        update: z.enum(['on', 'off', 'follow']).optional(),
        blocker: z.enum(['on', 'off', 'follow']).optional()
      }
    },
    async input => {
      try {
        const saved = await backend.setTaskNotification(input);
        return okResult(`태스크 '${saved.id}' 알림 설정 완료`, saved.discordNotify || {});
      } catch (err) {
        return errResult(`태스크 알림 설정 실패: ${err.message}`);
      }
    }
  );
}

/** Handles a stateless Streamable HTTP MCP request against a RoomDO backend. */
export async function handleMcpWebRequest(request, backend, listProjects) {
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true
  });
  const server = new McpServer({ name: 'hotaru-cloudflare-mcp', version: '1.0.0' });
  registerWorkerMcpTools(server, backend, listProjects);
  await server.connect(transport);
  try {
    return await transport.handleRequest(request);
  } finally {
    await transport.close().catch(() => {});
  }
}
