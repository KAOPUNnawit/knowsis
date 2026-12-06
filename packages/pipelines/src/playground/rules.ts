import { LIBRARIES, type CoderReply, type Workspace, applyReply, libraryPath } from './workspace.ts';

/** A script element, or a comment, which holds none: a match with no attributes group is a comment. */
export const SCRIPT = /<!--[\s\S]*?-->|<script\b([^>]*)>([\s\S]*?)<\/script>/gi;
export const LINK = /<link\b([^>]*)>/gi;
const IMPORT = /\b(?:import|export)\b[^'"`;]*?\bfrom\s*['"]([^'"]+)['"]|\bimport\s*['"]([^'"]+)['"]|\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g;
const PATH = /^(?:index\.html|(?:[\w-]+\/){0,2}[\w-]+(?:\.[\w-]+)*\.(?:css|js|svg))$/;
const NETWORK = /^(?:[a-z][a-z0-9+.-]*:)?\/\//i;

export function attr(attrs: string, name: string): string | undefined {
  const match = new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i').exec(attrs);
  return match?.[1] ?? match?.[2] ?? match?.[3];
}

/** The workspace path a src or href names. */
export const local = (ref: string) => ref.replace(/^\.?\//, '');

function importProblems(path: string, code: string, libraries: Set<string>): string[] {
  const problems: string[] = [];
  for (const match of code.matchAll(IMPORT)) {
    const spec = match[1] ?? match[2] ?? match[3]!;
    if (libraries.has(spec)) continue;
    if (LIBRARIES.some((name) => name === spec)) problems.push(`${path} imports "${spec}", which the workspace does not have yet. Add "${spec}" to libraries.`);
    else if (/^[\w@-]+$/.test(spec)) problems.push(`${path} imports "${spec}", which is not a library you can use. Available: ${LIBRARIES.join(', ')}.`);
    else problems.push(`${path} imports "${spec}". The site's own files cannot import each other: load them with <script> tags and share globals.`);
  }
  return problems;
}

/**
 * The rules code can check on a reply. Each broken rule is a sentence the coder can act on; empty means the reply may be applied.
 * Paths are checked first, because a path outside the rules must never reach the workspace.
 */
export function checkReply(ws: Workspace, reply: CoderReply): string[] {
  const badPaths = reply.write.filter(({ path }) => !PATH.test(path) || path.startsWith('vendor/'));
  if (badPaths.length) {
    return badPaths.map(({ path }) => `"${path}" is not a path you may write. Use index.html, or .css, .js and .svg files in at most two folders; vendor/ is reserved.`);
  }
  const { files } = applyReply(ws, reply);
  const libraries = new Set<string>([...LIBRARIES.filter((name) => libraryPath(name) in files), ...reply.libraries]);
  const problems: string[] = [];
  const html = files['index.html'];
  if (html === undefined) problems.push('The site needs an index.html.');
  for (const [path, text] of Object.entries(files)) {
    if (path.endsWith('.js') && !path.startsWith('vendor/')) problems.push(...importProblems(path, text, libraries));
  }
  const loads = (tag: string, ref: string | undefined) => {
    if (ref === undefined || ref.startsWith('data:')) return;
    if (NETWORK.test(ref)) problems.push(`index.html: <${tag}> loads ${ref}. The preview has no network, so nothing may load from a URL.`);
    else if (!(local(ref) in files)) problems.push(`index.html: <${tag}> loads ${ref}, which the site does not have. Write that file or remove the tag.`);
  };
  for (const [, attrs = '', code = ''] of (html ?? '').matchAll(SCRIPT)) {
    if (/(?:^|\s)(?:defer|async)(?:\s|=|$)/i.test(attrs)) problems.push('index.html: put <script> tags at the end of <body> without defer or async.');
    const src = attr(attrs, 'src');
    loads('script', src);
    if (src === undefined) problems.push(...importProblems('index.html (inline script)', code, libraries));
  }
  for (const [, attrs = ''] of (html ?? '').matchAll(LINK)) loads('link', attr(attrs, 'href'));
  return problems;
}
