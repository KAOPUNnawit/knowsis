// Draws the share image, the home-screen icon and the 32 px tab icon into apps/web/public from share.html, with the
// mark taken from favicon.svg. Run: pnpm build:brand (needs Playwright's Chromium, and the network for the fonts).
// It also writes built-from.txt, which brand.spec.ts reads to tell when the pictures are older than the mark.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const { chromium } = createRequire(new URL('../../apps/web/package.json', import.meta.url))('@playwright/test');
const out = new URL('../../apps/web/public/', import.meta.url);
const text = (url) => readFileSync(url, 'utf8').replaceAll('\r\n', '\n');
const favicon = text(new URL('favicon.svg', out));
// Every shape in the file, as apps/web/src/mark.ts reads it for the sidebar.
const mark = {
  viewBox: /viewBox="([^"]+)"/.exec(favicon)[1],
  shapes: favicon.slice(favicon.indexOf('</style>') + '</style>'.length, favicon.lastIndexOf('</svg>')).trim(),
};
if (!mark.shapes) throw new Error('favicon.svg has no shape after its style block.');

const browser = await chromium.launch();
// [file, share.html's mode, the page's size, the picture's scale]
for (const [file, query, width, height, scale] of [['og.png', '', 1200, 630, 1], ['apple-touch-icon.png', '?touch', 180, 180, 1], ['favicon-32.png', '?touch', 180, 180, 32 / 180]]) {
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: scale });
  await page.goto(new URL('share.html', import.meta.url).href + query);
  const missing = await page.evaluate(async ({ viewBox, shapes }) => {
    for (const svg of document.querySelectorAll('.mark')) {
      svg.setAttribute('viewBox', viewBox);
      svg.innerHTML = shapes;
    }
    // load() resolves with the faces it found. check() is no use here: it is true for a family the page never got.
    const fonts = ['600 40px "Bai Jamjuree"', '400 27px "IBM Plex Sans"', '500 20px "IBM Plex Mono"'];
    const faces = await Promise.all(fonts.map((font) => document.fonts.load(font)));
    return fonts.filter((_, i) => !faces[i].length);
  }, mark);
  // Without its fonts the share image is drawn in a fallback face; the icons hold no text.
  if (!query && missing.length) throw new Error(`These fonts did not load, so og.png was not drawn: ${missing.join(', ')}. Is the network up?`);
  const png = await page.screenshot({ type: 'png' });
  writeFileSync(new URL(file, out), png);
  console.log(`${file}: ${Math.round(width * scale)} x ${Math.round(height * scale)}, ${Math.round(png.length / 1024)} KB`);
  await page.close();
}
await browser.close();
const from = createHash('sha256').update(favicon).update(text(new URL('share.html', import.meta.url))).digest('hex');
writeFileSync(new URL('built-from.txt', import.meta.url), `${from}\n`);
