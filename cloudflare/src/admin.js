/**
 * Self-contained web admin UI served at GET /admin.
 * The page itself is static HTML/JS; every data read/delete calls the Worker API with the user's API_TOKEN.
 */
const ADMIN_HTML = `<!doctype html>
<html lang="ko">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>Hotaru Cloudflare 서버 관리</title>
  <style>
    :root { --bg:#f8fafc; --card:#ffffff; --border:#e2e8f0; --text:#0f172a; --muted:#64748b; --primary:#4f46e5; --danger:#e11d48; --ok:#059669; }
    * { box-sizing:border-box; }
    body { margin:0; font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif; background:var(--bg); color:var(--text); }
    .wrap { max-width:920px; margin:32px auto; padding:0 20px; }
    .header { display:flex; align-items:center; justify-content:space-between; gap:12px; margin-bottom:20px; }
    h1 { margin:0; font-size:20px; }
    .sub { color:var(--muted); font-size:13px; margin-top:4px; }
    .card { background:var(--card); border:1px solid var(--border); border-radius:16px; padding:20px; margin-bottom:16px; box-shadow:0 1px 2px rgba(15,23,42,.04); }
    .row { display:flex; gap:8px; align-items:center; flex-wrap:wrap; }
    input { flex:1; min-width:220px; padding:10px 12px; border:1px solid #cbd5e1; border-radius:10px; font-size:13px; font-family:ui-monospace,monospace; }
    button { padding:9px 14px; border-radius:10px; border:1px solid transparent; font-size:13px; font-weight:600; cursor:pointer; }
    .btn-primary { background:var(--primary); color:#fff; }
    .btn-ghost { background:#fff; border-color:#cbd5e1; color:var(--text); }
    .btn-danger { background:var(--danger); color:#fff; }
    button:disabled { opacity:.45; cursor:not-allowed; }
    .msg { font-size:13px; margin-top:10px; }
    .msg.err { color:var(--danger); }
    .msg.ok { color:var(--ok); }
    table { width:100%; border-collapse:collapse; font-size:13px; }
    th, td { text-align:left; padding:10px 8px; border-bottom:1px solid var(--border); vertical-align:middle; }
    th { color:var(--muted); font-size:12px; font-weight:600; }
    .mono { font-family:ui-monospace,monospace; font-size:12px; color:#334155; }
    .badge { display:inline-block; padding:2px 8px; border-radius:999px; font-size:11px; font-weight:600; background:#f1f5f9; color:#475569; }
    .badge.on { background:#ecfdf5; color:#047857; }
    .del-box { display:flex; gap:6px; align-items:center; margin-top:6px; }
    .del-box input { min-width:140px; padding:6px 8px; font-size:12px; }
    .empty { text-align:center; padding:32px 12px; color:var(--muted); font-size:13px; }
    .hidden { display:none; }
  </style>
</head>
<body>
  <div class="wrap">
    <div class="header">
      <div>
        <h1>Hotaru Cloudflare 서버 관리</h1>
        <div class="sub">프로젝트 목록 조회, 디스코드 알림 상태 확인, 서버 프로젝트 삭제</div>
      </div>
      <div id="sessionActions" class="row hidden">
        <button id="refreshBtn" class="btn-ghost" type="button">새로고침</button>
        <button id="logoutBtn" class="btn-ghost" type="button">로그아웃</button>
      </div>
    </div>

    <div id="loginCard" class="card">
      <div style="font-weight:700;font-size:14px;margin-bottom:8px;">API Token 입력</div>
      <div class="row">
        <input id="tokenInput" type="password" placeholder="wrangler secret put API_TOKEN으로 등록한 토큰" autocomplete="off" />
        <button id="loginBtn" class="btn-primary" type="button">접속</button>
      </div>
      <div class="sub" style="margin-top:8px;">토큰은 이 브라우저 탭(sessionStorage)에만 임시 보관되며 탭을 닫으면 사라집니다.</div>
      <div id="loginMsg" class="msg"></div>
    </div>

    <div id="mainCard" class="card hidden">
      <div class="row" style="justify-content:space-between;margin-bottom:12px;">
        <strong id="projectCount">프로젝트 목록</strong>
        <span class="mono" id="mcpHint"></span>
      </div>
      <div id="mainMsg" class="msg"></div>
      <div id="listContainer"></div>
    </div>
  </div>

  <script>
    const TOKEN_KEY = 'hotaru_cf_admin_token';
    const $ = id => document.getElementById(id);
    let token = sessionStorage.getItem(TOKEN_KEY) || '';

    function setMsg(el, text, cls) {
      el.textContent = text || '';
      el.className = 'msg' + (cls ? ' ' + cls : '');
    }

    async function api(path, opts = {}) {
      const headers = Object.assign({ Authorization: 'Bearer ' + token }, opts.headers || {});
      const res = await fetch(path, Object.assign({}, opts, { headers }));
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || ('HTTP ' + res.status));
      return data;
    }

    async function loadProjects() {
      setMsg($('mainMsg'), '불러오는 중...', '');
      try {
        const { projects } = await api('/api/projects');
        $('projectCount').textContent = '프로젝트 목록 (' + projects.length + '개)';
        $('mcpHint').textContent = 'MCP: ' + location.origin + '/mcp';
        const container = $('listContainer');
        container.textContent = '';

        if (!projects.length) {
          const empty = document.createElement('div');
          empty.className = 'empty';
          empty.textContent = '이 서버에 저장된 프로젝트가 없습니다.';
          container.appendChild(empty);
          setMsg($('mainMsg'), '', '');
          return;
        }

        const table = document.createElement('table');
        const thead = document.createElement('thead');
        const hr = document.createElement('tr');
        ['프로젝트', '방 ID', '규모', '디스코드', '최근 수정', '관리'].forEach(label => {
          const th = document.createElement('th');
          th.textContent = label;
          hr.appendChild(th);
        });
        thead.appendChild(hr);
        table.appendChild(thead);

        const tbody = document.createElement('tbody');
        for (const p of projects) {
          const tr = document.createElement('tr');

          const tdName = document.createElement('td');
          const strong = document.createElement('div');
          strong.style.fontWeight = '700';
          strong.textContent = p.name || p.room;
          tdName.appendChild(strong);
          if (p.description) {
            const desc = document.createElement('div');
            desc.className = 'sub';
            desc.textContent = p.description;
            tdName.appendChild(desc);
          }

          const tdRoom = document.createElement('td');
          tdRoom.className = 'mono';
          tdRoom.textContent = p.room;

          const tdStats = document.createElement('td');
          tdStats.textContent = '마일스톤 ' + (p.milestoneCount || 0) + ' · 멤버 ' + (p.memberCount || 0);

          const tdDiscord = document.createElement('td');
          const badge = document.createElement('span');
          badge.className = 'badge';
          badge.textContent = '확인 중';
          tdDiscord.appendChild(badge);
          api('/api/discord/config', { headers: { 'X-Hotaru-Room': p.room } })
            .then(cfg => {
              badge.textContent = cfg.enabled ? '켜짐' : (cfg.webhookConfigured ? '꺼짐(웹훅 있음)' : '미설정');
              if (cfg.enabled) badge.classList.add('on');
            })
            .catch(() => { badge.textContent = '-'; });

          const tdUpdated = document.createElement('td');
          tdUpdated.className = 'mono';
          tdUpdated.textContent = p.updatedAt ? new Date(p.updatedAt).toLocaleString() : '-';

          const tdAct = document.createElement('td');
          const delBtn = document.createElement('button');
          delBtn.type = 'button';
          delBtn.className = 'btn-ghost';
          delBtn.textContent = '삭제';
          const box = document.createElement('div');
          box.className = 'del-box hidden';
          const confirmInput = document.createElement('input');
          confirmInput.placeholder = p.room;
          const confirmBtn = document.createElement('button');
          confirmBtn.type = 'button';
          confirmBtn.className = 'btn-danger';
          confirmBtn.textContent = '영구 삭제';
          confirmBtn.disabled = true;
          confirmInput.addEventListener('input', () => { confirmBtn.disabled = confirmInput.value !== p.room; });
          delBtn.addEventListener('click', () => { box.classList.toggle('hidden'); confirmInput.focus(); });
          confirmBtn.addEventListener('click', async () => {
            confirmBtn.disabled = true;
            try {
              await api('/api/projects/' + encodeURIComponent(p.room) + '?confirm=' + encodeURIComponent(p.room), { method: 'DELETE' });
              setMsg($('mainMsg'), "'" + p.room + "' 프로젝트를 서버에서 삭제했습니다.", 'ok');
              await loadProjects();
            } catch (err) {
              setMsg($('mainMsg'), '삭제 실패: ' + err.message, 'err');
              confirmBtn.disabled = false;
            }
          });
          box.appendChild(confirmInput);
          box.appendChild(confirmBtn);
          tdAct.appendChild(delBtn);
          tdAct.appendChild(box);

          [tdName, tdRoom, tdStats, tdDiscord, tdUpdated, tdAct].forEach(td => tr.appendChild(td));
          tbody.appendChild(tr);
        }
        table.appendChild(tbody);
        container.appendChild(table);
        setMsg($('mainMsg'), '', '');
      } catch (err) {
        setMsg($('mainMsg'), err.message, 'err');
      }
    }

    async function signIn(candidate) {
      token = (candidate || '').trim();
      if (!token) return setMsg($('loginMsg'), '토큰을 입력하세요.', 'err');
      setMsg($('loginMsg'), '토큰 확인 중...', '');
      try {
        await api('/api/projects');
        sessionStorage.setItem(TOKEN_KEY, token);
        $('loginCard').classList.add('hidden');
        $('mainCard').classList.remove('hidden');
        $('sessionActions').classList.remove('hidden');
        setMsg($('loginMsg'), '', '');
        await loadProjects();
      } catch (err) {
        token = '';
        sessionStorage.removeItem(TOKEN_KEY);
        setMsg($('loginMsg'), '인증 실패: ' + err.message, 'err');
      }
    }

    $('loginBtn').addEventListener('click', () => signIn($('tokenInput').value));
    $('tokenInput').addEventListener('keydown', e => { if (e.key === 'Enter') signIn($('tokenInput').value); });
    $('refreshBtn').addEventListener('click', loadProjects);
    $('logoutBtn').addEventListener('click', () => {
      token = '';
      sessionStorage.removeItem(TOKEN_KEY);
      $('tokenInput').value = '';
      $('mainCard').classList.add('hidden');
      $('sessionActions').classList.add('hidden');
      $('loginCard').classList.remove('hidden');
    });

    if (token) signIn(token);
  </script>
</body>
</html>`;

export function renderAdminResponse() {
  return new Response(ADMIN_HTML, {
    status: 200,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
      'Content-Security-Policy': "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'"
    }
  });
}
