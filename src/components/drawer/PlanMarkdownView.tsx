import React from 'react';
import ReactMarkdown, { Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { openExternalUrl } from '../../utils/externalLink';

// Raw HTML in documents is not rendered (react-markdown default), since bodies can come from teammates.
const markdownComponents: Components = {
  a: ({ href, children }) =>
    href && /^https?:\/\//i.test(href) ? (
      <a
        href={href}
        onClick={e => {
          e.preventDefault();
          void openExternalUrl(href);
        }}
      >
        {children}
      </a>
    ) : (
      <span className="plan-markdown-link-local" title={href}>
        {children}
      </span>
    ),
  // The app CSP blocks external and repository-relative images, so show their alt text instead.
  img: ({ alt, src }) => (
    <span className="plan-markdown-image" title={typeof src === 'string' ? src : undefined}>
      {alt || '이미지'}
    </span>
  )
};

export const PlanMarkdownView: React.FC<{ body: string }> = ({ body }) => (
  <div className="plan-markdown">
    <ReactMarkdown remarkPlugins={[remarkGfm]} components={markdownComponents}>
      {body}
    </ReactMarkdown>
  </div>
);
