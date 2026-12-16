/**
 * Self-contained mobile-first web app (PWA) served at GET / and GET /app.
 * Uses only the existing Worker REST API with the user's API_TOKEN.
 */

const ICON_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 192 192">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#4f46e5"/>
      <stop offset="100%" stop-color="#7c3aed"/>
    </linearGradient>
    <linearGradient id="glow" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#fde68a"/>
      <stop offset="100%" stop-color="#f59e0b"/>
    </linearGradient>
  </defs>
  <rect width="192" height="192" rx="44" fill="url(#bg)"/>
  <rect x="34" y="54" width="76" height="18" rx="9" fill="#ffffff" opacity="0.92"/>
  <rect x="64" y="88" width="94" height="18" rx="9" fill="url(#glow)"/>
  <rect x="46" y="122" width="66" height="18" rx="9" fill="#c7d2fe" opacity="0.9"/>
  <circle cx="144" cy="63" r="10" fill="#fde68a"/>
</svg>`;

const MANIFEST_JSON = JSON.stringify(
  {
    name: 'Hotaru',
    short_name: 'Hotaru',
    description: 'Hotaru 프로젝트 일정 · 칸반 · 마일스톤 모바일 웹앱',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    orientation: 'portrait-primary',
    background_color: '#f8fafc',
    theme_color: '#4f46e5',
    icons: [
      {
        src: '/icon.svg',
        sizes: 'any',
        type: 'image/svg+xml',
        purpose: 'any maskable'
      }
    ]
  },
  null,
  2
);

const MOBILE_HTML = `<!doctype html>
<html lang="ko">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover" />
  <meta name="theme-color" content="#4f46e5" />
  <meta name="apple-mobile-web-app-capable" content="yes" />
  <meta name="apple-mobile-web-app-status-bar-style" content="default" />
  <meta name="apple-mobile-web-app-title" content="Hotaru" />
  <link rel="manifest" href="/manifest.webmanifest" />
  <link rel="icon" type="image/svg+xml" href="/icon.svg" />
  <link rel="apple-touch-icon" href="/icon.svg" />
  <title>Hotaru</title>
  <style>
    :root {
      --bg: #f8fafc;
      --surface: #ffffff;
      --surface-2: #f1f5f9;
      --border: #e2e8f0;
      --text: #0f172a;
      --muted: #64748b;
      --primary: #4f46e5;
      --primary-soft: #eef2ff;
      --ok: #059669;
      --ok-soft: #ecfdf5;
      --warn: #d97706;
      --warn-soft: #fffbeb;
      --danger: #e11d48;
      --danger-soft: #fff1f2;
      --radius: 14px;
      --safe-top: env(safe-area-inset-top, 0px);
      --safe-bottom: env(safe-area-inset-bottom, 0px);
    }
    * { box-sizing: border-box; -webkit-tap-highlight-color: transparent; }
    html, body { margin: 0; padding: 0; background: var(--bg); color: var(--text); font-family: -apple-system, BlinkMacSystemFont, "Pretendard", "Apple SD Gothic Neo", "Segoe UI", Roboto, sans-serif; font-size: 14px; line-height: 1.45; }
    button, input, select, textarea { font: inherit; color: inherit; }
    button { cursor: pointer; border: 1px solid transparent; background: transparent; padding: 0; }
    button:disabled { opacity: 0.45; cursor: not-allowed; }
    .hidden { display: none !important; }

    /* App Shell */
    .topbar {
      position: sticky; top: 0; z-index: 20;
      background: rgba(255,255,255,0.92); backdrop-filter: blur(10px);
      border-bottom: 1px solid var(--border);
      padding: calc(10px + var(--safe-top)) 14px 10px;
      display: flex; align-items: center; justify-content: space-between; gap: 10px;
    }
    .topbar-left { display: flex; align-items: center; gap: 8px; min-width: 0; }
    .brand-icon { width: 28px; height: 28px; border-radius: 8px; flex-shrink: 0; }
    .topbar-title { font-size: 16px; font-weight: 700; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .topbar-sub { font-size: 11px; color: var(--muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .topbar-actions { display: flex; align-items: center; gap: 6px; flex-shrink: 0; }

    .icon-btn {
      min-width: 36px; height: 36px; padding: 0 10px; border-radius: 10px;
      border: 1px solid var(--border); background: var(--surface);
      font-size: 13px; font-weight: 600; color: var(--text);
      display: inline-flex; align-items: center; justify-content: center; gap: 4px;
    }
    .icon-btn:active { background: var(--surface-2); }

    .container { max-width: 960px; margin: 0 auto; padding: 14px 14px calc(84px + var(--safe-bottom)); }
    .container-wide { max-width: 1520px; width: 100%; }

    /* Cards & Forms */
    .card {
      background: var(--surface); border: 1px solid var(--border);
      border-radius: var(--radius); padding: 16px;
      box-shadow: 0 1px 2px rgba(15,23,42,0.04);
    }
    .card + .card { margin-top: 12px; }

    .field { margin-bottom: 12px; }
    .field label { display: block; font-size: 12px; font-weight: 600; color: var(--muted); margin-bottom: 5px; }
    .input, .select, .textarea {
      width: 100%; padding: 10px 12px; border: 1px solid #cbd5e1; border-radius: 10px;
      background: var(--surface); font-size: 14px; outline: none;
    }
    .input:focus, .select:focus, .textarea:focus { border-color: var(--primary); box-shadow: 0 0 0 3px rgba(79,70,229,0.12); }
    .textarea { resize: vertical; min-height: 76px; }
    .mono { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }

    .btn {
      min-height: 42px; padding: 0 16px; border-radius: 11px;
      font-size: 14px; font-weight: 600;
      display: inline-flex; align-items: center; justify-content: center; gap: 6px;
    }
    .btn-sm { min-height: 34px; padding: 0 11px; font-size: 12px; border-radius: 9px; }
    .btn-primary { background: var(--primary); color: #fff; }
    .btn-primary:active { background: #4338ca; }
    .btn-ghost { background: var(--surface); border-color: #cbd5e1; color: var(--text); }
    .btn-ghost:active { background: var(--surface-2); }
    .btn-danger { background: var(--danger); color: #fff; }
    .btn-danger-soft { background: var(--danger-soft); color: var(--danger); border-color: #fecdd3; }
    .btn-block { width: 100%; }

    .row { display: flex; align-items: center; gap: 8px; }
    .row-wrap { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
    .row-between { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
    .grid-2 { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }

    /* Login */
    .login-wrap { max-width: 420px; margin: 28px auto; padding: 0 14px; }
    .login-hero { text-align: center; margin-bottom: 18px; }
    .login-hero img { width: 56px; height: 56px; border-radius: 16px; margin-bottom: 10px; }
    .login-hero h1 { margin: 0; font-size: 22px; }
    .login-hero p { margin: 4px 0 0; color: var(--muted); font-size: 13px; }
    .check-row { display: flex; align-items: center; gap: 8px; font-size: 13px; color: var(--muted); margin: 10px 0 14px; }
    .check-row input { width: 16px; height: 16px; accent-color: var(--primary); }

    /* Project Hub */
    .project-card {
      width: 100%; text-align: left; display: block;
      background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius);
      padding: 15px; margin-bottom: 10px; box-shadow: 0 1px 2px rgba(15,23,42,0.04);
    }
    .project-card:active { background: var(--surface-2); transform: scale(0.995); }
    .project-name { font-size: 16px; font-weight: 700; margin-bottom: 3px; }
    .project-desc { font-size: 13px; color: var(--muted); margin-bottom: 10px; }
    .project-meta { display: flex; flex-wrap: wrap; gap: 8px; font-size: 12px; color: var(--muted); }

    /* KPI Strip */
    .kpi-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; margin-bottom: 12px; }
    .kpi-chip {
      background: var(--surface); border: 1px solid var(--border); border-radius: 12px;
      padding: 10px 8px; text-align: center;
    }
    .kpi-chip.active { border-color: var(--primary); background: var(--primary-soft); }
    .kpi-val { font-size: 18px; font-weight: 800; line-height: 1.2; }
    .kpi-lbl { font-size: 11px; color: var(--muted); margin-top: 2px; }
    .kpi-ok .kpi-val { color: var(--ok); }
    .kpi-warn .kpi-val { color: var(--warn); }
    .kpi-danger .kpi-val { color: var(--danger); }

    /* Segmented Tabs */
    .seg {
      display: grid; grid-template-columns: repeat(3, 1fr);
      background: var(--surface-2); border-radius: 12px; padding: 3px; margin-bottom: 12px;
    }
    .seg button {
      min-height: 36px; border-radius: 9px; font-size: 13px; font-weight: 600; color: var(--muted);
    }
    .seg button.active { background: var(--surface); color: var(--text); box-shadow: 0 1px 2px rgba(15,23,42,0.08); }

    /* Filters */
    .filter-bar { display: flex; flex-direction: column; gap: 8px; margin-bottom: 12px; }
    .pills { display: flex; gap: 6px; overflow-x: auto; padding-bottom: 2px; scrollbar-width: none; }
    .pills::-webkit-scrollbar { display: none; }
    .pill {
      flex-shrink: 0; min-height: 32px; padding: 0 12px; border-radius: 999px;
      border: 1px solid var(--border); background: var(--surface);
      font-size: 12px; font-weight: 600; color: var(--muted);
    }
    .pill.active { background: var(--primary); border-color: var(--primary); color: #fff; }

    /* Badges */
    .badge {
      display: inline-flex; align-items: center; gap: 4px;
      padding: 2px 8px; border-radius: 999px; font-size: 11px; font-weight: 700;
      background: var(--surface-2); color: #475569; white-space: nowrap;
    }
    .badge-id { background: #e0e7ff; color: #3730a3; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
    .badge-on_track { background: var(--ok-soft); color: #047857; }
    .badge-at_risk { background: var(--warn-soft); color: #b45309; }
    .badge-delayed { background: var(--danger-soft); color: #be123c; }
    .badge-blocker { background: #ffe4e6; color: #be123c; }
    .badge-stage { background: #f1f5f9; color: #334155; }

    /* Milestone Card */
    .m-card {
      width: 100%; text-align: left; display: block;
      background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius);
      padding: 13px 14px; margin-bottom: 9px;
      box-shadow: 0 1px 2px rgba(15,23,42,0.03);
    }
    .m-card:active { background: #f8fafc; }
    .m-title { font-size: 15px; font-weight: 700; margin: 6px 0; color: var(--text); }
    .m-meta { display: flex; align-items: center; justify-content: space-between; gap: 8px; font-size: 12px; color: var(--muted); }
    .progress-track { height: 5px; background: var(--surface-2); border-radius: 999px; overflow: hidden; margin-top: 9px; }
    .progress-fill { height: 100%; background: var(--primary); border-radius: 999px; }

    /* Kanban */
    .kanban-board { display: flex; gap: 10px; overflow-x: auto; padding-bottom: 10px; scroll-snap-type: x proximity; }
    .kanban-col {
      flex: 0 0 272px; scroll-snap-align: start;
      background: var(--surface-2); border-radius: var(--radius); padding: 10px;
      border: 1px solid var(--border);
    }
    .kanban-col-head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 8px; padding: 0 2px; font-weight: 700; font-size: 13px; }

    /* Gantt Timeline */
    :root { --gantt-label-w: 136px; }
    .gantt-toolbar { display: flex; align-items: center; justify-content: space-between; gap: 6px; margin-bottom: 8px; flex-wrap: wrap; }
    .gantt-shell {
      background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius);
      overflow: hidden; box-shadow: 0 1px 3px rgba(15,23,42,0.05);
    }
    .gantt-scroll {
      overflow-x: auto; overflow-y: hidden; -webkit-overflow-scrolling: touch; position: relative;
    }
    .gantt-canvas { position: relative; min-width: 100%; }
    .gantt-header {
      position: relative; height: 52px; border-bottom: 1px solid var(--border);
      background: #f8fafc; display: flex;
    }
    .gantt-sticky-corner {
      position: sticky; left: 0; z-index: 6; width: var(--gantt-label-w); flex-shrink: 0;
      background: #f8fafc; border-right: 1px solid var(--border);
      display: flex; align-items: center; padding: 0 12px;
      font-size: 12px; font-weight: 700; color: var(--muted);
    }
    .gantt-timeline-head { position: relative; flex-shrink: 0; height: 100%; }
    .gantt-month-lbl {
      position: absolute; top: 4px; font-size: 11px; font-weight: 700; color: #475569;
      white-space: nowrap; padding-left: 6px; border-left: 1px solid #cbd5e1;
    }
    .gantt-day-lbl {
      position: absolute; bottom: 5px; font-size: 10px; color: #94a3b8;
      transform: translateX(-50%); white-space: nowrap;
    }
    .gantt-day-lbl.weekend { color: #cbd5e1; }
    .gantt-row {
      position: relative; height: 46px; display: flex; border-bottom: 1px solid var(--surface-2);
    }
    .gantt-row:hover { background: rgba(79,70,229,0.025); }
    .gantt-row:last-child { border-bottom: none; }
    .gantt-label-cell {
      position: sticky; left: 0; z-index: 4; width: var(--gantt-label-w); flex-shrink: 0;
      background: var(--surface); border-right: 1px solid var(--border);
      padding: 5px 10px; text-align: left; display: flex; flex-direction: column; justify-content: center;
    }
    .gantt-row:hover .gantt-label-cell { background: #f8fafc; }
    .gantt-label-cell:active { background: var(--surface-2); }
    .gantt-label-top { display: flex; align-items: center; justify-content: space-between; gap: 6px; }
    .gantt-label-id { font-size: 10px; font-weight: 700; color: var(--primary); font-family: ui-monospace, SFMono-Regular, Menlo, monospace; line-height: 1.2; }
    .gantt-label-owner { font-size: 10px; color: var(--muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 84px; }
    .gantt-label-title { font-size: 12px; font-weight: 600; color: var(--text); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; margin-top: 1px; }
    .gantt-track { position: relative; flex-shrink: 0; height: 100%; }
    .gantt-bar {
      position: absolute; top: 9px; height: 28px; border-radius: 7px;
      color: #fff; font-size: 11px; font-weight: 700; padding: 0 8px;
      display: flex; align-items: center; overflow: hidden; white-space: nowrap; text-overflow: ellipsis;
      box-shadow: 0 1px 3px rgba(15,23,42,0.14); z-index: 2;
    }
    .gantt-bar-on_track { background: #4f46e5; }
    .gantt-bar-at_risk { background: #d97706; }
    .gantt-bar-delayed { background: #e11d48; }
    .gantt-bar-done { opacity: 0.72; }
    .gantt-inline-lbl {
      position: absolute; top: 15px; font-size: 11px; font-weight: 600; color: #475569;
      white-space: nowrap; pointer-events: none; z-index: 2;
    }
    .gantt-diamond {
      position: absolute; top: 14px; width: 18px; height: 18px; border-radius: 4px;
      transform: translateX(-50%) rotate(45deg); z-index: 2;
      box-shadow: 0 1px 3px rgba(15,23,42,0.2);
    }
    .gantt-grid-bg { position: absolute; top: 52px; bottom: 0; left: var(--gantt-label-w); right: 0; pointer-events: none; z-index: 1; }
    .gantt-col-line { position: absolute; top: 0; bottom: 0; width: 1px; background: rgba(226,232,240,0.7); }
    .gantt-weekend-bg { position: absolute; top: 0; bottom: 0; background: rgba(148,163,184,0.08); }
    .gantt-overlay { position: absolute; top: 52px; bottom: 0; left: var(--gantt-label-w); right: 0; pointer-events: none; z-index: 3; }
    .gantt-today-line { position: absolute; top: 0; bottom: 0; width: 2px; background: rgba(225,29,72,0.75); }
    .gantt-today-tag {
      position: absolute; top: 2px; transform: translateX(-50%); z-index: 5;
      background: #e11d48; color: #fff; font-size: 9px; font-weight: 700;
      padding: 1px 6px; border-radius: 999px; white-space: nowrap;
    }
    .gantt-divider-line { position: absolute; top: 0; bottom: 0; width: 0; border-left: 2px dashed #4f46e5; opacity: 0.9; }
    .gantt-divider-tag {
      position: absolute; top: 23px; transform: translateX(-50%); z-index: 5;
      color: #fff; font-size: 10px; font-weight: 700; padding: 2px 7px;
      border-radius: 999px; white-space: nowrap; box-shadow: 0 1px 3px rgba(15,23,42,0.18);
    }
    .gantt-launch-line { position: absolute; top: 0; bottom: 0; width: 0; border-left: 2px dotted #059669; opacity: 0.85; }
    .divider-chip {
      display: inline-flex; align-items: center; gap: 6px; padding: 6px 10px;
      border-radius: 10px; border: 1px solid var(--border); background: var(--surface);
      font-size: 12px; font-weight: 600;
    }
    .divider-dot { width: 10px; height: 10px; border-radius: 999px; flex-shrink: 0; }

    /* Responsive Desktop / Tablet Enhancements */
    .workspace-top { display: flex; flex-direction: column; gap: 10px; margin-bottom: 12px; }
    .list-grid { display: grid; grid-template-columns: 1fr; gap: 9px; }
    .list-grid .m-card { margin-bottom: 0; }

    @media (min-width: 768px) {
      :root { --gantt-label-w: 236px; }
      .topbar { padding: 10px 24px; }
      .container { padding: 18px 24px 88px; }
      .workspace-top { display: grid; grid-template-columns: 1fr auto; align-items: center; gap: 12px; }
      .kpi-grid { margin-bottom: 0; max-width: 460px; }
      .seg { margin-bottom: 0; width: 280px; }
      .filter-bar { flex-direction: row; align-items: center; justify-content: space-between; gap: 12px; }
      .filter-bar > .row { min-width: 320px; max-width: 440px; }
      .kanban-board { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); overflow-x: visible; }
      .kanban-col { flex: initial; min-width: 0; }
      .list-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
    }

    /* FAB */
    .fab {
      position: fixed; right: 18px; bottom: calc(18px + var(--safe-bottom)); z-index: 25;
      width: 54px; height: 54px; border-radius: 999px;
      background: var(--primary); color: #fff; font-size: 26px; font-weight: 600;
      box-shadow: 0 8px 20px rgba(79,70,229,0.35);
      display: flex; align-items: center; justify-content: center;
    }
    .fab:active { transform: scale(0.95); }

    /* Bottom Sheet Modal */
    .sheet-backdrop {
      position: fixed; inset: 0; z-index: 40;
      background: rgba(15,23,42,0.45);
      display: flex; align-items: flex-end; justify-content: center;
    }
    .sheet {
      width: 100%; max-width: 680px; max-height: 92vh;
      background: var(--surface); border-radius: 20px 20px 0 0;
      display: flex; flex-direction: column; overflow: hidden;
      padding-bottom: var(--safe-bottom);
    }
    .sheet-head {
      padding: 14px 16px; border-bottom: 1px solid var(--border);
      display: flex; align-items: center; justify-content: space-between; gap: 10px;
      flex-shrink: 0;
    }
    .sheet-body { padding: 16px; overflow-y: auto; flex: 1; }
    .section-title { font-size: 12px; font-weight: 700; color: var(--muted); text-transform: uppercase; letter-spacing: 0.03em; margin: 16px 0 8px; }
    .section-title:first-child { margin-top: 0; }

    .choice-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 6px; }
    .choice-grid-3 { display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px; }
    .choice-btn {
      min-height: 36px; padding: 0 6px; border-radius: 9px;
      border: 1px solid var(--border); background: var(--surface);
      font-size: 12px; font-weight: 600; color: var(--muted);
    }
    .choice-btn.active { background: var(--primary-soft); border-color: var(--primary); color: var(--primary); }

    /* Subtasks & Blockers */
    .subtask-row {
      display: flex; align-items: center; gap: 10px;
      padding: 8px 0; border-bottom: 1px solid var(--surface-2);
    }
    .subtask-row input[type="checkbox"] { width: 19px; height: 19px; accent-color: var(--primary); flex-shrink: 0; }
    .subtask-title { flex: 1; font-size: 14px; }
    .subtask-title.done { text-decoration: line-through; color: var(--muted); }

    .blocker-item {
      border: 1px solid #fecdd3; background: var(--danger-soft);
      border-radius: 11px; padding: 10px 12px; margin-bottom: 8px;
    }
    .blocker-item.resolved { border-color: var(--border); background: var(--surface-2); opacity: 0.75; }

    /* Toast & Empty */
    .toast {
      position: fixed; left: 50%; bottom: calc(24px + var(--safe-bottom)); transform: translateX(-50%);
      z-index: 60; background: #0f172a; color: #fff;
      padding: 10px 16px; border-radius: 999px; font-size: 13px; font-weight: 600;
      box-shadow: 0 8px 20px rgba(15,23,42,0.25); max-width: 90vw; text-align: center;
    }
    .empty { text-align: center; padding: 36px 16px; color: var(--muted); font-size: 13px; }
    .err-text { color: var(--danger); font-size: 13px; margin-top: 8px; }
    .muted-link { color: var(--muted); font-size: 12px; text-decoration: none; }
    .muted-link:hover { text-decoration: underline; }
  </style>
</head>
<body>
  <!-- Login View -->
  <div id="loginView" class="login-wrap">
    <div class="login-hero">
      <img src="/icon.svg" alt="Hotaru" />
      <h1>Hotaru</h1>
      <p>상시 서버의 프로젝트를 모바일에서 조회·수정합니다</p>
    </div>
    <div class="card">
      <div class="field">
        <label for="tokenInput">API Token</label>
        <input id="tokenInput" class="input mono" type="password" placeholder="서버 API_TOKEN 입력" autocomplete="current-password" />
      </div>
      <div class="field">
        <label for="userNameInput">내 이름 (선택 · 블로커/담당자 기본값)</label>
        <input id="userNameInput" class="input" type="text" placeholder="예: 홍길동" autocomplete="name" />
      </div>
      <label class="check-row">
        <input id="rememberCheck" type="checkbox" checked />
        <span>이 기기에 로그인 유지</span>
      </label>
      <button id="loginBtn" class="btn btn-primary btn-block" type="button">접속</button>
      <div id="loginErr" class="err-text"></div>
    </div>
    <div style="text-align:center;margin-top:14px;">
      <a class="muted-link" href="/admin">서버 관리(/admin)</a>
    </div>
  </div>

  <!-- Main App View -->
  <div id="appView" class="hidden">
    <header class="topbar">
      <div class="topbar-left">
        <button id="backHubBtn" class="icon-btn hidden" type="button" aria-label="프로젝트 목록">←</button>
        <img id="brandIcon" class="brand-icon" src="/icon.svg" alt="Hotaru" />
        <div style="min-width:0;">
          <div id="headerTitle" class="topbar-title">Hotaru</div>
          <div id="headerSub" class="topbar-sub">프로젝트 선택</div>
        </div>
      </div>
      <div class="topbar-actions">
        <button id="refreshBtn" class="icon-btn" type="button" aria-label="새로고침">↻</button>
        <button id="logoutBtn" class="icon-btn" type="button">로그아웃</button>
      </div>
    </header>

    <!-- Project Hub -->
    <main id="hubView" class="container">
      <div class="row-between" style="margin-bottom:10px;">
        <strong id="hubCount">프로젝트</strong>
        <a class="muted-link" href="/admin">서버 관리</a>
      </div>
      <div id="hubList"></div>
    </main>

    <!-- Project Workspace -->
    <main id="projectView" class="container container-wide hidden">
      <div class="workspace-top">
        <div id="kpiGrid" class="kpi-grid"></div>
        <div class="seg" role="tablist">
          <button id="tabGantt" class="active" type="button">간트</button>
          <button id="tabKanban" type="button">칸반</button>
          <button id="tabList" type="button">목록</button>
        </div>
      </div>

      <div id="filterArea" class="filter-bar">
        <div class="row">
          <input id="searchInput" class="input" type="search" placeholder="ID, 제목, 담당자 검색" style="flex:1;" />
          <select id="ownerFilter" class="select" style="width:118px;flex-shrink:0;">
            <option value="">전체 담당자</option>
          </select>
        </div>
        <div id="phasePills" class="pills"></div>
      </div>

      <div id="ganttPanel"></div>
      <div id="kanbanPanel" class="hidden"></div>
      <div id="listPanel" class="hidden"></div>
    </main>

    <button id="fabAddBtn" class="fab hidden" type="button" aria-label="새 마일스톤 추가">+</button>
  </div>

  <!-- Bottom Sheet Container -->
  <div id="sheetBackdrop" class="sheet-backdrop hidden">
    <div class="sheet" role="dialog" aria-modal="true">
      <div class="sheet-head">
        <div id="sheetTitle" style="font-weight:700;font-size:15px;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;"></div>
        <button id="sheetCloseBtn" class="icon-btn" type="button" aria-label="닫기">✕</button>
      </div>
      <div id="sheetBody" class="sheet-body"></div>
    </div>
  </div>

  <div id="toast" class="toast hidden"></div>

  <script>
    const TOKEN_KEY = 'hotaru_mobile_token';
    const USER_KEY = 'hotaru_mobile_user';
    const ROOM_KEY = 'hotaru_mobile_last_room';

    const STATUS_LABELS = { on_track: '정상', at_risk: '주의', delayed: '지연' };
    const STAGE_LABELS = { todo: '할 일', in_progress: '진행 중', review: '검토', done: '완료' };
    const PHASE_LABELS = { '': '전체', prototype: '프로토타입', alpha: '알파', beta: '베타', release: '릴리즈', unassigned: '미지정' };
    const STAGES = ['todo', 'in_progress', 'review', 'done'];
    const STATUSES = ['on_track', 'at_risk', 'delayed'];

    const $ = id => document.getElementById(id);

    const DIVIDER_PRESETS = [
      { id: 'prototype', label: '프로토타입', color: '#9333ea' },
      { id: 'alpha', label: '알파', color: '#0284c7' },
      { id: 'beta', label: '베타', color: '#d97706' },
      { id: 'release', label: '릴리즈', color: '#059669' }
    ];
    const DIVIDER_COLORS = ['#9333ea', '#0284c7', '#d97706', '#059669', '#4f46e5', '#e11d48', '#0d9488', '#475569'];

    const state = {
      token: localStorage.getItem(TOKEN_KEY) || sessionStorage.getItem(TOKEN_KEY) || '',
      userName: localStorage.getItem(USER_KEY) || '',
      projects: [],
      currentProject: null,
      milestones: [],
      dividers: [],
      tab: 'gantt',
      ganttZoom: 22,
      search: '',
      phase: '',
      statusFilter: '',
      ownerFilter: '',
      selectedMilestoneId: null,
      editMode: false
    };

    let toastTimer = null;
    function showToast(msg) {
      const el = $('toast');
      el.textContent = msg;
      el.classList.remove('hidden');
      clearTimeout(toastTimer);
      toastTimer = setTimeout(() => el.classList.add('hidden'), 2600);
    }

    function el(tag, attrs = {}, children = []) {
      const node = document.createElement(tag);
      for (const [k, v] of Object.entries(attrs)) {
        if (k === 'class') node.className = v;
        else if (k === 'text') node.textContent = v;
        else if (k.startsWith('on') && typeof v === 'function') node.addEventListener(k.slice(2), v);
        else if (v !== undefined && v !== null) node.setAttribute(k, String(v));
      }
      for (const c of Array.isArray(children) ? children : [children]) {
        if (c === null || c === undefined || c === false) continue;
        node.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
      }
      return node;
    }

    function todayIso() {
      const d = new Date();
      const y = d.getFullYear();
      const m = String(d.getMonth() + 1).padStart(2, '0');
      const day = String(d.getDate()).padStart(2, '0');
      return y + '-' + m + '-' + day;
    }

    function addDaysIso(iso, delta) {
      const parts = String(iso || todayIso()).split('-').map(Number);
      const d = new Date(Date.UTC(parts[0], (parts[1] || 1) - 1, parts[2] || 1));
      d.setUTCDate(d.getUTCDate() + delta);
      return d.toISOString().slice(0, 10);
    }

    function diffDaysIso(a, b) {
      const pa = String(a).split('-').map(Number);
      const pb = String(b).split('-').map(Number);
      const ta = Date.UTC(pa[0], (pa[1] || 1) - 1, pa[2] || 1);
      const tb = Date.UTC(pb[0], (pb[1] || 1) - 1, pb[2] || 1);
      return Math.round((tb - ta) / 86400000);
    }

    function shortDate(iso) {
      if (!iso) return '-';
      const p = String(iso).split('-');
      return p.length === 3 ? p[1] + '/' + p[2] : iso;
    }

    function effectiveStage(m) {
      if (m.stage && STAGE_LABELS[m.stage]) return m.stage;
      const subs = Array.isArray(m.subtasks) ? m.subtasks : [];
      if (subs.length > 0 && subs.every(s => s.done)) return 'done';
      if (subs.some(s => s.done)) return 'in_progress';
      if (m.startDate && m.startDate <= todayIso()) return 'in_progress';
      return 'todo';
    }

    async function api(path, opts = {}) {
      const headers = Object.assign({ Authorization: 'Bearer ' + state.token }, opts.headers || {});
      if (state.currentProject && !headers['X-Hotaru-Room'] && path !== '/api/projects') {
        headers['X-Hotaru-Room'] = state.currentProject.room;
      }
      if (opts.body && !headers['Content-Type']) {
        headers['Content-Type'] = 'application/json';
      }
      const res = await fetch(path, Object.assign({}, opts, { headers }));
      const ct = res.headers.get('content-type') || '';
      const data = ct.includes('application/json') ? await res.json().catch(() => ({})) : await res.text();
      if (!res.ok) {
        const msg = typeof data === 'object' && data && data.error ? data.error : 'HTTP ' + res.status;
        throw new Error(msg);
      }
      return data;
    }

    /* Auth */
    function extractToken(raw) {
      let trimmed = String(raw || '').trim();
      if (trimmed.toLowerCase().startsWith('bearer ')) {
        trimmed = trimmed.slice(7).trim();
      }
      if (trimmed.includes('token=')) {
        try {
          const normalized = trimmed.toLowerCase().startsWith('hotaru://')
            ? 'https://hotaru.local/' + trimmed.slice(9)
            : trimmed;
          const parsed = new URL(normalized);
          const t = parsed.searchParams.get('token');
          if (t) return t.trim();
        } catch {}
      }
      return trimmed;
    }

    async function signIn(rawToken, remember, userName) {
      const candidate = extractToken(rawToken);
      if (!candidate) {
        $('loginErr').textContent = 'API Token을 입력하세요.';
        return;
      }
      $('loginErr').textContent = '';
      $('loginBtn').disabled = true;
      state.token = candidate;
      try {
        const res = await api('/api/projects');
        state.projects = Array.isArray(res.projects) ? res.projects : [];
        if (remember) {
          localStorage.setItem(TOKEN_KEY, candidate);
          sessionStorage.removeItem(TOKEN_KEY);
        } else {
          sessionStorage.setItem(TOKEN_KEY, candidate);
          localStorage.removeItem(TOKEN_KEY);
        }
        state.userName = String(userName || '').trim();
        if (state.userName) localStorage.setItem(USER_KEY, state.userName);
        else localStorage.removeItem(USER_KEY);

        $('loginView').classList.add('hidden');
        $('appView').classList.remove('hidden');

        const lastRoom = localStorage.getItem(ROOM_KEY);
        const match = state.projects.find(p => p.room === lastRoom) || (state.projects.length === 1 ? state.projects[0] : null);
        if (match) {
          await openProject(match);
        } else {
          showHub();
        }
      } catch (err) {
        state.token = '';
        localStorage.removeItem(TOKEN_KEY);
        sessionStorage.removeItem(TOKEN_KEY);
        $('loginErr').textContent = '접속 실패: ' + err.message;
      } finally {
        $('loginBtn').disabled = false;
      }
    }

    function signOut() {
      state.token = '';
      state.currentProject = null;
      state.milestones = [];
      localStorage.removeItem(TOKEN_KEY);
      sessionStorage.removeItem(TOKEN_KEY);
      closeSheet();
      $('appView').classList.add('hidden');
      $('loginView').classList.remove('hidden');
      $('tokenInput').value = '';
    }

    /* Hub */
    function showHub() {
      state.currentProject = null;
      localStorage.removeItem(ROOM_KEY);
      $('backHubBtn').classList.add('hidden');
      $('brandIcon').classList.remove('hidden');
      $('fabAddBtn').classList.add('hidden');
      $('projectView').classList.add('hidden');
      $('hubView').classList.remove('hidden');
      $('headerTitle').textContent = 'Hotaru';
      $('headerSub').textContent = '프로젝트 선택';
      renderHub();
    }

    function renderHub() {
      $('hubCount').textContent = '프로젝트 (' + state.projects.length + ')';
      const list = $('hubList');
      list.textContent = '';
      if (state.projects.length === 0) {
        list.appendChild(el('div', { class: 'card empty', text: '서버에 등록된 프로젝트가 없습니다. 데스크톱 앱에서 프로젝트를 연결하면 여기에 표시됩니다.' }));
        return;
      }
      for (const p of state.projects) {
        const updated = p.updatedAt ? new Date(p.updatedAt).toLocaleString('ko-KR', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';
        const card = el('button', { class: 'project-card', type: 'button', onclick: () => openProject(p) }, [
          el('div', { class: 'row-between' }, [
            el('div', { class: 'project-name', text: p.name || p.room }),
            el('span', { class: 'badge', text: (p.milestoneCount ?? 0) + '개 태스크' })
          ]),
          p.description ? el('div', { class: 'project-desc', text: p.description }) : null,
          el('div', { class: 'project-meta' }, [
            p.targetLaunchDate ? el('span', { text: '목표 ' + p.targetLaunchDate }) : null,
            p.memberCount ? el('span', { text: '팀원 ' + p.memberCount + '명' }) : null,
            updated ? el('span', { text: '갱신 ' + updated }) : null
          ])
        ]);
        list.appendChild(card);
      }
    }

    async function refreshCurrentView() {
      $('refreshBtn').disabled = true;
      try {
        if (!state.currentProject) {
          const res = await api('/api/projects');
          state.projects = Array.isArray(res.projects) ? res.projects : [];
          renderHub();
        } else {
          await loadProjectData();
        }
        showToast('최신 상태로 갱신했습니다.');
      } catch (err) {
        showToast('갱신 실패: ' + err.message);
      } finally {
        $('refreshBtn').disabled = false;
      }
    }

    /* Project View */
    async function openProject(project) {
      state.currentProject = project;
      localStorage.setItem(ROOM_KEY, project.room);
      state.search = '';
      state.phase = '';
      state.statusFilter = '';
      state.ownerFilter = '';
      $('searchInput').value = '';

      $('hubView').classList.add('hidden');
      $('projectView').classList.remove('hidden');
      $('backHubBtn').classList.remove('hidden');
      $('brandIcon').classList.add('hidden');
      $('fabAddBtn').classList.remove('hidden');
      $('headerTitle').textContent = project.name || project.room;
      $('headerSub').textContent = project.targetLaunchDate ? '목표일 ' + project.targetLaunchDate : project.room;

      await loadProjectData();
    }

    async function loadProjectData() {
      const [mRes, dRes] = await Promise.all([
        api('/api/milestones'),
        api('/api/dividers').catch(() => ({ dividers: [] }))
      ]);
      state.milestones = Array.isArray(mRes.milestones) ? mRes.milestones : [];
      state.dividers = Array.isArray(dRes.dividers) ? dRes.dividers : [];
      renderProject();
      if (state.selectedMilestoneId && !$('sheetBackdrop').classList.contains('hidden')) {
        const found = state.milestones.find(m => m.id === state.selectedMilestoneId);
        if (found) renderDetailSheet(found);
        else closeSheet();
      }
    }

    function getOwners(m) {
      if (Array.isArray(m && m.owners) && m.owners.length > 0) {
        const list = [...new Set(m.owners.map(o => String(o || '').trim()).filter(Boolean))];
        const concrete = list.filter(o => o !== '미지정');
        if (concrete.length > 0) return concrete;
        if (list.length > 0) return ['미지정'];
      }
      const single = String((m && m.owner) || '').trim();
      return single ? [single] : [];
    }

    function formatOwners(m) {
      const list = getOwners(m);
      return list.length > 0 ? list.join(', ') : '미지정';
    }

    function parseOwnersInput(raw, fallback) {
      const seen = new Set();
      const list = [];
      for (const part of String(raw || '').split(',')) {
        const name = part.trim();
        if (!name || name === '미지정' || seen.has(name)) continue;
        seen.add(name);
        list.push(name);
      }
      if (list.length === 0 && fallback) {
        const fb = String(fallback).trim();
        if (fb && fb !== '미지정') list.push(fb);
      }
      return { owner: list[0] || '미지정', owners: list };
    }

    function filteredMilestones() {
      const q = state.search.trim().toLowerCase();
      return state.milestones.filter(m => {
        if (state.statusFilter && m.status !== state.statusFilter) return false;
        const owners = getOwners(m);
        if (state.ownerFilter && !owners.includes(state.ownerFilter)) return false;
        if (state.phase === 'unassigned' && m.phase) return false;
        if (state.phase && state.phase !== 'unassigned' && m.phase !== state.phase) return false;
        if (q) {
          const hay = (m.id + ' ' + m.title + ' ' + owners.join(' ') + ' ' + (m.briefing || '')).toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });
    }

    function renderProject() {
      const all = state.milestones;
      const doneCount = all.filter(m => effectiveStage(m) === 'done').length;
      const pct = all.length ? Math.round((doneCount / all.length) * 100) : 0;
      const onTrack = all.filter(m => m.status === 'on_track').length;
      const atRisk = all.filter(m => m.status === 'at_risk').length;
      const delayed = all.filter(m => m.status === 'delayed').length;

      // KPI Strip
      const kpiGrid = $('kpiGrid');
      kpiGrid.textContent = '';
      const kpis = [
        { key: '', val: pct + '%', lbl: '완료 ' + doneCount + '/' + all.length, cls: '' },
        { key: 'on_track', val: String(onTrack), lbl: '정상', cls: 'kpi-ok' },
        { key: 'at_risk', val: String(atRisk), lbl: '주의', cls: 'kpi-warn' },
        { key: 'delayed', val: String(delayed), lbl: '지연', cls: 'kpi-danger' }
      ];
      for (const k of kpis) {
        const active = state.statusFilter === k.key && k.key !== '';
        kpiGrid.appendChild(
          el('button', {
            class: 'kpi-chip ' + k.cls + (active ? ' active' : ''),
            type: 'button',
            onclick: () => {
              state.statusFilter = state.statusFilter === k.key ? '' : k.key;
              renderProject();
            }
          }, [
            el('div', { class: 'kpi-val', text: k.val }),
            el('div', { class: 'kpi-lbl', text: k.lbl })
          ])
        );
      }

      // Owner Filter Options
      const owners = [...new Set(all.flatMap(m => getOwners(m)).filter(Boolean))].sort();
      const ownerSel = $('ownerFilter');
      const prevOwner = state.ownerFilter;
      ownerSel.textContent = '';
      ownerSel.appendChild(el('option', { value: '', text: '전체 담당자' }));
      for (const o of owners) {
        const opt = el('option', { value: o, text: o });
        if (o === prevOwner) opt.selected = true;
        ownerSel.appendChild(opt);
      }

      // Phase Pills
      const pills = $('phasePills');
      pills.textContent = '';
      for (const key of ['', 'prototype', 'alpha', 'beta', 'release', 'unassigned']) {
        pills.appendChild(
          el('button', {
            class: 'pill' + (state.phase === key ? ' active' : ''),
            type: 'button',
            text: PHASE_LABELS[key],
            onclick: () => {
              state.phase = key;
              renderProject();
            }
          })
        );
      }

      // Tabs visibility
      $('tabGantt').classList.toggle('active', state.tab === 'gantt');
      $('tabKanban').classList.toggle('active', state.tab === 'kanban');
      $('tabList').classList.toggle('active', state.tab === 'list');
      $('ganttPanel').classList.toggle('hidden', state.tab !== 'gantt');
      $('kanbanPanel').classList.toggle('hidden', state.tab !== 'kanban');
      $('listPanel').classList.toggle('hidden', state.tab !== 'list');

      const items = filteredMilestones();
      if (state.tab === 'gantt') renderGantt(items);
      else if (state.tab === 'kanban') renderKanban(items);
      else renderList(items);
    }

    function renderGantt(items) {
      const panel = $('ganttPanel');
      panel.textContent = '';

      const dividers = Array.isArray(state.dividers) ? state.dividers : [];
      const today = todayIso();
      const launchDate = state.currentProject && state.currentProject.targetLaunchDate ? state.currentProject.targetLaunchDate : '';

      // Toolbar: Zoom + Today + Dividers manager
      const zoomBtns = [
        { lbl: '좁게', val: 12 },
        { lbl: '보통', val: 22 },
        { lbl: '넓게', val: 34 }
      ].map(z =>
        el('button', {
          class: 'pill' + (state.ganttZoom === z.val ? ' active' : ''),
          type: 'button',
          text: z.lbl,
          onclick: () => {
            state.ganttZoom = z.val;
            renderGantt(items);
          }
        })
      );

      let scrollerRef = null;
      let todayX = 0;

      panel.appendChild(
        el('div', { class: 'gantt-toolbar' }, [
          el('div', { class: 'row', style: 'gap:5px;' }, zoomBtns),
          el('div', { class: 'row', style: 'gap:6px;' }, [
            el('button', {
              class: 'btn btn-ghost btn-sm',
              type: 'button',
              text: '오늘',
              onclick: () => {
                if (scrollerRef) scrollerRef.scrollTo({ left: Math.max(0, todayX - 100), behavior: 'smooth' });
              }
            }),
            el('button', {
              class: 'btn btn-ghost btn-sm',
              type: 'button',
              text: '구분선 (' + dividers.length + ')',
              onclick: openDividerManagerSheet
            })
          ])
        ])
      );

      if (items.length === 0 && dividers.length === 0) {
        panel.appendChild(el('div', { class: 'card empty', text: '표시할 마일스톤이 없습니다.' }));
        return;
      }

      // Compute date range including milestones, dividers, today, and launch date
      const dates = [today];
      if (launchDate) dates.push(launchDate);
      for (const m of items) {
        if (m.startDate) dates.push(m.startDate);
        if (m.endDate) dates.push(m.endDate);
      }
      for (const d of dividers) {
        if (d.date) dates.push(d.date);
      }
      dates.sort();
      const rangeStart = addDaysIso(dates[0], -5);
      const rangeEnd = addDaysIso(dates[dates.length - 1], 10);
      const totalDays = Math.max(14, diffDaysIso(rangeStart, rangeEnd) + 1);
      const pxPerDay = state.ganttZoom;
      const trackWidth = totalDays * pxPerDay;
      todayX = diffDaysIso(rangeStart, today) * pxPerDay;

      // Header ticks + background day/weekend grid
      const timelineHead = el('div', { class: 'gantt-timeline-head', style: 'width:' + trackWidth + 'px;' });
      const gridBg = el('div', { class: 'gantt-grid-bg', style: 'width:' + trackWidth + 'px;' });
      const dayStep = pxPerDay >= 30 ? 1 : pxPerDay >= 20 ? 2 : 5;
      let lastMonth = '';
      for (let i = 0; i < totalDays; i++) {
        const dIso = addDaysIso(rangeStart, i);
        const ym = dIso.slice(0, 7);
        const dayNum = Number(dIso.slice(8, 10));
        const parts = dIso.split('-').map(Number);
        const dow = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2])).getUTCDay();
        const isWeekend = dow === 0 || dow === 6;
        if (isWeekend) {
          gridBg.appendChild(el('div', { class: 'gantt-weekend-bg', style: 'left:' + (i * pxPerDay) + 'px;width:' + pxPerDay + 'px;' }));
        }
        if (pxPerDay >= 20 || dow === 1 || dayNum === 1) {
          gridBg.appendChild(el('div', { class: 'gantt-col-line', style: 'left:' + (i * pxPerDay) + 'px;' }));
        }
        if (ym !== lastMonth) {
          lastMonth = ym;
          timelineHead.appendChild(
            el('div', {
              class: 'gantt-month-lbl',
              style: 'left:' + (i * pxPerDay) + 'px;',
              text: parts[0] + '.' + String(parts[1]).padStart(2, '0')
            })
          );
        }
        if (i % dayStep === 0 || dayNum === 1) {
          timelineHead.appendChild(
            el('div', {
              class: 'gantt-day-lbl' + (isWeekend ? ' weekend' : ''),
              style: 'left:' + (i * pxPerDay + pxPerDay / 2) + 'px;',
              text: String(dayNum)
            })
          );
        }
      }

      // Today tag in header
      if (todayX >= 0 && todayX <= trackWidth) {
        timelineHead.appendChild(el('div', { class: 'gantt-today-tag', style: 'left:' + todayX + 'px;', text: '오늘' }));
      }

      // Divider tags in header
      for (const d of dividers) {
        const dx = diffDaysIso(rangeStart, d.date) * pxPerDay;
        if (dx < 0 || dx > trackWidth) continue;
        timelineHead.appendChild(
          el('div', {
            class: 'gantt-divider-tag',
            style: 'left:' + dx + 'px;background:' + (d.color || '#4f46e5') + ';',
            text: d.label
          })
        );
      }

      const labelW = window.innerWidth >= 768 ? 236 : 136;
      const canvas = el('div', { class: 'gantt-canvas', style: 'width:' + (labelW + trackWidth) + 'px;' });
      canvas.appendChild(
        el('div', { class: 'gantt-header' }, [
          el('div', { class: 'gantt-sticky-corner', text: '마일스톤 (' + items.length + ')' }),
          timelineHead
        ])
      );
      canvas.appendChild(gridBg);

      // Rows
      for (const m of items) {
        const stage = effectiveStage(m);
        const startOffset = diffDaysIso(rangeStart, m.startDate || today);
        const endOffset = diffDaysIso(rangeStart, m.isDiamond ? (m.startDate || today) : (m.endDate || m.startDate || today));
        const leftPx = startOffset * pxPerDay;
        const widthPx = Math.max(pxPerDay, (Math.max(0, endOffset - startOffset) + 1) * pxPerDay);

        const track = el('div', { class: 'gantt-track', style: 'width:' + trackWidth + 'px;' });
        if (m.isDiamond) {
          track.appendChild(
            el('button', {
              class: 'gantt-diamond gantt-bar-' + (m.status || 'on_track') + (stage === 'done' ? ' gantt-bar-done' : ''),
              type: 'button',
              style: 'left:' + (leftPx + pxPerDay / 2) + 'px;',
              'aria-label': m.id + ' ' + m.title,
              onclick: () => openMilestoneDetail(m.id)
            })
          );
          track.appendChild(
            el('span', {
              class: 'gantt-inline-lbl',
              style: 'left:' + (leftPx + pxPerDay / 2 + 16) + 'px;',
              text: m.title
            })
          );
        } else {
          const showInside = widthPx >= 96;
          track.appendChild(
            el('button', {
              class: 'gantt-bar gantt-bar-' + (m.status || 'on_track') + (stage === 'done' ? ' gantt-bar-done' : ''),
              type: 'button',
              style: 'left:' + leftPx + 'px;width:' + widthPx + 'px;',
              text: showInside ? m.title : m.id,
              onclick: () => openMilestoneDetail(m.id)
            })
          );
          if (!showInside) {
            track.appendChild(
              el('span', {
                class: 'gantt-inline-lbl',
                style: 'left:' + (leftPx + widthPx + 8) + 'px;',
                text: m.title
              })
            );
          }
        }

        canvas.appendChild(
          el('div', { class: 'gantt-row' }, [
            el('button', {
              class: 'gantt-label-cell',
              type: 'button',
              onclick: () => openMilestoneDetail(m.id)
            }, [
              el('div', { class: 'gantt-label-top' }, [
                el('span', { class: 'gantt-label-id', text: m.id + (m.isDiamond ? ' ◆' : '') }),
                (() => {
                  const list = getOwners(m);
                  if (list.length === 0) return null;
                  const label = list.length > 1 ? list[0] + ' +' + (list.length - 1) : list[0];
                  return el('span', { class: 'gantt-label-owner', text: label, title: list.join(', ') });
                })()
              ]),
              el('div', { class: 'gantt-label-title', text: m.title })
            ]),
            track
          ])
        );
      }

      // Overlay vertical lines (today, launch date, dividers)
      const overlay = el('div', { class: 'gantt-overlay', style: 'width:' + trackWidth + 'px;' });
      if (todayX >= 0 && todayX <= trackWidth) {
        overlay.appendChild(el('div', { class: 'gantt-today-line', style: 'left:' + todayX + 'px;' }));
      }
      if (launchDate) {
        const lx = diffDaysIso(rangeStart, launchDate) * pxPerDay;
        if (lx >= 0 && lx <= trackWidth) {
          overlay.appendChild(el('div', { class: 'gantt-launch-line', style: 'left:' + lx + 'px;' }));
        }
      }
      for (const d of dividers) {
        const dx = diffDaysIso(rangeStart, d.date) * pxPerDay;
        if (dx < 0 || dx > trackWidth) continue;
        overlay.appendChild(
          el('div', {
            class: 'gantt-divider-line',
            style: 'left:' + dx + 'px;border-left-color:' + (d.color || '#4f46e5') + ';'
          })
        );
      }
      canvas.appendChild(overlay);

      const scroller = el('div', { class: 'gantt-scroll' }, [canvas]);
      scrollerRef = scroller;
      panel.appendChild(el('div', { class: 'gantt-shell' }, [scroller]));

      // Scroll near today on initial render
      requestAnimationFrame(() => {
        scroller.scrollLeft = Math.max(0, todayX - 80);
      });
    }

    function openDividerManagerSheet() {
      const wrap = el('div');
      const dividers = Array.isArray(state.dividers) ? state.dividers : [];

      wrap.appendChild(el('div', { class: 'section-title', text: '등록된 구분선 (' + dividers.length + ')' }));
      if (dividers.length === 0) {
        wrap.appendChild(el('div', { class: 'empty', style: 'padding:16px 8px;', text: '등록된 타임라인 구분선이 없습니다.' }));
      } else {
        for (const d of dividers) {
          wrap.appendChild(
            el('div', { class: 'subtask-row' }, [
              el('span', { class: 'divider-dot', style: 'background:' + (d.color || '#4f46e5') + ';' }),
              el('div', { style: 'flex:1;min-width:0;' }, [
                el('div', { style: 'font-weight:700;font-size:14px;', text: d.label }),
                el('div', { style: 'font-size:12px;color:var(--muted);', text: d.date })
              ]),
              el('button', {
                class: 'btn btn-danger-soft btn-sm',
                type: 'button',
                text: '삭제',
                onclick: async () => {
                  try {
                    const res = await api('/api/dividers/' + encodeURIComponent(d.id), { method: 'DELETE' });
                    state.dividers = Array.isArray(res.dividers) ? res.dividers : [];
                    renderProject();
                    openDividerManagerSheet();
                    showToast('구분선을 삭제했습니다.');
                  } catch (err) {
                    showToast('삭제 실패: ' + err.message);
                  }
                }
              })
            ])
          );
        }
      }

      wrap.appendChild(el('div', { class: 'section-title', text: '새 구분선 추가' }));
      const labelInput = el('input', { class: 'input', type: 'text', placeholder: '예: 알파 빌드, 중간 점검' });
      const dateInput = el('input', { class: 'input', type: 'date', value: todayIso() });
      const colorSel = el('select', { class: 'select' }, DIVIDER_COLORS.map(c => el('option', { value: c, text: c })));

      const presetRow = el('div', { class: 'row-wrap', style: 'margin-bottom:10px;' }, DIVIDER_PRESETS.map(p =>
        el('button', {
          class: 'pill',
          type: 'button',
          text: p.label,
          onclick: () => {
            labelInput.value = p.label;
            colorSel.value = p.color;
          }
        })
      ));
      wrap.appendChild(presetRow);
      wrap.appendChild(el('div', { class: 'field' }, [el('label', { text: '이름' }), labelInput]));
      wrap.appendChild(el('div', { class: 'grid-2' }, [
        el('div', { class: 'field' }, [el('label', { text: '날짜' }), dateInput]),
        el('div', { class: 'field' }, [el('label', { text: '색상' }), colorSel])
      ]));

      const addBtn = el('button', {
        class: 'btn btn-primary btn-block',
        type: 'button',
        text: '구분선 추가',
        onclick: async () => {
          const label = labelInput.value.trim();
          if (!label || !dateInput.value) { showToast('이름과 날짜를 입력하세요.'); return; }
          addBtn.disabled = true;
          try {
            const res = await api('/api/dividers', {
              method: 'POST',
              body: JSON.stringify({ label, date: dateInput.value, color: colorSel.value })
            });
            state.dividers = Array.isArray(res.dividers) ? res.dividers : [];
            renderProject();
            openDividerManagerSheet();
            showToast('구분선을 추가했습니다.');
          } catch (err) {
            showToast('추가 실패: ' + err.message);
          } finally {
            addBtn.disabled = false;
          }
        }
      });
      wrap.appendChild(addBtn);
      openSheet('타임라인 구분선 관리', wrap);
    }

    function buildMilestoneCard(m) {
      const subs = Array.isArray(m.subtasks) ? m.subtasks : [];
      const subsDone = subs.filter(s => s.done).length;
      const openBlockers = (Array.isArray(m.blockers) ? m.blockers : []).filter(b => !b.resolved).length;
      const stage = effectiveStage(m);
      const dateStr = m.isDiamond
        ? '◆ ' + shortDate(m.startDate)
        : shortDate(m.startDate) + ' ~ ' + shortDate(m.endDate);

      return el('button', {
        class: 'm-card',
        type: 'button',
        onclick: () => openMilestoneDetail(m.id)
      }, [
        el('div', { class: 'row-between' }, [
          el('div', { class: 'row-wrap', style: 'gap:5px;' }, [
            el('span', { class: 'badge badge-id', text: m.id }),
            m.phase ? el('span', { class: 'badge', text: PHASE_LABELS[m.phase] || m.phase }) : null,
            el('span', { class: 'badge badge-stage', text: STAGE_LABELS[stage] || stage })
          ]),
          el('div', { class: 'row', style: 'gap:5px;' }, [
            openBlockers > 0 ? el('span', { class: 'badge badge-blocker', text: '블로커 ' + openBlockers }) : null,
            el('span', { class: 'badge badge-' + (m.status || 'on_track'), text: STATUS_LABELS[m.status] || m.status })
          ])
        ]),
        el('div', { class: 'm-title', text: m.title }),
        el('div', { class: 'm-meta' }, [
          el('span', { text: formatOwners(m) + ' · ' + dateStr }),
          subs.length > 0 ? el('span', { text: '체크 ' + subsDone + '/' + subs.length }) : null
        ]),
        subs.length > 0
          ? el('div', { class: 'progress-track' }, [
              el('div', { class: 'progress-fill', style: 'width:' + Math.round((subsDone / subs.length) * 100) + '%' })
            ])
          : null
      ]);
    }

    function renderList(items) {
      const panel = $('listPanel');
      panel.textContent = '';
      if (items.length === 0) {
        panel.appendChild(el('div', { class: 'card empty', text: '조건에 맞는 마일스톤이 없습니다.' }));
        return;
      }
      const grid = el('div', { class: 'list-grid' });
      for (const m of items) grid.appendChild(buildMilestoneCard(m));
      panel.appendChild(grid);
    }

    function renderKanban(items) {
      const panel = $('kanbanPanel');
      panel.textContent = '';
      const board = el('div', { class: 'kanban-board' });
      for (const st of STAGES) {
        const colItems = items.filter(m => effectiveStage(m) === st);
        const col = el('div', { class: 'kanban-col' }, [
          el('div', { class: 'kanban-col-head' }, [
            el('span', { text: STAGE_LABELS[st] }),
            el('span', { class: 'badge', text: String(colItems.length) })
          ])
        ]);
        if (colItems.length === 0) {
          col.appendChild(el('div', { class: 'empty', style: 'padding:18px 8px;', text: '비어 있음' }));
        } else {
          for (const m of colItems) col.appendChild(buildMilestoneCard(m));
        }
        board.appendChild(col);
      }
      panel.appendChild(board);
    }

    /* Sheet Helpers */
    function openSheet(title, bodyNode) {
      $('sheetTitle').textContent = title;
      const body = $('sheetBody');
      body.textContent = '';
      body.appendChild(bodyNode);
      $('sheetBackdrop').classList.remove('hidden');
      document.body.style.overflow = 'hidden';
    }

    function closeSheet() {
      $('sheetBackdrop').classList.add('hidden');
      document.body.style.overflow = '';
      state.selectedMilestoneId = null;
      state.editMode = false;
    }

    /* Milestone Detail & Edit */
    function openMilestoneDetail(id) {
      const m = state.milestones.find(item => item.id === id);
      if (!m) return;
      state.selectedMilestoneId = id;
      state.editMode = false;
      renderDetailSheet(m);
    }

    async function patchMilestone(id, patch, successMsg) {
      const res = await api('/api/milestones/' + encodeURIComponent(id), {
        method: 'PATCH',
        body: JSON.stringify(patch)
      });
      await loadProjectData();
      const cascaded = res && res.cascadeEffects ? Object.keys(res.cascadeEffects).length : 0;
      showToast(cascaded > 0 ? successMsg + ' (후속 ' + cascaded + '건 자동 이동)' : successMsg);
    }

    function renderDetailSheet(m) {
      const wrap = el('div');
      const stage = effectiveStage(m);

      // Header summary + Edit toggle
      wrap.appendChild(
        el('div', { class: 'row-between', style: 'margin-bottom:10px;' }, [
          el('div', { class: 'row-wrap', style: 'gap:6px;' }, [
            el('span', { class: 'badge badge-id', text: m.id }),
            m.phase ? el('span', { class: 'badge', text: PHASE_LABELS[m.phase] || m.phase }) : null,
            el('span', { class: 'badge badge-' + (m.status || 'on_track'), text: STATUS_LABELS[m.status] || m.status })
          ]),
          el('button', {
            class: 'btn btn-ghost btn-sm',
            type: 'button',
            text: state.editMode ? '보기 모드' : '상세 편집',
            onclick: () => {
              state.editMode = !state.editMode;
              renderDetailSheet(m);
            }
          })
        ])
      );

      if (state.editMode) {
        wrap.appendChild(buildEditForm(m));
        openSheet(m.id + ' 편집', wrap);
        return;
      }

      wrap.appendChild(el('div', { style: 'font-size:17px;font-weight:800;margin-bottom:6px;', text: m.title }));
      wrap.appendChild(
        el('div', { style: 'font-size:13px;color:var(--muted);margin-bottom:12px;' }, [
          el('span', { text: '담당: ' + formatOwners(m) }),
          ' · ',
          el('span', { text: m.isDiamond ? '◆ ' + m.startDate : m.startDate + ' ~ ' + m.endDate })
        ])
      );

      if (Array.isArray(m.predecessors) && m.predecessors.length > 0) {
        wrap.appendChild(
          el('div', { class: 'row-wrap', style: 'margin-bottom:12px;' }, [
            el('span', { style: 'font-size:12px;color:var(--muted);', text: '선행 작업:' }),
            ...m.predecessors.map(pid => el('span', { class: 'badge badge-id', text: pid }))
          ])
        );
      }

      // Quick Stage
      wrap.appendChild(el('div', { class: 'section-title', text: '작업 단계' }));
      const stageGrid = el('div', { class: 'choice-grid' });
      for (const st of STAGES) {
        stageGrid.appendChild(
          el('button', {
            class: 'choice-btn' + (stage === st ? ' active' : ''),
            type: 'button',
            text: STAGE_LABELS[st],
            onclick: async () => {
              try {
                await patchMilestone(m.id, { stage: st }, '단계를 "' + STAGE_LABELS[st] + '"으로 변경했습니다.');
              } catch (err) {
                showToast('변경 실패: ' + err.message);
              }
            }
          })
        );
      }
      wrap.appendChild(stageGrid);

      // Quick Status
      wrap.appendChild(el('div', { class: 'section-title', text: '일정 상태' }));
      const statusGrid = el('div', { class: 'choice-grid-3' });
      for (const st of STATUSES) {
        statusGrid.appendChild(
          el('button', {
            class: 'choice-btn' + (m.status === st ? ' active' : ''),
            type: 'button',
            text: STATUS_LABELS[st],
            onclick: async () => {
              try {
                await patchMilestone(m.id, { status: st }, '상태를 "' + STATUS_LABELS[st] + '"으로 변경했습니다.');
              } catch (err) {
                showToast('변경 실패: ' + err.message);
              }
            }
          })
        );
      }
      wrap.appendChild(statusGrid);

      // Quick Schedule Shift
      wrap.appendChild(el('div', { class: 'section-title', text: '빠른 일정 조정 (후속 연쇄 반영)' }));
      const shiftRow = el('div', { class: 'choice-grid-3' });
      for (const delta of [-1, 1, 3]) {
        const lbl = delta > 0 ? '+' + delta + '일' : delta + '일';
        shiftRow.appendChild(
          el('button', {
            class: 'choice-btn',
            type: 'button',
            text: lbl,
            onclick: async () => {
              try {
                const nextStart = addDaysIso(m.startDate, delta);
                const nextEnd = m.isDiamond ? nextStart : addDaysIso(m.endDate, delta);
                await patchMilestone(m.id, { startDate: nextStart, endDate: nextEnd, autoCascade: true }, '일정을 ' + lbl + ' 이동했습니다.');
              } catch (err) {
                showToast('일정 이동 실패: ' + err.message);
              }
            }
          })
        );
      }
      wrap.appendChild(shiftRow);

      // Briefing
      if (m.briefing) {
        wrap.appendChild(el('div', { class: 'section-title', text: '메모 / 브리핑' }));
        wrap.appendChild(el('div', { class: 'card', style: 'padding:12px;background:var(--bg);white-space:pre-wrap;font-size:13px;', text: m.briefing }));
      }

      // Subtasks
      const subs = Array.isArray(m.subtasks) ? m.subtasks : [];
      wrap.appendChild(el('div', { class: 'section-title', text: '서브태스크 (' + subs.filter(s => s.done).length + '/' + subs.length + ')' }));
      for (const s of subs) {
        const cb = el('input', { type: 'checkbox' });
        cb.checked = Boolean(s.done);
        cb.addEventListener('change', async () => {
          try {
            await api('/api/subtasks', {
              method: 'POST',
              body: JSON.stringify({ milestoneId: m.id, action: 'toggle', subtaskId: s.id, done: cb.checked })
            });
            await loadProjectData();
          } catch (err) {
            showToast('변경 실패: ' + err.message);
          }
        });
        wrap.appendChild(
          el('div', { class: 'subtask-row' }, [
            cb,
            el('span', { class: 'subtask-title' + (s.done ? ' done' : ''), text: s.title }),
            el('button', {
              class: 'btn btn-ghost btn-sm',
              type: 'button',
              text: '삭제',
              onclick: async () => {
                try {
                  await api('/api/subtasks', {
                    method: 'POST',
                    body: JSON.stringify({ milestoneId: m.id, action: 'delete', subtaskId: s.id })
                  });
                  await loadProjectData();
                } catch (err) {
                  showToast('삭제 실패: ' + err.message);
                }
              }
            })
          ])
        );
      }
      const subInput = el('input', { class: 'input', type: 'text', placeholder: '새 서브태스크 입력', style: 'flex:1;' });
      const addSub = async () => {
        const title = subInput.value.trim();
        if (!title) return;
        try {
          await api('/api/subtasks', {
            method: 'POST',
            body: JSON.stringify({ milestoneId: m.id, action: 'add', title })
          });
          subInput.value = '';
          await loadProjectData();
          showToast('서브태스크를 추가했습니다.');
        } catch (err) {
          showToast('추가 실패: ' + err.message);
        }
      };
      subInput.addEventListener('keydown', e => { if (e.key === 'Enter') addSub(); });
      wrap.appendChild(
        el('div', { class: 'row', style: 'margin-top:8px;' }, [
          subInput,
          el('button', { class: 'btn btn-primary btn-sm', type: 'button', text: '추가', onclick: addSub })
        ])
      );

      // Blockers
      const blockers = Array.isArray(m.blockers) ? m.blockers : [];
      wrap.appendChild(el('div', { class: 'section-title', text: '블로커 (' + blockers.filter(b => !b.resolved).length + '건 미해결)' }));
      for (const b of blockers) {
        wrap.appendChild(
          el('div', { class: 'blocker-item' + (b.resolved ? ' resolved' : '') }, [
            el('div', { class: 'row-between', style: 'margin-bottom:4px;' }, [
              el('span', { style: 'font-size:12px;font-weight:700;', text: (b.tag || '블로커') + ' · ' + (b.author || '') + (b.mention ? ' → @' + b.mention : '') }),
              b.resolved
                ? el('span', { class: 'badge', text: '해결됨' })
                : el('button', {
                    class: 'btn btn-ghost btn-sm',
                    type: 'button',
                    text: '해결',
                    onclick: async () => {
                      try {
                        await api('/api/blockers', {
                          method: 'POST',
                          body: JSON.stringify({ milestoneId: m.id, action: 'resolve', blockerId: b.id })
                        });
                        await loadProjectData();
                        showToast('블로커를 해결 처리했습니다.');
                      } catch (err) {
                        showToast('처리 실패: ' + err.message);
                      }
                    }
                  })
            ]),
            el('div', { style: 'font-size:13px;white-space:pre-wrap;', text: b.message || '' })
          ])
        );
      }
      const blockerInput = el('input', { class: 'input', type: 'text', placeholder: '블로커 내용 입력', style: 'flex:1;' });
      const addBlocker = async () => {
        const message = blockerInput.value.trim();
        if (!message) return;
        try {
          await api('/api/blockers', {
            method: 'POST',
            body: JSON.stringify({
              milestoneId: m.id,
              action: 'add',
              message,
              author: state.userName || undefined
            })
          });
          blockerInput.value = '';
          await loadProjectData();
          showToast('블로커를 등록했습니다.');
        } catch (err) {
          showToast('등록 실패: ' + err.message);
        }
      };
      blockerInput.addEventListener('keydown', e => { if (e.key === 'Enter') addBlocker(); });
      wrap.appendChild(
        el('div', { class: 'row', style: 'margin-top:8px;' }, [
          blockerInput,
          el('button', { class: 'btn btn-danger-soft btn-sm', type: 'button', text: '등록', onclick: addBlocker })
        ])
      );

      openSheet(m.id + ' · ' + m.title, wrap);
    }

    function buildEditForm(m) {
      const form = el('div');
      const titleInput = el('input', { class: 'input', type: 'text', value: m.title || '' });
      const ownerInput = el('input', {
        class: 'input',
        type: 'text',
        value: getOwners(m).filter(o => o !== '미지정').join(', '),
        placeholder: '쉼표로 구분 (예: 김철수, 이영희)'
      });
      const startInput = el('input', { class: 'input', type: 'date', value: m.startDate || todayIso() });
      const endInput = el('input', { class: 'input', type: 'date', value: m.endDate || m.startDate || todayIso() });
      const phaseSel = el('select', { class: 'select' }, [
        el('option', { value: '', text: '미지정' }),
        el('option', { value: 'prototype', text: '프로토타입' }),
        el('option', { value: 'alpha', text: '알파' }),
        el('option', { value: 'beta', text: '베타' }),
        el('option', { value: 'release', text: '릴리즈' })
      ]);
      phaseSel.value = m.phase || '';

      const stageSel = el('select', { class: 'select' }, STAGES.map(st => el('option', { value: st, text: STAGE_LABELS[st] })));
      stageSel.value = effectiveStage(m);

      const statusSel = el('select', { class: 'select' }, STATUSES.map(st => el('option', { value: st, text: STATUS_LABELS[st] })));
      statusSel.value = m.status || 'on_track';

      const diamondCb = el('input', { type: 'checkbox' });
      diamondCb.checked = Boolean(m.isDiamond);
      const syncDiamond = () => { endInput.disabled = diamondCb.checked; };
      diamondCb.addEventListener('change', syncDiamond);
      syncDiamond();

      const briefingInput = el('textarea', { class: 'textarea', placeholder: '브리핑 / 메모' });
      briefingInput.value = m.briefing || '';

      form.appendChild(el('div', { class: 'field' }, [el('label', { text: '제목' }), titleInput]));
      form.appendChild(el('div', { class: 'grid-2' }, [
        el('div', { class: 'field' }, [el('label', { text: '담당자' }), ownerInput]),
        el('div', { class: 'field' }, [el('label', { text: '개발 단계' }), phaseSel])
      ]));
      form.appendChild(el('div', { class: 'grid-2' }, [
        el('div', { class: 'field' }, [el('label', { text: '작업 단계' }), stageSel]),
        el('div', { class: 'field' }, [el('label', { text: '일정 상태' }), statusSel])
      ]));
      form.appendChild(el('div', { class: 'grid-2' }, [
        el('div', { class: 'field' }, [el('label', { text: '시작일' }), startInput]),
        el('div', { class: 'field' }, [el('label', { text: '종료일' }), endInput])
      ]));
      form.appendChild(el('label', { class: 'check-row', style: 'margin-top:0;' }, [diamondCb, el('span', { text: '단일 시점 마일스톤 (◆)' })]));
      form.appendChild(el('div', { class: 'field' }, [el('label', { text: '메모 / 브리핑' }), briefingInput]));

      const saveBtn = el('button', {
        class: 'btn btn-primary btn-block',
        type: 'button',
        text: '변경 저장',
        onclick: async () => {
          const title = titleInput.value.trim();
          if (!title) { showToast('제목을 입력하세요.'); return; }
          saveBtn.disabled = true;
          try {
            const parsedOwners = parseOwnersInput(ownerInput.value);
            const patch = {
              title,
              owner: parsedOwners.owner,
              owners: parsedOwners.owners,
              phase: phaseSel.value || null,
              stage: stageSel.value,
              status: statusSel.value,
              startDate: startInput.value,
              endDate: diamondCb.checked ? startInput.value : endInput.value,
              isDiamond: diamondCb.checked,
              briefing: briefingInput.value,
              autoCascade: true
            };
            state.editMode = false;
            await patchMilestone(m.id, patch, '마일스톤을 저장했습니다.');
          } catch (err) {
            showToast('저장 실패: ' + err.message);
          } finally {
            saveBtn.disabled = false;
          }
        }
      });

      const delBtn = el('button', {
        class: 'btn btn-danger-soft btn-block',
        type: 'button',
        style: 'margin-top:10px;',
        text: '이 마일스톤 삭제',
        onclick: async () => {
          if (!confirm(m.id + ' (' + m.title + ')을(를) 삭제할까요?')) return;
          try {
            await api('/api/milestones/' + encodeURIComponent(m.id), { method: 'DELETE' });
            closeSheet();
            await loadProjectData();
            showToast('마일스톤을 삭제했습니다.');
          } catch (err) {
            showToast('삭제 실패: ' + err.message);
          }
        }
      });

      form.appendChild(saveBtn);
      form.appendChild(delBtn);
      return form;
    }

    /* Create Milestone Sheet */
    function openCreateSheet() {
      const form = el('div');
      const titleInput = el('input', { class: 'input', type: 'text', placeholder: '예: 로그인 API 연동' });
      const ownerInput = el('input', {
        class: 'input',
        type: 'text',
        value: state.userName || '',
        placeholder: '담당자 (쉼표로 복수 입력)'
      });
      const startInput = el('input', { class: 'input', type: 'date', value: todayIso() });
      const endInput = el('input', { class: 'input', type: 'date', value: addDaysIso(todayIso(), 3) });
      const phaseSel = el('select', { class: 'select' }, [
        el('option', { value: '', text: '미지정 (M)' }),
        el('option', { value: 'prototype', text: '프로토타입 (P)' }),
        el('option', { value: 'alpha', text: '알파 (A)' }),
        el('option', { value: 'beta', text: '베타 (B)' }),
        el('option', { value: 'release', text: '릴리즈 (R)' })
      ]);
      const stageSel = el('select', { class: 'select' }, STAGES.map(st => el('option', { value: st, text: STAGE_LABELS[st] })));
      const diamondCb = el('input', { type: 'checkbox' });
      diamondCb.addEventListener('change', () => { endInput.disabled = diamondCb.checked; });
      const briefingInput = el('textarea', { class: 'textarea', placeholder: '설명 또는 메모 (선택)' });

      form.appendChild(el('div', { class: 'field' }, [el('label', { text: '제목 *' }), titleInput]));
      form.appendChild(el('div', { class: 'grid-2' }, [
        el('div', { class: 'field' }, [el('label', { text: '담당자' }), ownerInput]),
        el('div', { class: 'field' }, [el('label', { text: '개발 단계' }), phaseSel])
      ]));
      form.appendChild(el('div', { class: 'field' }, [el('label', { text: '작업 단계' }), stageSel]));
      form.appendChild(el('div', { class: 'grid-2' }, [
        el('div', { class: 'field' }, [el('label', { text: '시작일' }), startInput]),
        el('div', { class: 'field' }, [el('label', { text: '종료일' }), endInput])
      ]));
      form.appendChild(el('label', { class: 'check-row', style: 'margin-top:0;' }, [diamondCb, el('span', { text: '단일 시점 마일스톤 (◆)' })]));
      form.appendChild(el('div', { class: 'field' }, [el('label', { text: '메모 / 브리핑' }), briefingInput]));

      const createBtn = el('button', {
        class: 'btn btn-primary btn-block',
        type: 'button',
        text: '마일스톤 추가',
        onclick: async () => {
          const title = titleInput.value.trim();
          if (!title) { showToast('제목을 입력하세요.'); return; }
          createBtn.disabled = true;
          try {
            const parsedOwners = parseOwnersInput(ownerInput.value, state.userName);
            const payload = {
              title,
              owner: parsedOwners.owner,
              ...(parsedOwners.owners.length > 0 ? { owners: parsedOwners.owners } : {}),
              startDate: startInput.value,
              endDate: diamondCb.checked ? startInput.value : endInput.value,
              isDiamond: diamondCb.checked,
              stage: stageSel.value,
              briefing: briefingInput.value
            };
            if (phaseSel.value) payload.phase = phaseSel.value;
            await api('/api/milestones', { method: 'POST', body: JSON.stringify(payload) });
            closeSheet();
            await loadProjectData();
            showToast('새 마일스톤을 추가했습니다.');
          } catch (err) {
            showToast('추가 실패: ' + err.message);
          } finally {
            createBtn.disabled = false;
          }
        }
      });
      form.appendChild(createBtn);
      openSheet('새 마일스톤 추가', form);
      setTimeout(() => titleInput.focus(), 60);
    }

    /* Event Bindings */
    $('userNameInput').value = state.userName;
    $('loginBtn').addEventListener('click', () => signIn($('tokenInput').value, $('rememberCheck').checked, $('userNameInput').value));
    $('tokenInput').addEventListener('keydown', e => { if (e.key === 'Enter') signIn($('tokenInput').value, $('rememberCheck').checked, $('userNameInput').value); });
    $('logoutBtn').addEventListener('click', signOut);
    $('backHubBtn').addEventListener('click', showHub);
    $('refreshBtn').addEventListener('click', refreshCurrentView);
    $('fabAddBtn').addEventListener('click', openCreateSheet);
    $('sheetCloseBtn').addEventListener('click', closeSheet);
    $('sheetBackdrop').addEventListener('click', e => { if (e.target === $('sheetBackdrop')) closeSheet(); });

    $('tabGantt').addEventListener('click', () => { state.tab = 'gantt'; renderProject(); });
    $('tabKanban').addEventListener('click', () => { state.tab = 'kanban'; renderProject(); });
    $('tabList').addEventListener('click', () => { state.tab = 'list'; renderProject(); });
    $('searchInput').addEventListener('input', e => { state.search = e.target.value; renderProject(); });
    $('ownerFilter').addEventListener('change', e => { state.ownerFilter = e.target.value; renderProject(); });

    if (state.token) {
      signIn(state.token, Boolean(localStorage.getItem(TOKEN_KEY)), state.userName);
    }
  </script>
</body>
</html>`;

export function renderMobileAppResponse() {
  return new Response(MOBILE_HTML, {
    status: 200,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
      'Content-Security-Policy':
        "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src 'self' data:; manifest-src 'self'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'"
    }
  });
}

export function renderManifestResponse() {
  return new Response(MANIFEST_JSON, {
    status: 200,
    headers: {
      'Content-Type': 'application/manifest+json; charset=utf-8',
      'Cache-Control': 'public, max-age=3600',
      'X-Content-Type-Options': 'nosniff'
    }
  });
}

export function renderIconResponse() {
  return new Response(ICON_SVG, {
    status: 200,
    headers: {
      'Content-Type': 'image/svg+xml; charset=utf-8',
      'Cache-Control': 'public, max-age=86400',
      'X-Content-Type-Options': 'nosniff'
    }
  });
}
