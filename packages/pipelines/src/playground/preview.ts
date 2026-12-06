import { z } from 'zod';
import { LINK, SCRIPT, attr, local } from './rules.ts';
import { libraryImports } from './workspace.ts';

/**
 * What the preview may load: its own inline code and data: images, nothing from the network. No directive stops the frame
 * navigating itself to a remote page (a link, location, meta refresh), so the site's own files and what the person types into it
 * can leave that way. The app's keys and storage stay out of reach because the frame's sandbox allows scripts only.
 */
export const PREVIEW_CSP = [
  "default-src 'none'",
  "script-src 'unsafe-inline' data:",
  "style-src 'unsafe-inline'",
  'img-src data:',
  'font-src data:',
  'media-src data:',
  "connect-src 'none'",
  "form-action 'none'",
  "base-uri 'none'",
].join('; ');

/**
 * Runs first in the preview and posts what the site reports to the app: errors, unhandled rejections, console.error and blocked loads.
 * Each message carries the app's key, which a page the frame navigates to cannot know.
 */
const bridge = (key: string) => `(() => {
  let sent = 0;
  const send = (m) => { if (sent++ < 50) parent.postMessage({ knowsis: 'preview-error', key: ${JSON.stringify(key)}, message: String(m).slice(0, 500) }, '*'); };
  const show = (a) => { try { return a instanceof Error ? a.message : typeof a === 'string' ? a : JSON.stringify(a); } catch { return String(a); } };
  addEventListener('error', (e) => send(e.target && e.target !== window ? 'Failed to load ' + (e.target.src || e.target.href || e.target.tagName) : e.message), true);
  addEventListener('unhandledrejection', (e) => send('Unhandled promise rejection: ' + show(e.reason)));
  addEventListener('securitypolicyviolation', (e) => send('Blocked by the sandbox: ' + (e.blockedURI || e.violatedDirective) + ' (' + e.violatedDirective + ')'));
  const log = console.error;
  console.error = (...args) => { send(args.map(show).join(' ')); log.apply(console, args); };
})();`;

const Bridged = z.object({ knowsis: z.literal('preview-error'), key: z.string(), message: z.string() });

/** The error text in a message from the preview document built with this key, or undefined when the message is anything else. */
export function previewError(data: unknown, key: string): string | undefined {
  const bridged = Bridged.safeParse(data).data;
  return bridged?.key === key ? bridged.message : undefined;
}

function dataUrl(type: string, text: string): string {
  return `data:${type};base64,${btoa(Array.from(new TextEncoder().encode(text), (byte) => String.fromCharCode(byte)).join(''))}`;
}

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** A stylesheet's url()s, written from the site's root: the browser resolves them against the stylesheet's folder, which inlining loses. */
const rootUrls = (css: string, path: string) =>
  css.replace(/url\(\s*(["']?)([\w.-][\w./-]*)\1\s*\)/gi, (_, quote: string, ref: string) => `url(${quote}${new URL(ref, `http://site/${path}`).pathname.slice(1)}${quote})`);

/**
 * The preview's document, built from the workspace files: styles inlined, scripts and svg files as data: URLs,
 * a Content-Security-Policy first, the bridge, and an import map that points each vendored library's bare name at its own copy.
 */
export function previewDoc(files: Record<string, string>, key: string): string {
  const images = Object.entries(files).filter(([path]) => path.endsWith('.svg')).map(([path, svg]) => ({
    at: new RegExp(`(["'(])(?:\\./)?${escapeRegExp(path)}(?=["')])`, 'g'),
    url: dataUrl('image/svg+xml', svg),
  }));
  const withImages = (text: string) => images.reduce((t, { at, url }) => t.replace(at, (_, open: string) => open + url), text);
  const doc = withImages((files['index.html'] ?? '')
    .replace(LINK, (tag, attrs: string) => {
      const path = local(attr(attrs, 'href') ?? '');
      const css = /stylesheet/i.test(attr(attrs, 'rel') ?? '') ? files[path] : undefined;
      return css === undefined ? tag : `<style>${rootUrls(css, path).replace(/<\/(style)/gi, '<\\/$1')}</style>`;
    })
    .replace(SCRIPT, (tag, attrs: string | undefined, code: string) => {
      if (attrs === undefined) return tag;
      const src = attr(attrs, 'src');
      const js = src !== undefined ? files[local(src)] : /^(?:module|(?:text|application)\/javascript)?$/i.test(attr(attrs, 'type') ?? '') ? code : undefined;
      if (js === undefined) return tag;
      // WebKit hides an inline script's errors in a sandboxed frame ("Script error.") and shows those of a data: URL.
      return `<script${attrs.replace(/(?:^|\s)src\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/i, '')} src="${dataUrl('text/javascript;charset=utf-8', withImages(js))}"></script>`;
    }));
  const imports = libraryImports(files, (_, text) => dataUrl('text/javascript', text));
  const head = `<meta http-equiv="Content-Security-Policy" content="${PREVIEW_CSP}"><script>${bridge(key)}</script><script type="importmap">${JSON.stringify({ imports })}</script>`;
  // Before all of the site's markup, so nothing it writes can run first or swallow the policy. The parser folds the site's own head into this one.
  return `<!doctype html><head>${head}</head>${doc}`;
}
