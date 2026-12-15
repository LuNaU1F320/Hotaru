/**
 * Pure (non-FS) plan-doc helpers for Cloudflare Workers.
 * Byte-compatible with mcp/plan-doc.mjs and src/services/planDocs.ts.
 */
export function deterministicHash(input) {
  let h1 = 0x811c9dc5;
  let h2 = 0x811c9dc5 ^ 0x9e3779b9;
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch + i;
    h2 = Math.imul(h2, 0x01000193);
  }
  return (h1 >>> 0).toString(16).padStart(8, '0') + (h2 >>> 0).toString(16).padStart(8, '0');
}

export function summarizePlanMarkdown(body) {
  const normalized = body.replace(/\r\n/g, '\n');
  const title = normalized.match(/^#\s+(.+?)\s*#*\s*$/m)?.[1];
  const checkboxes = normalized.match(/^\s*[-*+]\s+\[[ xX]\]/gm) || [];
  const checkedCount = checkboxes.filter(c => /\[[xX]\]$/.test(c)).length;
  return {
    title,
    checkedCount,
    totalCount: checkboxes.length,
    contentHash: deterministicHash(normalized)
  };
}

/** Builds a PlanDocLink + optional snapshot from inline markdown content (for remote Workers without local FS). */
export function buildPlanDocFromInlineBody({ relativePath, body, shareBody = false, author = 'AI Agent' }) {
  const normalizedPath = String(relativePath || '').replace(/\\/g, '/');
  if (!normalizedPath) throw new Error('path가 비어 있습니다. 저장소 기준 상대 경로(예: "docs/plan.md")를 지정하세요.');
  if (!/\.(md|markdown)$/i.test(normalizedPath)) throw new Error(`마크다운 파일만 연결할 수 있습니다: ${normalizedPath}`);
  if (normalizedPath.split('/').some(part => !part || part === '.' || part === '..')) {
    throw new Error('path에 빈 경로, "." 또는 ".."를 사용할 수 없습니다.');
  }
  if (normalizedPath.startsWith('/') || /^[A-Za-z]:/.test(normalizedPath)) {
    throw new Error('path는 저장소 기준 상대 경로여야 합니다.');
  }
  if (typeof body !== 'string') {
    throw new Error('Cloudflare 서버에서는 로컬 파일시스템에 접근할 수 없습니다. 마크다운 본문(body)을 함께 전달하거나 이 PC의 내장 서버 MCP를 사용하세요.');
  }
  if (body.length > 200_000) throw new Error('공유 본문은 200,000자 이하여야 합니다.');

  const summary = summarizePlanMarkdown(body);
  const now = new Date().toISOString();
  const nowMs = Date.now();
  const link = {
    path: normalizedPath,
    shareBody: Boolean(shareBody),
    ...(summary.title ? { title: summary.title } : {}),
    checkedCount: summary.checkedCount,
    totalCount: summary.totalCount,
    contentHash: summary.contentHash,
    sourceModifiedMs: nowMs,
    refreshedBy: author,
    refreshedAt: now
  };
  const snapshot = shareBody
    ? {
        path: normalizedPath,
        body,
        contentHash: summary.contentHash,
        sourceModifiedMs: nowMs,
        publishedBy: author,
        publishedAt: now
      }
    : null;
  return { link, snapshot };
}
