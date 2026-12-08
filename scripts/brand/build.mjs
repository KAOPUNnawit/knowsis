// Draws the share image and the home-screen icon into apps/web/public from share.html, with the mark taken from favicon.svg.
// Run: pnpm build:brand (needs Playwright's Chromium, and the network for the fonts).
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const { chromium } = createRequire(new URL('../../apps/web/package.json', import.meta.url))('@playwright/test');
const out = new URL('../../apps/web/public/', import.meta.url);
const favicon = readFileSync(new URL('favicon.svg', out), 'utf8');
const mark = { viewBox: /viewBox="([^"]+)"/.exec(favicon)[1], d: /<path d="([^"]+)"/.exec(favicon)[1] };

const browser = await chromium.launch();
for (const [file, query, width, height] of [['og.png', '', 1200, 630], ['apple-touch-icon.png', '?touch', 180, 180]]) {
  const page = await browser.newPage({ viewport: { width, height } });
  await page.goto(new URL('share.html', import.meta.url).href + query);
  await page.evaluate(async ({ viewBox, d }) => {
    for (const svg of document.querySelectorAll('.mark')) {
      svg.setAttribute('viewBox', viewBox);
      svg.innerHTML = `<path d="${d}" />`;
    }
    await document.fonts.ready;
  }, mark);
  const png = await page.screenshot({ type: 'png' });
  writeFileSync(new URL(file, out), png);
  console.log(`${file}: ${width} x ${height}, ${Math.round(png.length / 1024)} KB`);
  await page.close();
}
await browser.close();
