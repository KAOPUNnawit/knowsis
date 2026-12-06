import { libraryImports } from './workspace.ts';

/**
 * The files of the published site: the workspace's own, with index.html given a head first, as in the preview, that holds an import map
 * pointing each vendored library's bare name at its own vendor/ file. The site loads its files from its own address, so it needs no
 * bridge and no Content-Security-Policy. The charset keeps a plain static server, which sends none, from garbling Thai or accents.
 * An empty .nojekyll stops GitHub Pages from running Jekyll, which would drop the site's files whose names start with "_".
 */
export function siteFiles(files: Record<string, string>): Record<string, string> {
  const html = files['index.html'];
  if (html === undefined) return files;
  const imports = libraryImports(files, (path) => `./${path}`);
  const map = Object.keys(imports).length ? `<script type="importmap">${JSON.stringify({ imports })}</script>` : '';
  // The parser folds the site's own head into this one, so the map comes before any script the site loads.
  return { ...files, '.nojekyll': '', 'index.html': `<!doctype html><head><meta charset="utf-8">${map}</head>${html.replace(/^\s*<!doctype[^>]*>/i, '')}` };
}
