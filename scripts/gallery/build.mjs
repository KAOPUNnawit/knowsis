// Draws a thumbnail of every example in data/gallery.json into apps/web/public/gallery, from the live site.
// Run: pnpm build:gallery (needs Playwright's Chromium, and the network). One id as an argument redraws that one.
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const { chromium } = createRequire(new URL('../../apps/web/package.json', import.meta.url))('@playwright/test');
const { examples } = JSON.parse(readFileSync(new URL('../../data/gallery.json', import.meta.url), 'utf8'));
const out = new URL('../../apps/web/public/gallery/', import.meta.url);
const only = process.argv[2];

const browser = await chromium.launch();
// A 960 x 600 window drawn at two thirds: a 640 x 400 picture, twice the width of a card.
const context = await browser.newContext({ viewport: { width: 960, height: 600 }, deviceScaleFactor: 2 / 3, reducedMotion: 'reduce' });
for (const example of examples.filter((e) => !only || e.id === only)) {
  const page = await context.newPage();
  await page.goto(example.url, { waitUntil: 'networkidle', timeout: 60_000 });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(1500);
  const jpeg = await page.screenshot({ type: 'jpeg', quality: 78 });
  writeFileSync(new URL(`${example.id}.jpg`, out), jpeg);
  console.log(`${example.id}.jpg: ${Math.round(jpeg.length / 1024)} KB · ${await page.title()}`);
  await page.close();
}
await browser.close();
