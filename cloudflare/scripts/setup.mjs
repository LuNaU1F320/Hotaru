#!/usr/bin/env node
/**
 * One-command setup wizard for the Hotaru Cloudflare Workers sync server.
 * Run from either the repository root (`npm run cloudflare:setup`) or `cloudflare/` (`npm run setup`).
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline/promises';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const cfDir = path.resolve(__dirname, '..');
const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const npxCmd = process.platform === 'win32' ? 'npx.cmd' : 'npx';

function runInherit(cmd, args, opts = {}) {
  const res = spawnSync(cmd, args, { cwd: cfDir, stdio: 'inherit', shell: process.platform === 'win32', ...opts });
  return res.status ?? 1;
}

function runCapture(cmd, args, { input } = {}) {
  return new Promise(resolve => {
    const child = spawn(cmd, args, {
      cwd: cfDir,
      shell: process.platform === 'win32',
      stdio: [input !== undefined ? 'pipe' : 'inherit', 'pipe', 'pipe']
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', d => {
      const s = d.toString();
      stdout += s;
      process.stdout.write(s);
    });
    child.stderr.on('data', d => {
      const s = d.toString();
      stderr += s;
      process.stderr.write(s);
    });
    if (input !== undefined) {
      child.stdin.write(input);
      child.stdin.end();
    }
    child.on('close', code => resolve({ code: code ?? 1, stdout, stderr }));
  });
}

async function waitForHealth(baseUrl, maxAttempts = 12) {
  for (let i = 1; i <= maxAttempts; i++) {
    try {
      const res = await fetch(`${baseUrl}/api/health`);
      if (res.ok) {
        const body = await res.json();
        if (body?.ok && body?.authEnabled) return body;
      }
    } catch {}
    await new Promise(r => setTimeout(r, 2500));
  }
  return null;
}

async function main() {
  console.log('\n=== Hotaru Cloudflare 서버 원클릭 설치 마법사 ===');
  console.log(`작업 폴더: ${cfDir}\n`);

  if (!fs.existsSync(path.join(cfDir, 'wrangler.toml'))) {
    console.error('오류: cloudflare/wrangler.toml을 찾을 수 없습니다. Hotaru 저장소 폴더에서 실행하세요.');
    process.exit(1);
  }

  // 1. Install dependencies if missing
  if (!fs.existsSync(path.join(cfDir, 'node_modules', 'wrangler'))) {
    console.log('[1/5] 패키지 설치 중 (npm install)...');
    if (runInherit(npmCmd, ['install']) !== 0) {
      console.error('npm install에 실패했습니다.');
      process.exit(1);
    }
  } else {
    console.log('[1/5] 패키지 설치 확인됨.');
  }

  // 2. Check Cloudflare login
  console.log('\n[2/5] Cloudflare 로그인 상태 확인 중...');
  const whoami = spawnSync(npxCmd, ['wrangler', 'whoami'], {
    cwd: cfDir,
    shell: process.platform === 'win32',
    encoding: 'utf8'
  });
  if (whoami.status !== 0 || /not authenticated|login/i.test(`${whoami.stdout}${whoami.stderr}`)) {
    console.log('로그인이 필요합니다. 브라우저 창에서 Cloudflare 계정으로 로그인하고 허용(Allow)을 눌러 주세요.');
    if (runInherit(npxCmd, ['wrangler', 'login']) !== 0) {
      console.error('wrangler login에 실패했습니다.');
      process.exit(1);
    }
  } else {
    console.log('Cloudflare 로그인 확인됨.');
  }

  // 3. Prepare API_TOKEN
  console.log('\n[3/5] 접속 토큰(API_TOKEN) 준비');
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  let apiToken = '';
  try {
    const custom = (await rl.question('직접 입력할 토큰이 있으면 입력하고, 자동 생성하려면 그냥 Enter를 누르세요: ')).trim();
    apiToken = custom || crypto.randomBytes(24).toString('hex');
  } finally {
    rl.close();
  }
  console.log(`\n생성된 API Token (안전한 곳에 바로 저장하세요):\n  ${apiToken}\n`);

  // 4. Deploy Worker first so Worker exists, then upload secret (or secret then deploy)
  console.log('[4/5] Worker 배포 중 (npx wrangler deploy)...');
  const deployRes = await runCapture(npxCmd, ['wrangler', 'deploy']);
  const deployLog = `${deployRes.stdout}\n${deployRes.stderr}`;
  if (deployRes.code !== 0) {
    if (/workers\.dev subdomain/i.test(deployLog)) {
      console.error('\n[안내] Cloudflare 계정에 workers.dev 서브도메인이 아직 등록되지 않았습니다.');
      console.error('1. https://dash.cloudflare.com 로그인 -> 왼쪽 메뉴 Workers & Pages 클릭');
      console.error('2. 원하는 서브도메인 이름을 등록한 뒤, 이 명령(npm run cloudflare:setup)을 다시 실행하세요.');
    }
    process.exit(1);
  }

  console.log('\nAPI_TOKEN 시크릿 등록 중...');
  const secretRes = await runCapture(npxCmd, ['wrangler', 'secret', 'put', 'API_TOKEN'], {
    input: `${apiToken}\n`
  });
  if (secretRes.code !== 0) {
    console.error('API_TOKEN 시크릿 등록에 실패했습니다.');
    process.exit(1);
  }

  // 5. Verify /api/health
  const urlMatch = deployLog.match(/https:\/\/[a-z0-9-]+\.[a-z0-9-]+\.workers\.dev/i);
  const serverUrl = urlMatch ? urlMatch[0] : '';
  console.log('\n[5/5] 서버 상태 확인 중...');
  if (serverUrl) {
    const health = await waitForHealth(serverUrl);
    if (health) {
      console.log('서버 정상 동작 확인됨 (/api/health ok, authEnabled: true).');
    } else {
      console.log('안내: 새 서브도메인은 활성화까지 최대 5분 걸릴 수 있습니다. 잠시 후 아래 주소로 확인하세요.');
    }
  }

  console.log('\n================ 설치 완료 ================');
  if (serverUrl) {
    console.log(`서버 주소 : ${serverUrl}`);
    console.log(`관리 화면 : ${serverUrl}/admin`);
    console.log(`MCP 주소  : ${serverUrl}/mcp`);
  }
  console.log(`API Token : ${apiToken}`);
  console.log('===========================================\n');
  console.log('Hotaru 앱 > 허브 > 서버 접속에서 위 서버 주소와 API Token을 입력해 연결하세요.');
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
