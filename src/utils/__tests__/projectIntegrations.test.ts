import { describe, it, expect } from 'vitest';
import type { IntegrationSettings, ProjectData } from '../../types/milestone';
import {
  emptyProjectIntegrations,
  extractProjectIntegrations,
  mergeProjectIntegrations,
  withProjectIntegrations
} from '../projectIntegrations';

const global: IntegrationSettings = {
  github: { enabled: true, token: 'ghp_x', repo: 'old/repo', syncMode: 'issues', conflictPolicy: 'latest' },
  notion: { enabled: true, token: 'secret_x', databaseId: 'old-db' },
  syncNetwork: { serverUrl: 'ws://localhost:38124', autoSyncGitHub: false }
};

const project = (integrations?: ProjectData['settings']['integrations']): ProjectData => ({
  id: 'p',
  name: 'P',
  description: '',
  targetLaunchDate: '2026-01-01',
  members: [],
  milestones: [],
  settings: { calendarMode: 'calendar', autoCascade: true, integrations },
  createdAt: '2026-01-01',
  updatedAt: '2026-01-01'
});

describe('projectIntegrations', () => {
  it('never copies tokens into the project', () => {
    const own = extractProjectIntegrations(global);
    expect(JSON.stringify(own)).not.toContain('ghp_x');
    expect(JSON.stringify(own)).not.toContain('secret_x');
    expect(own.github.repo).toBe('old/repo');
  });

  it('lays the project repository over the global tokens', () => {
    const merged = mergeProjectIntegrations(
      global,
      project({ ...emptyProjectIntegrations(), github: { enabled: true, repo: 'me/new', syncMode: 'issues' } })
    );
    expect(merged.github.repo).toBe('me/new');
    expect(merged.github.token).toBe('ghp_x');
    expect(merged.notion.databaseId).toBe('');
    expect(merged.syncNetwork?.serverUrl).toBe('ws://localhost:38124');
  });

  it('keeps the global settings for a project without its own', () => {
    expect(mergeProjectIntegrations(global, project())).toBe(global);
  });

  it('stores the current settings on the project', () => {
    const updated = withProjectIntegrations(project(), global);
    expect(updated.settings.integrations?.notion.databaseId).toBe('old-db');
  });
});
