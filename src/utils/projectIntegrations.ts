import type { IntegrationSettings, ProjectData, ProjectIntegrationSettings } from '../types/milestone';

export function emptyProjectIntegrations(): ProjectIntegrationSettings {
  return {
    github: { enabled: false, repo: '', syncMode: 'issues', conflictPolicy: 'latest' },
    notion: { enabled: false, databaseId: '' }
  };
}

/** The part of the integration settings that belongs to a project. Tokens never leave this PC's global settings. */
export function extractProjectIntegrations(settings: ProjectIntegrationSettings): ProjectIntegrationSettings {
  const { github, notion } = settings;
  return {
    github: {
      enabled: github.enabled,
      repo: github.repo,
      syncMode: github.syncMode,
      conflictPolicy: github.conflictPolicy,
      authenticatedUser: github.authenticatedUser,
      lastSyncedAt: github.lastSyncedAt
    },
    notion: { enabled: notion.enabled, databaseId: notion.databaseId, lastSyncedAt: notion.lastSyncedAt }
  };
}

/** Global settings (tokens, server) with the project's own repository and Notion database laid over them. */
export function mergeProjectIntegrations(
  global: IntegrationSettings,
  project: ProjectData | null
): IntegrationSettings {
  const own = project?.settings.integrations;
  if (!own) return global;
  return {
    ...global,
    github: { ...global.github, ...own.github },
    notion: { ...global.notion, ...own.notion }
  };
}

export function withProjectIntegrations(project: ProjectData, settings: IntegrationSettings): ProjectData {
  return {
    ...project,
    settings: { ...project.settings, integrations: extractProjectIntegrations(settings) }
  };
}
