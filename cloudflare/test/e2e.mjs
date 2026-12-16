// Runs the Worker locally (wrangler dev) and checks sync, persistence, project list, delete,
// Discord notifications + coalescing, MCP Streamable HTTP, integrations status, and /admin.
import { spawn } from 'node:child_process';
import http from 'node:http';
import assert from 'node:assert/strict';
import WebSocket from 'ws';
import * as Y from 'yjs';
import { WebsocketProvider } from 'y-websocket';

const port = 18700 + Math.floor(Math.random() * 500);
const token = 'e2e-token-0123456789';
const base = `http://127.0.0.1:${port}`;
const room = 'hotaru-p-e2e';

// Local mock Discord webhook receiver
const receivedWebhooks = [];
const mockDiscord = http.createServer((req, res) => {
  let body = '';
  req.on('data', chunk => (body += chunk));
  req.on('end', () => {
    try {
      receivedWebhooks.push(JSON.parse(body));
    } catch {}
    res.writeHead(204);
    res.end();
  });
});
await new Promise(resolve => mockDiscord.listen(0, '127.0.0.1', resolve));
const mockPort = mockDiscord.address().port;
const mockWebhookUrl = `http://127.0.0.1:${mockPort}/webhook`;

const proc = spawn(
  process.execPath,
  [
    'node_modules/wrangler/bin/wrangler.js',
    'dev',
    '--local',
    '--port',
    String(port),
    '--var',
    `API_TOKEN:${token}`,
    '--var',
    `HOTARU_DISCORD_URL_PREFIX:http://127.0.0.1:${mockPort}/`,
    '--var',
    'HOTARU_DISCORD_COALESCE_MS:400',
    '--persist-to',
    '.wrangler/e2e-state'
  ],
  { stdio: ['ignore', 'pipe', 'pipe'] }
);
let log = '';
proc.stdout.on('data', d => (log += d));
proc.stderr.on('data', d => (log += d));

const sleep = ms => new Promise(r => setTimeout(r, ms));
async function until(fn, ms = 10000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const v = await fn();
    if (v) return v;
    await sleep(150);
  }
  throw new Error('timeout waiting for condition');
}
const auth = { Authorization: `Bearer ${token}` };
const roomHeaders = { ...auth, 'X-Hotaru-Room': room, 'Content-Type': 'application/json' };

function connect(tokenValue = token) {
  const doc = new Y.Doc();
  const provider = new WebsocketProvider(`ws://127.0.0.1:${port}`, room, doc, {
    WebSocketPolyfill: WebSocket,
    params: { token: tokenValue },
    disableBc: true
  });
  return { doc, provider };
}

try {
  await until(async () => {
    try {
      return (await fetch(`${base}/api/health`)).ok;
    } catch {
      return false;
    }
  }, 60000);

  // 0. Health & /admin page
  const health = await (await fetch(`${base}/api/health`)).json();
  assert.equal(health.ok, true);
  assert.equal(health.mcpEndpoint, '/mcp');
  const adminRes = await fetch(`${base}/admin`);
  assert.equal(adminRes.status, 200);
  assert.ok((adminRes.headers.get('content-security-policy') || '').includes("default-src 'none'"));
  const adminHtml = await adminRes.text();
  assert.ok(adminHtml.includes('Hotaru Cloudflare 서버 관리'));

  const mobileRes = await fetch(`${base}/`);
  assert.equal(mobileRes.status, 200);
  assert.ok((mobileRes.headers.get('content-security-policy') || '').includes("default-src 'none'"));
  const mobileHtml = await mobileRes.text();
  assert.ok(mobileHtml.includes('manifest.webmanifest'));
  const mobileScript = mobileHtml.match(/<script>([\s\S]*?)<\/script>/)?.[1] || '';
  assert.ok(mobileScript.length > 0, 'mobile inline script must exist');
  new Function(mobileScript);
  assert.equal((await fetch(`${base}/app`)).status, 200);
  const manifestRes = await fetch(`${base}/manifest.webmanifest`);
  assert.equal(manifestRes.status, 200);
  const manifestJson = await manifestRes.json();
  assert.equal(manifestJson.short_name, 'Hotaru');
  const iconRes = await fetch(`${base}/icon.svg`);
  assert.equal(iconRes.status, 200);
  assert.ok((iconRes.headers.get('content-type') || '').includes('image/svg+xml'));
  console.log('ok  /api/health, /admin, and mobile PWA (/, /app, manifest, icon) + CSP');

  // 1. Auth checks
  assert.equal((await fetch(`${base}/api/projects`)).status, 401, 'projects needs a token');
  assert.equal((await fetch(`${base}/api/projects`, { headers: { Authorization: 'Bearer wrong' } })).status, 401);

  const bad = connect('wrong');
  await sleep(1500);
  assert.equal(bad.provider.synced, false, 'wrong token must not sync');
  bad.provider.destroy();

  // 2. Live sync + project registry
  const a = connect();
  const b = connect();
  await until(() => a.provider.synced && b.provider.synced);
  a.doc.getMap('meta').set('name', 'E2E Project');
  a.doc.getMap('meta').set('members', JSON.stringify([{ name: 'a' }, { name: 'b' }]));

  // 3. MCP create_milestone -> synced to WebSocket clients
  const mcpCreate = await fetch(`${base}/mcp`, {
    method: 'POST',
    headers: { ...roomHeaders, Accept: 'application/json, text/event-stream' },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: {
        name: 'create_milestone',
        arguments: {
          title: 'MCP Created Task',
          startDate: '2026-05-01',
          endDate: '2026-05-05',
          owner: 'Alice'
        }
      }
    })
  });
  assert.equal(mcpCreate.status, 200, 'MCP tools/call should return 200');
  const mcpBody = await mcpCreate.json();
  assert.ok(!mcpBody.error && !mcpBody.result?.isError, 'MCP create_milestone succeeded');
  await until(() => b.doc.getMap('milestones').has('M1'));
  console.log('ok  MCP create_milestone syncs live to connected WebSocket clients');

  const listed = await until(async () => {
    const res = await (await fetch(`${base}/api/projects`, { headers: auth })).json();
    return res.projects.find(p => p.room === room);
  }, 15000);
  assert.equal(listed.name, 'E2E Project');
  assert.equal(listed.memberCount, 2);
  assert.equal(listed.milestoneCount, 1);
  console.log('ok  project list shows name, member count, and milestone count');

  // 3b. Dividers REST API (used by mobile Gantt view)
  const divCreate = await (
    await fetch(`${base}/api/dividers`, {
      method: 'POST',
      headers: roomHeaders,
      body: JSON.stringify({ label: '알파', date: '2026-05-03', preset: 'alpha' })
    })
  ).json();
  assert.equal(divCreate.divider.label, '알파');
  assert.equal(divCreate.dividers.length, 1);
  const divList = await (await fetch(`${base}/api/dividers`, { headers: roomHeaders })).json();
  assert.equal(divList.dividers.length, 1);
  assert.equal(divList.dividers[0].date, '2026-05-03');
  const divDel = await (
    await fetch(`${base}/api/dividers/${encodeURIComponent(divCreate.divider.id)}`, {
      method: 'DELETE',
      headers: roomHeaders
    })
  ).json();
  assert.equal(divDel.dividers.length, 0);
  console.log('ok  /api/dividers GET/POST/DELETE');

  // 4. Discord config, test, and update coalescing
  const savedDiscord = await (
    await fetch(`${base}/api/discord/config`, {
      method: 'POST',
      headers: roomHeaders,
      body: JSON.stringify({ enabled: true, webhookUrl: mockWebhookUrl, notifyCreate: true, notifyUpdate: true, notifyBlocker: true })
    })
  ).json();
  assert.equal(savedDiscord.enabled, true);
  assert.equal(savedDiscord.webhookConfigured, true);
  assert.equal(savedDiscord.webhookUrl, undefined, 'webhookUrl must never leak back');

  await fetch(`${base}/api/discord/test`, { method: 'POST', headers: roomHeaders, body: '{}' });
  await until(() => receivedWebhooks.some(p => p.embeds?.[0]?.title === '연결 테스트'), 5000);

  const beforeCount = receivedWebhooks.length;
  await fetch(`${base}/api/discord/notify`, {
    method: 'POST',
    headers: roomHeaders,
    body: JSON.stringify({ event: 'update', milestoneId: 'M1', actor: 'Alice', changes: ['제목 변경'] })
  });
  await fetch(`${base}/api/discord/notify`, {
    method: 'POST',
    headers: roomHeaders,
    body: JSON.stringify({ event: 'update', milestoneId: 'M1', actor: 'Alice', changes: ['기간 변경'] })
  });
  await until(() => receivedWebhooks.length > beforeCount, 5000);
  const coalesced = receivedWebhooks[receivedWebhooks.length - 1];
  assert.ok(coalesced.embeds[0].description.includes('제목 변경'));
  assert.ok(coalesced.embeds[0].description.includes('기간 변경'));
  console.log('ok  Discord config, test webhook, and coalesced update delivery');

  // 5. Integrations config storage & secret masking
  const intSave = await fetch(`${base}/api/integrations/config`, {
    method: 'POST',
    headers: roomHeaders,
    body: JSON.stringify({ github: { token: 'ghp_secret_test', repo: 'org/repo' } })
  });
  assert.equal(intSave.status, 200);
  const intStatus = await (await fetch(`${base}/api/integrations/status`, { headers: roomHeaders })).json();
  assert.equal(intStatus.githubConfigured, true);
  assert.equal(intStatus.githubRepo, 'org/repo');
  assert.equal(intStatus.github, undefined, 'raw github token must not leak');
  console.log('ok  integrations config saved per-room without leaking secrets');

  // 6. Persistence across reconnect
  a.provider.destroy();
  b.provider.destroy();
  await sleep(500);
  const c = connect();
  await until(() => c.provider.synced);
  await until(() => c.doc.getMap('milestones').has('M1'));
  console.log('ok  a new client gets the stored state');

  // 7. Delete project wipes Y.Doc, Discord config, and registry entry
  const wrong = await fetch(`${base}/api/projects/${room}?confirm=nope`, { method: 'DELETE', headers: auth });
  assert.equal(wrong.status, 400);
  const del = await fetch(`${base}/api/projects/${room}?confirm=${room}`, { method: 'DELETE', headers: auth });
  assert.equal(del.status, 200);
  c.provider.destroy();
  const after = await (await fetch(`${base}/api/projects`, { headers: auth })).json();
  assert.equal(after.projects.length, 0);
  const discordAfterDelete = await (await fetch(`${base}/api/discord/config`, { headers: roomHeaders })).json();
  assert.equal(discordAfterDelete.webhookConfigured, false, 'deleting room wipes discord webhook');
  const d = connect();
  await until(() => d.provider.synced);
  assert.equal(d.doc.getMap('milestones').size, 0, 'deleted room is empty');
  d.provider.destroy();
  console.log('ok  delete needs the room name and empties the room + secrets');
  console.log('ALL PASSED');
} catch (err) {
  console.error('FAILED:', err.message);
  console.error(log.split('\n').slice(-25).join('\n'));
  process.exitCode = 1;
} finally {
  mockDiscord.close();
  proc.kill();
  await sleep(300);
  process.exit(process.exitCode || 0);
}
