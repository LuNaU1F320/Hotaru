import { RoomDO } from './room.js';
import { RegistryDO } from './registry.js';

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
    'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Hotaru-Room',
    Vary: 'Origin'
  };
}

function json(request, env, status, body) {
  return Response.json(body, { status, headers: corsHeaders(request, env) });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const origin = request.headers.get('Origin');
    if (origin && !allowedOrigins(env).has(origin)) return new Response('Forbidden origin', { status: 403 });
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders(request, env) });

    if (url.pathname === '/api/health') {
      return json(request, env, 200, { ok: true, service: 'Hotaru Sync (Cloudflare)', authEnabled: Boolean(env.API_TOKEN) });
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

    if (url.pathname === '/api/integrations/status') {
      // The app uses this call to check the token; GitHub/Notion are not handled on this server.
      return json(request, env, 200, { ok: true, githubConfigured: false, notionConfigured: false, cloudflare: true });
    }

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

    return json(request, env, 404, { error: 'Not found' });
  }
};
