#!/usr/bin/env node

/**
 * Hotaru Stdio MCP Server
 * Connects local MCP-capable AI agents
 * to the live Hotaru Tailscale Sync & Y.Doc Bridge (:38124).
 */

import { AsyncLocalStorage } from 'node:async_hooks';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { registerHotaruMcpTools } from './mcp-tools.mjs';

const SERVER_URL = (process.env.HOTARU_SERVER_URL || process.env.HORIZON_SERVER_URL || 'http://127.0.0.1:38124').replace(/\/$/, '');
const ROOM = (process.env.HOTARU_ROOM || '').trim();
const API_TOKEN = process.env.HOTARU_API_TOKEN || process.env.HORIZON_API_TOKEN || process.env.SYNC_API_TOKEN || '';
const roomOverride = new AsyncLocalStorage();

async function bridgeRequest(endpoint, method = 'GET', body) {
  const activeRoom = (roomOverride.getStore() || ROOM || '').trim();
  const headers = {
    'Content-Type': 'application/json',
    ...(activeRoom ? { 'X-Hotaru-Room': activeRoom } : {}),
    ...(API_TOKEN ? { Authorization: `Bearer ${API_TOKEN}` } : {})
  };
  let res;
  try {
    res = await fetch(`${SERVER_URL}${endpoint}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined
    });
  } catch (err) {
    throw new Error(`Hotaru Sync Server(${SERVER_URL})에 연결할 수 없습니다. 'scripts/dev/Run-SyncServer.bat' 또는 'npm run sync-server'가 실행 중인지 확인하세요. (${err.message})`);
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `HTTP ${res.status} 오류`);
  }
  return data;
}

const remoteBackend = {
  withRoom(room, fn) {
    return roomOverride.run(room, fn);
  },
  async listProjects() {
    return bridgeRequest('/api/projects');
  },
  async listMilestones() {
    const data = await bridgeRequest('/api/milestones');
    return data.milestones || [];
  },
  async getRoomSyncStatus() {
    try {
      return await bridgeRequest('/api/room/file-link');
    } catch {
      return null;
    }
  },
  async getCurrentUserName() {
    const data = await bridgeRequest('/api/integrations/status');
    return data.currentUserName || '';
  },
  async getBriefingMarkdown() {
    const data = await bridgeRequest('/api/briefing');
    return data.markdown || '';
  },
  async listDividers() {
    const data = await bridgeRequest('/api/dividers');
    return data.dividers || [];
  },
  async createDivider(input) {
    return bridgeRequest('/api/dividers', 'POST', input);
  },
  async updateDivider(id, patch) {
    return bridgeRequest(`/api/dividers/${encodeURIComponent(id)}`, 'PATCH', patch);
  },
  async deleteDivider(id) {
    return bridgeRequest(`/api/dividers/${encodeURIComponent(id)}`, 'DELETE');
  },
  async createMilestone(input) {
    const data = await bridgeRequest('/api/milestones', 'POST', input);
    return data.milestone;
  },
  async simulateShift(milestoneId, deltaDays, mode) {
    return bridgeRequest('/api/simulate', 'POST', { milestoneId, deltaDays, mode });
  },
  async updateMilestone(milestoneId, patch) {
    return bridgeRequest(`/api/milestones/${encodeURIComponent(milestoneId)}`, 'PATCH', patch);
  },
  async renameMilestone(milestoneId, newId) {
    return bridgeRequest(`/api/milestones/${encodeURIComponent(milestoneId)}/rename`, 'POST', { newId });
  },
  async deleteMilestone(milestoneId) {
    return bridgeRequest(`/api/milestones/${encodeURIComponent(milestoneId)}`, 'DELETE');
  },
  async reorderMilestones(args) {
    return bridgeRequest('/api/milestones/reorder', 'POST', args);
  },
  async notifyDiscord(args) {
    return bridgeRequest('/api/discord/notify', 'POST', { ...args, source: 'mcp' });
  },
  async setTaskNotification(args) {
    const data = await bridgeRequest('/api/discord/task-setting', 'POST', args);
    return data.milestone;
  },
  async setPlanDocSnapshot(milestoneId, path, snapshot) {
    return bridgeRequest('/api/plan-doc-snapshot', 'POST', { milestoneId, path, snapshot });
  },
  async manageSubtask(args) {
    const data = await bridgeRequest('/api/subtasks', 'POST', args);
    return data.milestone;
  },
  async manageBlocker(args) {
    const data = await bridgeRequest('/api/blockers', 'POST', args);
    return data.milestone;
  },
  async manageGitHubIssueLinks(args) {
    const data = await bridgeRequest('/api/github-issue-links', 'POST', args);
    return data.milestone;
  },
  async syncGitHub(opts) {
    return bridgeRequest('/api/sync/github', 'POST', opts);
  },
  async syncNotion({ mode, selectedIds, policy }) {
    if (mode === 'preview_pull') return bridgeRequest('/api/sync/notion/preview', 'POST', { policy });
    if (mode === 'apply_pull') return bridgeRequest('/api/sync/notion/apply', 'POST', { selectedIds, policy });
    if (mode === 'push_app') return bridgeRequest('/api/sync/notion/push', 'POST', {});
    throw new Error(`Unsupported Notion sync mode: ${mode}`);
  }
};

const server = new McpServer({
  name: 'hotaru-mcp',
  version: '1.0.0'
});

registerHotaruMcpTools(server, remoteBackend);

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((err) => {
  console.error('[hotaru-mcp] Fatal error:', err);
  process.exit(1);
});
