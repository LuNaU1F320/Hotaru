import * as Y from 'yjs';
import { readMilestones, writeMilestones } from './shared/milestone-ydoc.mjs';
import {
  GANTT_ORDER_STEP,
  addDays,
  applyOwnersFields,
  assertValidPhase,
  assertValidStage,
  buildOwnersFields,
  cleanRepo,
  computeMilestoneSyncHash,
  createBaseSnapshot,
  fetchLinkedGitHubIssueOnServer,
  findCyclePath,
  generateProjectBriefingMarkdown,
  normalizeDividers,
  createDividerEntry,
  updateDividerEntry,
  deleteDividerEntry,
  parseGitHubIssueRef,
  planGanttMove,
  previewGitHubOnServer,
  previewNotionOnServer,
  propagateCascade,
  pushAllToNotionOnServer,
  pushMilestoneToGitHubOnServer,
  pushMilestoneToNotionOnServer,
  pushSelectedToGitHubOnServer,
  pushSelectedToNotionOnServer,
  resolveOwnersPatch,
  sortByGanttOrder,
  syncGitHubOnServer,
  validateMilestoneId
} from './shared/hotaru-core.mjs';
import {
  DISCORD_EVENTS,
  decideNotify,
  deliverDiscord,
  describeDiscordConfig,
  loadDiscordConfig,
  queueCoalescedUpdate,
  sanitizeText,
  sendTestDiscord,
  updateDiscordConfig
} from './discord.js';

const STORAGE_KEY_INTEGRATIONS = 'integrations:config';

function defaultIntegrationsConfig() {
  return {
    github: { token: '', repo: '' },
    notion: { token: '', databaseId: '' },
    projectName: 'Hotaru Project',
    targetLaunchDate: '',
    currentUserName: ''
  };
}

export function createRoomBackend(roomDO) {
  const storage = roomDO.ctx.storage;
  const ctx = roomDO.ctx;
  const env = roomDO.env;

  const getMilestones = () => {
    roomDO.loadDoc();
    return sortByGanttOrder(readMilestones(Y, roomDO.doc.getMap('milestones')));
  };

  const replaceMilestonesInDoc = (milestones) => {
    roomDO.loadDoc();
    roomDO.doc.transact(() => {
      writeMilestones(Y, roomDO.doc.getMap('milestones'), milestones, { removeMissing: true });
    });
    return sortByGanttOrder(readMilestones(Y, roomDO.doc.getMap('milestones')));
  };

  const readRoomMeta = () => {
    roomDO.loadDoc();
    const meta = {};
    roomDO.doc.getMap('meta').forEach((value, key) => {
      if (typeof value === 'string' && value.length <= 20000) meta[key] = value;
    });
    return meta;
  };

  const loadIntegrations = async () => {
    const raw = await storage.get(STORAGE_KEY_INTEGRATIONS);
    const base = defaultIntegrationsConfig();
    if (!raw || typeof raw !== 'object') return base;
    return {
      github: { token: String(raw.github?.token || ''), repo: String(raw.github?.repo || '') },
      notion: { token: String(raw.notion?.token || ''), databaseId: String(raw.notion?.databaseId || '') },
      projectName: String(raw.projectName || base.projectName),
      targetLaunchDate: String(raw.targetLaunchDate || ''),
      currentUserName: String(raw.currentUserName || '')
    };
  };

  const saveIntegrations = async (input = {}) => {
    const cur = await loadIntegrations();
    const next = {
      github: {
        token: input.github?.token !== undefined ? String(input.github.token) : cur.github.token,
        repo: input.github?.repo !== undefined ? String(input.github.repo) : cur.github.repo
      },
      notion: {
        token: input.notion?.token !== undefined ? String(input.notion.token) : cur.notion.token,
        databaseId: input.notion?.databaseId !== undefined ? String(input.notion.databaseId) : cur.notion.databaseId
      },
      projectName: typeof input.projectName === 'string' ? input.projectName : cur.projectName,
      targetLaunchDate: typeof input.targetLaunchDate === 'string' ? input.targetLaunchDate : cur.targetLaunchDate,
      currentUserName: typeof input.currentUserName === 'string' ? input.currentUserName : cur.currentUserName
    };
    await storage.put(STORAGE_KEY_INTEGRATIONS, next);
    return next;
  };

  const projectName = async () => {
    const meta = readRoomMeta();
    if (meta.name) return meta.name;
    const cfg = await loadIntegrations();
    return cfg.projectName || 'Hotaru';
  };

  const backend = {
    async listMilestones() {
      return getMilestones();
    },

    async getCurrentUserName() {
      return (await loadIntegrations()).currentUserName || '';
    },

    async getIntegrationsStatus() {
      const cfg = await loadIntegrations();
      return {
        ok: true,
        githubConfigured: Boolean(cfg.github.token && cfg.github.repo),
        githubRepo: cfg.github.repo || '',
        notionConfigured: Boolean(cfg.notion.token && cfg.notion.databaseId),
        projectName: cfg.projectName,
        currentUserName: cfg.currentUserName,
        cloudflare: true
      };
    },

    async saveIntegrationsConfig(input = {}) {
      await saveIntegrations(input);
      return { ok: true, saved: true };
    },

    async getDiscordConfig() {
      return describeDiscordConfig(storage);
    },

    async saveDiscordConfig(input = {}) {
      return updateDiscordConfig(storage, env, input);
    },

    async testDiscord() {
      return sendTestDiscord(storage, ctx, await projectName());
    },

    async notifyDiscord({ event, milestoneId, actor, changes, blockerId, note, source = 'app', force = false } = {}) {
      if (!DISCORD_EVENTS.includes(event)) throw new Error('event는 create, update, blocker 중 하나여야 합니다.');
      if (typeof milestoneId !== 'string' || !milestoneId) throw new Error('milestoneId가 필요합니다.');
      const safeActor = sanitizeText(actor || '', 60);
      const safeChanges = (Array.isArray(changes) ? changes : []).slice(0, 10).map(c => sanitizeText(c, 200)).filter(Boolean);
      const milestone = getMilestones().find(m => m.id === milestoneId);
      if (!milestone) throw new Error(`마일스톤 '${milestoneId}'를 찾을 수 없습니다.`);

      if (event === 'update' && source === 'app' && !note) {
        const config = await loadDiscordConfig(storage);
        const decision = force
          ? { send: config.enabled && Boolean(config.webhookUrl) }
          : decideNotify(config, 'update', milestone);
        if (!decision.send) return { queued: false, reason: decision.reason || 'disabled' };
        await queueCoalescedUpdate(storage, env, ts => roomDO.scheduleAlarm(ts), milestoneId, {
          actor: safeActor,
          changes: safeChanges
        });
        return { queued: true, coalesced: true };
      }

      return deliverDiscord(storage, ctx, {
        event,
        milestone,
        projectName: await projectName(),
        actor: safeActor,
        changes: safeChanges,
        blockerId: typeof blockerId === 'string' ? blockerId : undefined,
        note: note ? sanitizeText(note, 500) : undefined,
        source: source === 'mcp' ? 'mcp' : 'app',
        force: Boolean(force)
      });
    },

    async setTaskNotification({ milestoneId, update, blocker } = {}) {
      const toValue = mode => (mode === 'on' ? true : mode === 'off' ? false : undefined);
      for (const mode of [update, blocker]) {
        if (mode !== undefined && !['on', 'off', 'follow'].includes(mode)) {
          throw new Error("알림 설정은 'on', 'off', 'follow' 중 하나여야 합니다.");
        }
      }
      const milestone = getMilestones().find(m => m.id === milestoneId);
      if (!milestone) throw new Error(`마일스톤 '${milestoneId}'를 찾을 수 없습니다.`);
      const next = { ...(milestone.discordNotify || {}) };
      if (update !== undefined) {
        const v = toValue(update);
        if (v === undefined) delete next.update;
        else next.update = v;
      }
      if (blocker !== undefined) {
        const v = toValue(blocker);
        if (v === undefined) delete next.blocker;
        else next.blocker = v;
      }
      const { milestone: saved } = await backend.updateMilestone(milestoneId, { discordNotify: next });
      return saved;
    },

    async setPlanDocSnapshot(milestoneId, docPath, snapshot) {
      roomDO.loadDoc();
      const map = roomDO.doc.getMap('planDocs');
      const key = `${milestoneId}|${docPath}`;
      if (snapshot) map.set(key, snapshot);
      else map.delete(key);
    },

    async listDividers() {
      const meta = readRoomMeta();
      try {
        return normalizeDividers(JSON.parse(meta.dividers || '[]'));
      } catch {
        return [];
      }
    },

    async createDivider(input) {
      roomDO.loadDoc();
      const current = await backend.listDividers();
      const { divider, dividers } = createDividerEntry(current, input);
      roomDO.doc.transact(() => {
        roomDO.doc.getMap('meta').set('dividers', JSON.stringify(dividers));
      });
      return { divider, dividers };
    },

    async updateDivider(id, patch) {
      roomDO.loadDoc();
      const current = await backend.listDividers();
      const { divider, dividers } = updateDividerEntry(current, id, patch);
      roomDO.doc.transact(() => {
        roomDO.doc.getMap('meta').set('dividers', JSON.stringify(dividers));
      });
      return { divider, dividers };
    },

    async deleteDivider(id) {
      roomDO.loadDoc();
      const current = await backend.listDividers();
      const { deletedId, dividers } = deleteDividerEntry(current, id);
      roomDO.doc.transact(() => {
        roomDO.doc.getMap('meta').set('dividers', JSON.stringify(dividers));
      });
      return { deletedId, dividers };
    },

    async getBriefingMarkdown() {
      const cfg = await loadIntegrations();
      const milestones = getMilestones();
      const meta = readRoomMeta();
      const dividers = await backend.listDividers();
      return generateProjectBriefingMarkdown(
        meta.name || cfg.projectName,
        milestones,
        meta.targetLaunchDate || cfg.targetLaunchDate || undefined,
        dividers
      );
    },

    async createMilestone(input) {
      const milestones = getMilestones();
      const cfg = await loadIntegrations();
      assertValidStage(input.stage);
      assertValidPhase(input.phase);
      const phasePrefix = { prototype: 'P', alpha: 'A', beta: 'B', release: 'R' }[input.phase] || 'M';
      const prefixRe = new RegExp(`^${phasePrefix}(\\d+)$`, 'i');
      const maxNum = milestones.reduce((max, m) => {
        const match = prefixRe.exec(String(m.id).trim());
        const n = match ? parseInt(match[1], 10) : NaN;
        return Number.isNaN(n) ? max : Math.max(max, n);
      }, 0);
      const requestedId = typeof input.id === 'string' ? input.id.trim() : '';
      if (requestedId && (/[\s|/\\]/.test(requestedId) || requestedId.length > 40)) {
        throw new Error('유효하지 않은 마일스톤 ID입니다. (공백, |, /, \\ 불가, 40자 이하)');
      }
      const id = requestedId && !milestones.some(m => m.id === requestedId) ? requestedId : `${phasePrefix}${maxNum + 1}`;
      const preds = input.predecessors || [];
      for (const pId of preds) {
        if (!milestones.some(m => m.id === pId)) {
          throw new Error(`선행 마일스톤 '${pId}'가 존재하지 않습니다. 현재 마일스톤 ID 목록: ${milestones.map(m => m.id).join(', ') || '없음'}`);
        }
        const cycle = findCyclePath(milestones, id, pId);
        if (cycle) {
          throw new Error(`순환 의존성 오류: '${pId} -> ${id}' 연결 시 순환(${cycle.join(' -> ')})이 발생합니다.`);
        }
      }
      const now = new Date().toISOString();
      const fallbackOwner = cfg.currentUserName || '미지정';
      const rawOwners =
        Array.isArray(input.owners) && input.owners.length > 0
          ? input.owners
          : [input.owner || fallbackOwner];
      const ownerFields = buildOwnersFields(rawOwners, Array.isArray(input.owners) && input.owners.length > 1);
      const created = {
        id,
        title: input.title.trim(),
        owner: ownerFields.owner,
        ...(ownerFields.owners ? { owners: ownerFields.owners } : {}),
        status: input.status || 'on_track',
        startDate: input.startDate,
        endDate: input.isDiamond ? input.startDate : input.endDate,
        isDiamond: Boolean(input.isDiamond),
        predecessors: preds,
        ...(input.stage ? { stage: input.stage } : {}),
        ...(input.phase ? { phase: input.phase } : {}),
        ...(typeof input.ganttOrder === 'number' && Number.isFinite(input.ganttOrder) ? { ganttOrder: input.ganttOrder } : {}),
        briefing: input.briefing || '',
        subtasks: [{ id: `st-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, title: '세부 실행 계획 수립', done: false }],
        blockers: [],
        updatedAt: now
      };
      const next = [...milestones, created];
      const preDates = {};
      milestones.forEach(m => { preDates[m.id] = { startDate: m.startDate, endDate: m.endDate }; });
      if (preds.length > 0) propagateCascade(next, preds, preDates);
      let finalMilestone = next.find(m => m.id === id) || created;
      const syncWarnings = [];

      if (input.syncToGitHub) {
        if (cfg.github.token && cfg.github.repo) {
          try {
            const ghRes = await pushMilestoneToGitHubOnServer(cfg.github.token, cfg.github.repo, finalMilestone, next);
            finalMilestone = {
              ...finalMilestone,
              githubIssueNumber: ghRes.issueNumber,
              githubIssueUrl: ghRes.issueUrl,
              githubUpdatedAt: ghRes.updatedAt || new Date().toISOString(),
              githubSyncedHash: ghRes.syncedHash,
              externalSyncSource: 'github'
            };
            finalMilestone.baseSnapshot = createBaseSnapshot(finalMilestone);
          } catch (err) {
            syncWarnings.push(`GitHub 반영 실패: ${err.message}`);
          }
        } else {
          syncWarnings.push('GitHub 연동 설정이 없어 반영을 건너뛰었습니다.');
        }
      }

      if (input.syncToNotion) {
        if (cfg.notion.token && cfg.notion.databaseId) {
          try {
            const ntRes = await pushMilestoneToNotionOnServer(cfg.notion.token, cfg.notion.databaseId, finalMilestone);
            finalMilestone = {
              ...finalMilestone,
              notionPageId: ntRes.pageId,
              notionPageUrl: ntRes.pageUrl,
              notionLastEditedTime: ntRes.lastEditedTime,
              notionSyncedHash: ntRes.syncedHash,
              externalSyncSource: finalMilestone.externalSyncSource || 'notion'
            };
            finalMilestone.baseSnapshot = createBaseSnapshot(finalMilestone);
          } catch (err) {
            syncWarnings.push(`Notion 반영 실패: ${err.message}`);
          }
        } else {
          syncWarnings.push('Notion 연동 설정이 없어 반영을 건너뛰었습니다.');
        }
      }

      const finalNext = next.map(m => (m.id === finalMilestone.id ? finalMilestone : m));
      replaceMilestonesInDoc(finalNext);
      return syncWarnings.length > 0 ? { ...finalMilestone, syncWarnings } : finalMilestone;
    },

    async simulateShift(milestoneId, deltaDays, mode = 'move') {
      const milestones = getMilestones();
      const cloned = JSON.parse(JSON.stringify(milestones));
      const target = cloned.find(m => m.id === milestoneId);
      if (!target) {
        throw new Error(`마일스톤 '${milestoneId}'를 찾을 수 없습니다. 유효한 ID: ${milestones.map(m => m.id).join(', ')}`);
      }
      const preDates = {};
      cloned.forEach(m => { preDates[m.id] = { startDate: m.startDate, endDate: m.endDate }; });
      if (mode === 'resize') {
        target.endDate = addDays(target.endDate, deltaDays);
        if (target.endDate < target.startDate) target.endDate = target.startDate;
      } else {
        target.startDate = addDays(target.startDate, deltaDays);
        target.endDate = addDays(target.endDate, deltaDays);
      }
      const cascadeEffects = propagateCascade(cloned, [milestoneId], preDates);
      return {
        milestoneId,
        shiftedTarget: target,
        cascadeEffects,
        affectedMilestones: cloned.filter(m => m.id === milestoneId || cascadeEffects[m.id])
      };
    },

    async updateMilestone(milestoneId, patch) {
      const milestones = getMilestones();
      const cloned = JSON.parse(JSON.stringify(milestones));
      const idx = cloned.findIndex(m => m.id === milestoneId);
      if (idx === -1) {
        throw new Error(`마일스톤 '${milestoneId}'를 찾을 수 없습니다. 유효한 ID: ${milestones.map(m => m.id).join(', ')}`);
      }
      assertValidStage(patch.stage);
      assertValidPhase(patch.phase);
      if ('id' in patch && patch.id !== undefined && String(patch.id).trim() !== milestoneId) {
        throw new Error('마일스톤 ID는 update_milestone으로 변경할 수 없습니다. rename_milestone(또는 POST /api/milestones/:id/rename)을 사용하세요.');
      }
      if (patch.predecessors) {
        for (const pId of patch.predecessors) {
          if (!cloned.some(m => m.id === pId)) throw new Error(`선행 마일스톤 '${pId}'가 존재하지 않습니다.`);
          const cycle = findCyclePath(cloned, milestoneId, pId);
          if (cycle) throw new Error(`${pId} -> ${milestoneId} 추가 시 ${cycle.join(' -> ')} 순환 의존성이 발생합니다.`);
        }
      }
      const preDates = {};
      cloned.forEach(m => { preDates[m.id] = { startDate: m.startDate, endDate: m.endDate }; });
      const { autoCascade = true, id: _ignoredId, ...fields } = patch;
      const cleanPatch = Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== undefined));
      const clearPhase = cleanPatch.phase === null;
      if (clearPhase) delete cleanPatch.phase;
      const resolvedOwners = resolveOwnersPatch(cloned[idx], cleanPatch);
      let nextMilestone = { ...cloned[idx], ...cleanPatch, updatedAt: new Date().toISOString() };
      if (clearPhase) delete nextMilestone.phase;
      if (resolvedOwners) nextMilestone = applyOwnersFields(nextMilestone, resolvedOwners);
      cloned[idx] = nextMilestone;

      let cascadeEffects = {};
      if (autoCascade && (cleanPatch.startDate || cleanPatch.endDate || cleanPatch.predecessors)) {
        cascadeEffects = propagateCascade(cloned, [milestoneId], preDates);
      }
      const saved = replaceMilestonesInDoc(cloned);
      return { milestone: saved.find(m => m.id === milestoneId) || cloned[idx], cascadeEffects };
    },

    async reorderMilestones({ milestoneId, beforeId, targetIndex, deltaRows, orderedIds } = {}) {
      const milestones = getMilestones();
      const now = new Date().toISOString();
      if (Array.isArray(orderedIds)) {
        if (milestoneId !== undefined || beforeId !== undefined || targetIndex !== undefined || deltaRows !== undefined) {
          throw new Error('orderedIds는 milestoneId/beforeId/targetIndex/deltaRows와 함께 지정할 수 없습니다.');
        }
        if (orderedIds.length === 0) throw new Error('orderedIds는 비어 있을 수 없습니다.');
        const seen = new Set();
        const byId = new Map(milestones.map(m => [m.id, m]));
        for (const id of orderedIds) {
          if (!byId.has(id)) throw new Error(`마일스톤 '${id}'를 찾을 수 없습니다.`);
          if (seen.has(id)) throw new Error(`orderedIds에 중복된 ID '${id}'가 있습니다.`);
          seen.add(id);
        }
        const arranged = [...orderedIds.map(id => byId.get(id)), ...milestones.filter(m => !seen.has(m.id))];
        let anyChanged = false;
        const next = arranged.map((m, i) => {
          const nextOrder = (i + 1) * GANTT_ORDER_STEP;
          const prevIdx = milestones.findIndex(item => item.id === m.id);
          const changed = prevIdx !== i || m.ganttOrder !== nextOrder;
          if (changed) anyChanged = true;
          return changed ? { ...m, ganttOrder: nextOrder, updatedAt: now } : m;
        });
        if (!anyChanged) return { changed: false, milestones };
        return { changed: true, milestones: replaceMilestonesInDoc(next) };
      }

      if (!milestoneId) throw new Error('milestoneId 또는 orderedIds를 지정해야 합니다.');
      if (!milestones.some(m => m.id === milestoneId)) throw new Error(`마일스톤 '${milestoneId}'를 찾을 수 없습니다.`);
      let resolvedBeforeId;
      if (beforeId !== undefined) {
        if (beforeId !== null && !milestones.some(m => m.id === beforeId)) throw new Error(`대상 beforeId '${beforeId}'를 찾을 수 없습니다.`);
        resolvedBeforeId = beforeId;
      } else if (typeof targetIndex === 'number' && Number.isFinite(targetIndex)) {
        const others = milestones.filter(m => m.id !== milestoneId);
        const clamped = Math.max(0, Math.min(others.length, Math.trunc(targetIndex)));
        resolvedBeforeId = clamped < others.length ? others[clamped].id : null;
      } else if (typeof deltaRows === 'number' && Number.isFinite(deltaRows)) {
        const curIdx = milestones.findIndex(m => m.id === milestoneId);
        const others = milestones.filter(m => m.id !== milestoneId);
        const nextIdx = Math.max(0, Math.min(others.length, curIdx + Math.trunc(deltaRows)));
        resolvedBeforeId = nextIdx < others.length ? others[nextIdx].id : null;
      } else {
        throw new Error('beforeId, targetIndex, deltaRows 또는 orderedIds 중 하나를 지정해야 합니다.');
      }
      const reordered = planGanttMove(milestones, milestoneId, resolvedBeforeId, now);
      if (!reordered) return { changed: false, milestones };
      return { changed: true, milestones: replaceMilestonesInDoc(reordered) };
    },

    async renameMilestone(oldId, newId) {
      const milestones = getMilestones();
      const target = milestones.find(m => m.id === oldId);
      if (!target) {
        throw new Error(`마일스톤 '${oldId}'를 찾을 수 없습니다. 유효한 ID: ${milestones.map(m => m.id).join(', ') || '없음'}`);
      }
      const trimmed = String(newId ?? '').trim();
      const validationError = validateMilestoneId(trimmed, milestones.map(m => m.id), oldId);
      if (validationError) throw new Error(validationError);
      if (trimmed === oldId) {
        return { changed: false, oldId, newId: oldId, milestone: target, updatedPredecessorCount: 0, movedPlanDocCount: 0 };
      }

      const now = new Date().toISOString();
      const changedMilestones = [];
      let updatedPredecessorCount = 0;
      for (const m of milestones) {
        const preds = m.predecessors || [];
        const hasRef = preds.includes(oldId);
        const nextPreds = hasRef ? preds.map(p => (p === oldId ? trimmed : p)) : preds;
        if (m.id === oldId) {
          changedMilestones.push({ ...m, id: trimmed, predecessors: nextPreds, updatedAt: now });
        } else if (hasRef) {
          updatedPredecessorCount += 1;
          changedMilestones.push({ ...m, predecessors: nextPreds, updatedAt: now });
        }
      }

      roomDO.loadDoc();
      const yMilestones = roomDO.doc.getMap('milestones');
      const yPlanDocs = roomDO.doc.getMap('planDocs');
      const oldPrefix = `${oldId}|`;
      let movedPlanDocCount = 0;

      roomDO.doc.transact(() => {
        yMilestones.delete(oldId);
        writeMilestones(Y, yMilestones, changedMilestones, { removeMissing: false });
        const moves = [];
        yPlanDocs.forEach((value, key) => {
          if (key.startsWith(oldPrefix)) moves.push([key, value]);
        });
        for (const [key, value] of moves) {
          yPlanDocs.delete(key);
          yPlanDocs.set(`${trimmed}|${key.slice(oldPrefix.length)}`, value);
          movedPlanDocCount += 1;
        }
      });

      const saved = getMilestones();
      return {
        changed: true,
        oldId,
        newId: trimmed,
        milestone: saved.find(m => m.id === trimmed) || changedMilestones.find(m => m.id === trimmed),
        updatedPredecessorCount,
        movedPlanDocCount
      };
    },

    async deleteMilestone(milestoneId) {
      const milestones = getMilestones();
      if (!milestones.some(m => m.id === milestoneId)) {
        throw new Error(`마일스톤 '${milestoneId}'를 찾을 수 없습니다. 유효한 ID: ${milestones.map(m => m.id).join(', ') || '없음'}`);
      }
      const now = new Date().toISOString();
      const updatedPredecessors = [];
      for (const m of milestones) {
        if (m.id === milestoneId) continue;
        const preds = m.predecessors || [];
        if (preds.includes(milestoneId)) {
          updatedPredecessors.push({ ...m, predecessors: preds.filter(p => p !== milestoneId), updatedAt: now });
        }
      }

      roomDO.loadDoc();
      const yMilestones = roomDO.doc.getMap('milestones');
      const yPlanDocs = roomDO.doc.getMap('planDocs');
      const prefix = `${milestoneId}|`;
      let removedPlanDocCount = 0;

      roomDO.doc.transact(() => {
        yMilestones.delete(milestoneId);
        if (updatedPredecessors.length > 0) {
          writeMilestones(Y, yMilestones, updatedPredecessors, { removeMissing: false });
        }
        const keysToDelete = [];
        yPlanDocs.forEach((_, key) => {
          if (key.startsWith(prefix)) keysToDelete.push(key);
        });
        for (const key of keysToDelete) {
          yPlanDocs.delete(key);
          removedPlanDocCount += 1;
        }
      });

      return {
        deletedId: milestoneId,
        remaining: getMilestones().length,
        updatedPredecessorCount: updatedPredecessors.length,
        removedPlanDocCount
      };
    },

    async manageSubtask({ milestoneId, action, subtaskId, title, done }) {
      const milestones = getMilestones();
      const idx = milestones.findIndex(m => m.id === milestoneId);
      if (idx === -1) throw new Error(`마일스톤 '${milestoneId}'를 찾을 수 없습니다.`);
      const target = { ...milestones[idx], subtasks: [...(milestones[idx].subtasks || [])] };
      if (action === 'add') {
        if (!title) throw new Error('서브태스크 추가 시 title이 필요합니다.');
        target.subtasks.push({ id: `st-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, title: title.trim(), done: Boolean(done) });
      } else if (action === 'toggle') {
        target.subtasks = target.subtasks.map(s => (s.id === subtaskId ? { ...s, done: done ?? !s.done } : s));
      } else if (action === 'delete') {
        target.subtasks = target.subtasks.filter(s => s.id !== subtaskId);
      }
      target.updatedAt = new Date().toISOString();
      milestones[idx] = target;
      replaceMilestonesInDoc(milestones);
      return target;
    },

    async manageBlocker({ milestoneId, action, blockerId, tag, category, mention, author, message }) {
      const milestones = getMilestones();
      const idx = milestones.findIndex(m => m.id === milestoneId);
      if (idx === -1) throw new Error(`마일스톤 '${milestoneId}'를 찾을 수 없습니다.`);
      const cfg = await loadIntegrations();
      const target = { ...milestones[idx], blockers: [...(milestones[idx].blockers || [])] };
      if (action === 'add') {
        if (!message) throw new Error('블로커 등록 시 message가 필요합니다.');
        target.blockers.unshift({
          id: `b-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          tag: tag || '블로커 발생',
          category: category || '일반',
          mention: mention || 'PM',
          author: author || cfg.currentUserName || '알 수 없음',
          message,
          createdAt: new Date().toISOString(),
          resolved: false
        });
        if ((tag || '블로커 발생') === '블로커 발생' && target.status === 'on_track') {
          target.status = 'at_risk';
        }
      } else if (action === 'resolve') {
        target.blockers = target.blockers.map(b => (b.id === blockerId ? { ...b, resolved: true } : b));
      }
      target.updatedAt = new Date().toISOString();
      milestones[idx] = target;
      replaceMilestonesInDoc(milestones);
      return target;
    },

    async manageGitHubIssueLinks({ milestoneId, action, issue }) {
      const cfg = await loadIntegrations();
      const findTarget = () => {
        const milestones = getMilestones();
        const idx = milestones.findIndex(m => m.id === milestoneId);
        if (idx === -1) throw new Error(`마일스톤 '${milestoneId}'를 찾을 수 없습니다.`);
        return { milestones, idx, target: milestones[idx] };
      };
      const sameIssue = ref => i => i.number === ref.number && i.repo.toLowerCase() === ref.repo.toLowerCase();
      const save = linkedGitHubIssues => {
        const { milestones, idx, target } = findTarget();
        const next = { ...target, linkedGitHubIssues, updatedAt: new Date().toISOString() };
        milestones[idx] = next;
        replaceMilestonesInDoc(milestones);
        return next;
      };

      if (action === 'refresh') {
        const linked = findTarget().target.linkedGitHubIssues || [];
        const results = await Promise.allSettled(linked.map(i => fetchLinkedGitHubIssueOnServer(cfg.github.token, i.repo, i.number)));
        const fresh = new Map();
        for (const r of results) {
          if (r.status === 'fulfilled') fresh.set(`${r.value.repo.toLowerCase()}#${r.value.number}`, r.value);
        }
        const current = findTarget().target.linkedGitHubIssues || [];
        return save(current.map(i => {
          const next = fresh.get(`${i.repo.toLowerCase()}#${i.number}`);
          return next ? { ...i, title: next.title, state: next.state, url: next.url, refreshedAt: next.refreshedAt } : i;
        }));
      }

      const ref = parseGitHubIssueRef(issue, cfg.github.repo);
      if (!ref) throw new Error('issue에는 이슈 번호(#12), owner/repo#12 또는 이슈 URL이 필요합니다.');
      if (action === 'unlink') {
        const current = findTarget().target.linkedGitHubIssues || [];
        if (!current.some(sameIssue(ref))) throw new Error(`${ref.repo}#${ref.number}은 연결되어 있지 않습니다.`);
        return save(current.filter(i => !sameIssue(ref)(i)));
      }
      if (action !== 'link') throw new Error(`지원하지 않는 action입니다: ${action}`);
      const before = findTarget().target;
      if (before.githubIssueNumber === ref.number && cleanRepo(cfg.github.repo || '').toLowerCase() === ref.repo.toLowerCase()) {
        throw new Error(`#${ref.number}은 이미 이 태스크와 동기화 중인 대표 이슈입니다.`);
      }
      if ((before.linkedGitHubIssues || []).some(sameIssue(ref))) {
        throw new Error(`${ref.repo}#${ref.number}은 이미 연결되어 있습니다.`);
      }
      const fetched = await fetchLinkedGitHubIssueOnServer(cfg.github.token, ref.repo, ref.number);
      const current = findTarget().target.linkedGitHubIssues || [];
      return save([...current, { ...fetched, linkedBy: cfg.currentUserName || undefined, linkedAt: new Date().toISOString() }]);
    },

    async syncGitHub({ mode = 'bidirectional', selectedIds, policy = 'latest', pushLocalChanges = true } = {}) {
      const cfg = await loadIntegrations();
      if (!cfg.github.token || !cfg.github.repo) {
        throw new Error('GitHub 토큰 또는 저장소가 이 서버에 설정되지 않았습니다. 앱의 연동 설정 또는 프로젝트 설정 > 서버 연결에서 서버에 저장하세요.');
      }
      const milestones = getMilestones();
      if (mode === 'preview') {
        return previewGitHubOnServer(cfg.github.token, cfg.github.repo, milestones, 'Hotaru', policy);
      }
      if (mode === 'pull') {
        const preview = await previewGitHubOnServer(cfg.github.token, cfg.github.repo, milestones, 'Hotaru', policy);
        const selectedSet = selectedIds && selectedIds.length > 0 ? new Set(selectedIds) : null;
        const toApply = preview.pullItems.filter(item => !selectedSet || selectedSet.has(item.id));
        const working = JSON.parse(JSON.stringify(milestones));
        for (const item of toApply) {
          if (!item.proposedMilestone) continue;
          const stamped = {
            ...item.proposedMilestone,
            githubSyncedHash: computeMilestoneSyncHash(item.proposedMilestone),
            baseSnapshot: createBaseSnapshot(item.proposedMilestone),
            updatedAt: new Date().toISOString()
          };
          const idx = working.findIndex(m => m.id === stamped.id || (stamped.githubIssueNumber && m.githubIssueNumber === stamped.githubIssueNumber));
          if (idx !== -1) working[idx] = stamped;
          else working.push(stamped);
        }
        replaceMilestonesInDoc(working);
        return {
          mergedMilestones: working,
          importedCount: toApply.filter(i => i.action === 'create').length,
          updatedCount: toApply.filter(i => i.action !== 'create').length,
          pushedCount: 0
        };
      }
      if (mode === 'push') {
        const res = await pushSelectedToGitHubOnServer(cfg.github.token, cfg.github.repo, milestones, selectedIds);
        replaceMilestonesInDoc(res.mergedMilestones);
        return { ...res, importedCount: 0, updatedCount: 0 };
      }
      const res = await syncGitHubOnServer(cfg.github.token, cfg.github.repo, milestones, 'Hotaru', policy, pushLocalChanges);
      replaceMilestonesInDoc(res.mergedMilestones);
      return res;
    },

    async syncNotion({ mode, selectedIds, policy = 'latest' }) {
      const cfg = await loadIntegrations();
      if (!cfg.notion.token || !cfg.notion.databaseId) {
        throw new Error('Notion 토큰 또는 Database ID가 이 서버에 설정되지 않았습니다. 앱의 연동 설정 또는 프로젝트 설정 > 서버 연결에서 서버에 저장하세요.');
      }
      const milestones = getMilestones();
      if (mode === 'preview_pull') {
        const preview = await previewNotionOnServer(cfg.notion.token, cfg.notion.databaseId, milestones, 'Hotaru', policy);
        roomDO.lastNotionPreview = preview;
        return preview;
      }
      if (mode === 'apply_pull') {
        if (!roomDO.lastNotionPreview) {
          roomDO.lastNotionPreview = await previewNotionOnServer(cfg.notion.token, cfg.notion.databaseId, milestones, 'Hotaru', policy);
        }
        const toApply = roomDO.lastNotionPreview.items.filter(item => {
          if (item.validationErrors.length > 0 || item.action === 'unchanged') return false;
          return !selectedIds || selectedIds.length === 0 || selectedIds.includes(item.id);
        });
        const working = JSON.parse(JSON.stringify(milestones));
        const preDates = {};
        working.forEach(m => { preDates[m.id] = { startDate: m.startDate, endDate: m.endDate }; });
        const changedIds = [];
        for (const item of toApply) {
          const stamped = {
            ...item.proposedMilestone,
            notionSyncedHash: computeMilestoneSyncHash(item.proposedMilestone),
            baseSnapshot: createBaseSnapshot(item.proposedMilestone),
            updatedAt: new Date().toISOString()
          };
          const idx = working.findIndex(m => m.id === stamped.id || (stamped.notionPageId && m.notionPageId === stamped.notionPageId));
          if (idx !== -1) working[idx] = stamped;
          else working.push(stamped);
          changedIds.push(stamped.id);
        }
        const cascadeInfo = changedIds.length > 0 ? propagateCascade(working, changedIds, preDates) : {};
        replaceMilestonesInDoc(working);
        return { appliedCount: changedIds.length, cascadeInfo };
      }
      if (mode === 'push_app') {
        const res = selectedIds && selectedIds.length > 0
          ? await pushSelectedToNotionOnServer(cfg.notion.token, cfg.notion.databaseId, milestones, selectedIds)
          : await pushAllToNotionOnServer(cfg.notion.token, cfg.notion.databaseId, milestones);
        replaceMilestonesInDoc(res.updatedMilestones);
        return { pushedCount: res.pushedCount };
      }
      throw new Error(`지원하지 않는 Notion sync mode: ${mode}`);
    }
  };

  return backend;
}
