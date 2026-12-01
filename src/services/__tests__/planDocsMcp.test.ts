import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { summarizePlanMarkdown } from '../planDocs';
// @ts-expect-error - plain Node module shared with the MCP server
import { summarizePlanMarkdown as summarizeNode, buildPlanDocLinkFromFile, buildPlanDocSnapshot } from '../../../mcp/plan-doc.mjs';

const PLAN = '# 기획 확정\n\n- [x] 요구사항 정리\n- [ ] 일정 확정\n* [X] 담당자 지정\n  - [ ] 하위\n';

describe('MCP plan-doc parity with app', () => {
  it('produces the same title, counts and hash as the app summarizer', () => {
    const app = summarizePlanMarkdown(PLAN);
    const node = summarizeNode(PLAN);
    expect(node).toEqual(app);
    expect(summarizeNode(PLAN.replace(/\n/g, '\r\n'))).toEqual(app);
  });

  it('builds a link from a repository file with repo-relative path', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hotaru-plan-'));
    try {
      fs.mkdirSync(path.join(root, 'docs'));
      fs.writeFileSync(path.join(root, 'docs', 'plan.md'), PLAN, 'utf8');
      const link = buildPlanDocLinkFromFile({ repoRoot: root, relativePath: 'docs/plan.md' });
      expect(link).toMatchObject({ path: 'docs/plan.md', shareBody: false, title: '기획 확정', checkedCount: 2, totalCount: 4 });
      expect(link.contentHash).toBe(summarizePlanMarkdown(PLAN).contentHash);
      expect(buildPlanDocSnapshot(link, root)).toMatchObject({ path: 'docs/plan.md', body: PLAN, contentHash: link.contentHash });
      expect(() => buildPlanDocLinkFromFile({ repoRoot: root, relativePath: '../x.md' })).toThrow();
      expect(() => buildPlanDocLinkFromFile({ repoRoot: root, relativePath: '/docs/plan.md' })).toThrow();
      fs.writeFileSync(path.join(root, 'docs', 'plan.md'), 'changed', 'utf8');
      expect(() => buildPlanDocSnapshot(link, root)).toThrow();
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
});
