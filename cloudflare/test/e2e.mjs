// Runs the Worker locally (wrangler dev) and checks sync, persistence, project list and delete.
import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';
import WebSocket from 'ws';
import * as Y from 'yjs';
import { WebsocketProvider } from 'y-websocket';

const port = 18700 + Math.floor(Math.random() * 500);
const token = 'e2e-token-0123456789';
const base = `http://127.0.0.1:${port}`;
const room = 'hotaru-p-e2e';
const proc = spawn(
  process.execPath,
  ['node_modules/wrangler/bin/wrangler.js', 'dev', '--local', '--port', String(port), '--var', `API_TOKEN:${token}`, '--persist-to', '.wrangler/e2e-state'],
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

  assert.equal((await fetch(`${base}/api/projects`)).status, 401, 'projects needs a token');
  assert.equal((await fetch(`${base}/api/projects`, { headers: { Authorization: 'Bearer wrong' } })).status, 401);

  const bad = connect('wrong');
  await sleep(1500);
  assert.equal(bad.provider.synced, false, 'wrong token must not sync');
  bad.provider.destroy();

  const a = connect();
  const b = connect();
  await until(() => a.provider.synced && b.provider.synced);
  a.doc.getMap('milestones').set('m1', 'hello');
  a.doc.getMap('meta').set('name', 'E2E Project');
  a.doc.getMap('meta').set('members', JSON.stringify([{ name: 'a' }, { name: 'b' }]));
  await until(() => b.doc.getMap('milestones').get('m1') === 'hello');
  console.log('ok  live sync between two clients');

  const listed = await until(async () => {
    const res = await (await fetch(`${base}/api/projects`, { headers: auth })).json();
    return res.projects.find(p => p.room === room);
  }, 15000);
  assert.equal(listed.name, 'E2E Project');
  assert.equal(listed.memberCount, 2);
  console.log('ok  project list shows name and member count');

  a.provider.destroy();
  b.provider.destroy();
  await sleep(500);
  const c = connect();
  await until(() => c.provider.synced);
  await until(() => c.doc.getMap('milestones').get('m1') === 'hello');
  console.log('ok  a new client gets the stored state');

  const wrong = await fetch(`${base}/api/projects/${room}?confirm=nope`, { method: 'DELETE', headers: auth });
  assert.equal(wrong.status, 400);
  const del = await fetch(`${base}/api/projects/${room}?confirm=${room}`, { method: 'DELETE', headers: auth });
  assert.equal(del.status, 200);
  c.provider.destroy();
  const after = await (await fetch(`${base}/api/projects`, { headers: auth })).json();
  assert.equal(after.projects.length, 0);
  const d = connect();
  await until(() => d.provider.synced);
  assert.equal(d.doc.getMap('milestones').size, 0, 'deleted room is empty');
  d.provider.destroy();
  console.log('ok  delete needs the room name and empties the room');
  console.log('ALL PASSED');
} catch (err) {
  console.error('FAILED:', err.message);
  console.error(log.split('\n').slice(-25).join('\n'));
  process.exitCode = 1;
} finally {
  proc.kill();
  await sleep(300);
  process.exit(process.exitCode || 0);
}
