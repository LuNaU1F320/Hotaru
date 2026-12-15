import { invoke } from '@tauri-apps/api/core';

const CF_DEPLOY_TOKEN_PERMISSIONS = [
  { key: 'workers_scripts', type: 'edit' },
  { key: 'account_settings', type: 'read' }
];

/**
 * Official Cloudflare API Token Template URL with Workers Scripts (Edit) and Account Settings (Read)
 * pre-selected so the user only needs to review and click "Create Token".
 */
export const CLOUDFLARE_CREATE_TOKEN_URL =
  `https://dash.cloudflare.com/profile/api-tokens?permissionGroupKeys=${encodeURIComponent(JSON.stringify(CF_DEPLOY_TOKEN_PERMISSIONS))}&accountId=*&name=${encodeURIComponent('Hotaru Sync Deploy')}`;

export interface CloudflareAccountInfo {
  id: string;
  name: string;
  subdomain: string | null;
}

export interface CloudflareDeployResult {
  url: string;
  adminUrl: string;
  mcpUrl: string;
  apiToken: string;
  subdomain: string;
  healthOk: boolean;
}

export function isTauriDesktop(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

/** Generates a 48-character hex token using WebCrypto CSPRNG. */
export function generateRandomApiToken(): string {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
}

export async function listCloudflareAccounts(cfApiToken: string): Promise<CloudflareAccountInfo[]> {
  return invoke<CloudflareAccountInfo[]>('cf_list_accounts', { cfApiToken });
}

export async function deployCloudflareWorker(params: {
  cfApiToken: string;
  accountId: string;
  workerName: string;
  apiToken: string;
  registerSubdomain?: string;
}): Promise<CloudflareDeployResult> {
  return invoke<CloudflareDeployResult>('cf_deploy_worker', {
    request: {
      cfApiToken: params.cfApiToken,
      accountId: params.accountId,
      workerName: params.workerName,
      apiToken: params.apiToken,
      registerSubdomain: params.registerSubdomain || null
    }
  });
}
