import { RoomDO } from './room.js';
import { RegistryDO } from './registry.js';
import { renderAdminResponse } from './admin.js';
import { renderIconResponse, renderManifestResponse, renderMobileAppResponse } from './mobile.js';

export { RoomDO, RegistryDO };

const ROOM_PATTERN = /^[a-zA-Z0-9_-]{1,80}$/;
const DEFAULT_ORIGINS = [
  'tauri://localhost',
  'http://tauri.localhost',
  'https://tauri.localhost',
  'http://localhost:5173',
  'http://127.0.0.1:5173'
];

function allowedOrigins(env) {
  const extra = String(env.ALLOWED_ORIGINS || '')
    .split(',')
    .map(o => o.trim())
    .filter(Boolean);
  return new Set([...DEFAULT_ORIGINS, ...extra]);
}

async function digest(text) {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
}

async function tokenMatches(env, candidate) {
  if (!env.API_TOKEN || !candidate) return false;
  const [a, b] = await Promise.all([digest(env.API_TOKEN), digest(candidate)]);
  return crypto.subtle.timingSafeEqual(a, b);
}

function corsHeaders(request, env) {
  const origin = request.headers.get('Origin');
  if (!origin || !allowedOrigins(env).has(origin)) return {};
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Hotaru-Room, Mcp-Session-Id, Accept',
    Vary: 'Origin'
  };
}

function json(request, env, status, body) {
  return Response.json(body, { status, headers: corsHeaders(request, env) });
}

function withCors(request, env, response) {
  const headers = new Headers(response.headers);
  for (const [k, v] of Object.entries(corsHeaders(request, env))) headers.set(k, v);
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

function resolveRoomParam(request, url) {
  const fromHeader = (request.headers.get('X-Hotaru-Room') || '').trim();
  const fromQuery = (url.searchParams.get('room') || '').trim();
  return fromHeader || fromQuery;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const origin = request.headers.get('Origin');
    // Allow same-origin requests from /admin page as well as configured app origins.
    if (origin && origin !== url.origin && !allowedOrigins(env).has(origin)) {
      return new Response('Forbidden origin', { status: 403 });
    }
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders(request, env) });

    if (request.method === 'GET' && request.headers.get('Upgrade') !== 'websocket') {
      if (url.pathname === '/' || url.pathname === '/app' || url.pathname === '/app/') {
        return renderMobileAppResponse();
      }
      if (url.pathname === '/manifest.webmanifest') {
        return renderManifestResponse();
      }
      if (url.pathname === '/icon.svg') {
        return renderIconResponse();
      }
      if (url.pathname === '/admin' || url.pathname === '/admin/') {
        return renderAdminResponse();
      }
    }

    if (url.pathname === '/api/health') {
      return json(request, env, 200, {
        ok: true,
        service: 'Hotaru Sync (Cloudflare)',
        authEnabled: Boolean(env.API_TOKEN),
        mcpEndpoint: '/mcp'
      });
    }

    // Everything below needs the token. A server without a configured token refuses all requests.
    const bearer = (request.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '').trim();
    const isSocket = request.headers.get('Upgrade') === 'websocket';
    const candidate = bearer || (isSocket ? url.searchParams.get('token') || '' : '');
    if (!(await tokenMatches(env, candidate))) {
      return json(request, env, 401, { error: 'Unauthorized' });
    }

    if (isSocket) {
      const room = url.pathname.slice(1);
      if (!ROOM_PATTERN.test(room)) return new Response('Invalid room', { status: 400 });
      const stub = env.ROOMS.get(env.ROOMS.idFromName(room));
      const forwarded = new Request(request);
      forwarded.headers.set('x-hotaru-room', room);
      return stub.fetch(forwarded);
    }

    const registry = env.REGISTRY.get(env.REGISTRY.idFromName('registry'));

    if (url.pathname === '/api/projects' && request.method === 'GET') {
      const projects = await (await registry.fetch('https://registry/list')).json();
      return json(request, env, 200, { defaultRoom: '', projects });
    }

    const deleteMatch = url.pathname.match(/^\/api\/projects\/([^/]+)$/);
    if (deleteMatch && request.method === 'DELETE') {
      const room = decodeURIComponent(deleteMatch[1]);
      if (!ROOM_PATTERN.test(room)) return json(request, env, 400, { error: 'Invalid room' });
      if (url.searchParams.get('confirm') !== room) {
        return json(request, env, 400, { error: 'confirm 값에 방 이름을 그대로 넣어야 삭제됩니다.' });
      }
      await env.ROOMS.get(env.ROOMS.idFromName(room)).fetch('https://room/__delete');
      await registry.fetch('https://registry/delete', { method: 'POST', body: JSON.stringify({ room }) });
      return json(request, env, 200, { ok: true, deleted: room });
    }

    // Room-scoped endpoints (Discord, MCP, Milestones REST API, GitHub/Notion integrations)
    const room = resolveRoomParam(request, url);
    if (url.pathname === '/api/integrations/status' && request.method === 'GET' && !room) {
      // Server probe without a room header: return basic status.
      return json(request, env, 200, { ok: true, githubConfigured: false, notionConfigured: false, cloudflare: true });
    }

    const isRoomApi =
      url.pathname === '/mcp' ||
      url.pathname.startsWith('/api/discord/') ||
      url.pathname.startsWith('/api/integrations/') ||
      url.pathname.startsWith('/api/sync/') ||
      url.pathname === '/api/briefing' ||
      url.pathname === '/api/dividers' ||
      url.pathname.startsWith('/api/dividers/') ||
      url.pathname === '/api/plan-doc-snapshot' ||
      url.pathname === '/api/milestones' ||
      url.pathname.startsWith('/api/milestones/') ||
      url.pathname === '/api/simulate' ||
      url.pathname === '/api/subtasks' ||
      url.pathname === '/api/blockers' ||
      url.pathname === '/api/github-issue-links';

    if (isRoomApi) {
      let targetRoom = room;
      if (!targetRoom && url.pathname === '/mcp') {
        const projects = await (await registry.fetch('https://registry/list')).json();
        if (Array.isArray(projects) && projects.length === 1 && ROOM_PATTERN.test(projects[0].room)) {
          targetRoom = projects[0].room;
        } else if (Array.isArray(projects) && projects.length > 1) {
          const names = projects.map(p => `${p.name || p.room} (${p.room})`).join(', ');
          return json(request, env, 400, {
            error: `방 이름(X-Hotaru-Room 헤더 또는 ?room= 쿼리)이 필요합니다. 사용 가능한 방: ${names}`
          });
        }
      }
      if (!ROOM_PATTERN.test(targetRoom)) {
        return json(request, env, 400, { error: '유효한 방 이름(X-Hotaru-Room 헤더 또는 ?room= 쿼리)이 필요합니다.' });
      }
      const stub = env.ROOMS.get(env.ROOMS.idFromName(targetRoom));
      const forwarded = new Request(request);
      forwarded.headers.set('x-hotaru-room', targetRoom);
      const res = await stub.fetch(forwarded);
      return withCors(request, env, res);
    }

    return json(request, env, 404, { error: 'Not found' });
  }
};
