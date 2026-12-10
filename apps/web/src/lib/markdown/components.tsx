import type { Components } from 'react-markdown';
import { safeUrl } from './plugins';

/**
 * Element overrides shared by the server renderer and the live (streaming) preview. Raw HTML is never
 * rendered (react-markdown's default). Images are replaced by their description, because generated
 * lessons must not load remote content; links open in a new tab and only to http(s).
 */
export const markdownComponents: Components = {
  a({ href, children }) {
    const url = href ? safeUrl(href) : null;
    if (!url) return <span>{children}</span>;
    return (
      <a href={url} target="_blank" rel="noopener noreferrer nofollow">
        {children}
      </a>
    );
  },
  img({ alt }) {
    return alt ? <span className="lm-image-alt">[{alt}]</span> : null;
  },
  table({ children }) {
    return (
      <div className="lm-table-wrap" tabIndex={0} role="region" aria-label="Table">
        <table>{children}</table>
      </div>
    );
  },
  h1({ children, id }) {
    // The page already has the lesson title as its h1.
    return <h2 id={id}>{children}</h2>;
  },
};
