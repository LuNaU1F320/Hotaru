import fs from 'node:fs';
import path from 'node:path';

/**
 * Node mirror of src/services/planDocs.ts `summarizePlanMarkdown` and src/integrations/briefingFormatter.ts `deterministicHash`.
 * Must stay byte-compatible with the app: a hash mismatch makes the app treat the linked plan as changed.
 * Verified by src/services/__tests__/planDocsMcp.test.ts.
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

/**
 * Builds a PlanDocLink from a repository file, the same shape the app writes in planDocs.
 * `repoRoot` is an absolute folder; `relativePath` is repo-relative with forward slashes.
 */
export function buildPlanDocLinkFromFile({ repoRoot, relativePath, shareBody = false, author = 'AI Agent' }) {
  const normalizedPath = String(relativePath || '').replace(/\\/g, '/').replace(/^\/+/, '');
  if (!normalizedPath) throw new Error('path가 비어 있습니다. 저장소 기준 상대 경로(예: "docs/plan.md")를 지정하세요.');
  if (!/\.md$/i.test(normalizedPath)) throw new Error(`마크다운 파일(.md)만 연결할 수 있습니다: ${normalizedPath}`);
  if (normalizedPath.split('/').includes('..')) throw new Error('path에 ".."를 사용할 수 없습니다.');
  if (!repoRoot) {
    throw new Error('repoRoot(저장소 절대 경로)가 필요합니다. 인자로 넘기거나 HORIZON_REPO_ROOT 환경변수를 설정하세요.');
  }

  const absolute = path.resolve(repoRoot, normalizedPath);
  const rootAbs = path.resolve(repoRoot);
  if (!absolute.startsWith(rootAbs + path.sep)) {
    throw new Error(`경로가 저장소 밖을 가리킵니다: ${normalizedPath}`);
  }
  if (!fs.existsSync(absolute)) {
    throw new Error(`파일을 찾을 수 없습니다: ${absolute}`);
  }

  const content = fs.readFileSync(absolute, 'utf8');
  const stat = fs.statSync(absolute);
  const summary = summarizePlanMarkdown(content);
  const now = new Date().toISOString();
  return {
    path: normalizedPath,
    shareBody: Boolean(shareBody),
    ...(summary.title ? { title: summary.title } : {}),
    checkedCount: summary.checkedCount,
    totalCount: summary.totalCount,
    contentHash: summary.contentHash,
    sourceModifiedMs: Math.round(stat.mtimeMs),
    refreshedBy: author,
    refreshedAt: now
  };
}
