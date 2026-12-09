import { readFileSync } from 'node:fs';
import { type Page, expect, test } from '@playwright/test';
import { openMenu } from './fixtures.ts';

type Data = { collections: Array<{ id: string; title: string; holds: string; url: string | null }>; examples: Array<{ id: string; kind: string; title: string; url: string }> };
const DATA = JSON.parse(readFileSync(new URL('../../../data/gallery.json', import.meta.url), 'utf8')) as Data;
// The Gallery shows the handouts and the decks; Miscellaneous has the rest.
const SHOWN = DATA.examples.filter((e) => e.kind === 'handout' || e.kind === 'deck');
const noSidewaysScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
// The dev server serves the data file as a module, so a test can give the Studio its own.
const serve = (page: Page, data: unknown) => page.route(/\/data\/gallery\.json/, (route) => route.fulfill({ contentType: 'text/javascript', body: `export default ${JSON.stringify(data)}` }));

test('shows every handout and deck as one link with its picture, opening in a new tab, and no collection that has no address', async ({ page }) => {
  await page.goto('#/gallery');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Gallery');
  const cards = page.locator('.shots a');
  await expect(cards).toHaveCount(SHOWN.length);
  for (const [i, example] of SHOWN.entries()) {
    const card = cards.nth(i);
    await expect(card).toHaveAttribute('href', example.url);
    await expect(card).toHaveAttribute('target', '_blank');
    await expect(card).toHaveAttribute('rel', 'noopener');
    await expect(card).toHaveAccessibleName(new RegExp(`${example.title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}.*\\(opens in a new tab\\)`));
    await card.scrollIntoViewIfNeeded();
    await expect.poll(() => card.locator('img').evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth)).toBe(640);
  }
  await expect(page.getByRole('heading', { name: 'Collections on Google Drive' })).toHaveCount(DATA.collections.some((c) => c.url) ? 1 : 0);
  expect(await noSidewaysScroll(page)).toBeLessThanOrEqual(0);
});

test('filters the examples by kind, and All brings them back', async ({ page }) => {
  await page.goto('#/gallery');
  const filter = page.getByRole('group', { name: 'Kind of material' });
  await expect(filter.getByRole('button')).toHaveText(['All', 'Handouts', 'Decks']);
  await filter.getByRole('button', { name: 'Decks' }).click();
  await expect(filter.getByRole('button', { name: 'Decks' })).toHaveAttribute('aria-pressed', 'true');
  const decks = DATA.examples.filter((e) => e.kind === 'deck');
  await expect(page.locator('.shots a h3')).toHaveText(decks.map((e) => e.title));
  await expect(page.locator('.shots .tag')).toHaveText(decks.map(() => 'Deck'));
  await filter.getByRole('button', { name: 'All' }).click();
  await expect(page.locator('.shots a')).toHaveCount(SHOWN.length);
});

test('shows a collection once it has a Drive folder, and opens that folder in a new tab', async ({ page }) => {
  // The dev server serves the data file as a module; this one gives two of the five collections an address.
  const folder = (id: string) => `https://drive.google.com/drive/folders/e2e-${id}`;
  const collections = DATA.collections.map((c) => ({ ...c, url: c.id === 'handouts' || c.id === 'anki' ? folder(c.id) : null }));
  await serve(page, { ...DATA, collections });
  await page.goto('#/gallery');
  await expect(page.getByRole('heading', { name: 'Collections on Google Drive' })).toBeVisible();
  const cards = page.locator('.leaves a');
  await expect(cards.locator('h3')).toHaveText(['Pre-made Handout ProMax', 'Anki']);
  await expect(cards.nth(0)).toHaveAttribute('href', folder('handouts'));
  await expect(cards.nth(1)).toHaveAttribute('href', folder('anki'));
  for (const card of await cards.all()) {
    await expect(card).toHaveAttribute('target', '_blank');
    await expect(card).toHaveAttribute('rel', 'noopener');
  }
  expect(await noSidewaysScroll(page)).toBeLessThanOrEqual(0);
});

test('at 390 px every filter button is a 44 px target on one line, and a long word wraps inside its card', async ({ page }) => {
  // One unbroken word: a hyphen would be a place to wrap.
  const long = 'Pseudopseudohypoparathyroidism'.repeat(3);
  await serve(page, { ...DATA, examples: [{ ...DATA.examples[0], title: long, line: long }, ...DATA.examples.slice(1)] });
  for (const width of [390, 320, 1280]) {
    await page.setViewportSize({ width, height: 844 });
    await page.goto('#/gallery');
    await expect(page.locator('.shots a h3').first()).toHaveText(long);
    const boxes = await Promise.all((await page.getByRole('group', { name: 'Kind of material' }).getByRole('button').all()).map((b) => b.boundingBox()));
    for (const box of boxes) expect(box!.width, `at ${width} px`).toBeGreaterThanOrEqual(44);
    if (width === 390) expect(new Set(boxes.map((box) => box!.y)).size, 'one line').toBe(1);
    expect(await noSidewaysScroll(page), `at ${width} px`).toBeLessThanOrEqual(0);
    const card = page.locator('.shots a').first();
    expect(await card.evaluate((a) => a.scrollWidth - a.clientWidth), `the card at ${width} px`).toBeLessThanOrEqual(0);
  }
});

test('a browser without URL.canParse still opens the Studio', async ({ page }) => {
  await page.addInitScript(() => Reflect.deleteProperty(URL, 'canParse'));
  await page.goto('#/gallery');
  await expect(page.locator('.shots a')).toHaveCount(SHOWN.length);
});

test('a bad data file stops the Studio as it starts and names the field', async ({ page }) => {
  await serve(page, { ...DATA, examples: [{ ...DATA.examples[0], url: 'http://example.org/' }, ...DATA.examples.slice(1)] });
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('#/');
  await expect.poll(() => errors).toEqual(['data/gallery.json: examples.0.url: an example opens an https address']);
  await expect(page.locator('#app')).toBeEmpty();
});

test('the sidebar opens the Gallery', async ({ page }) => {
  await page.goto('#/');
  const link = page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Gallery' });
  await openMenu(page);
  await link.click();
  // On a phone the menu folds once the screen opens, so the current link is read from the page, not by its role.
  await expect(page.locator('#side-menu nav a[aria-current="page"]')).toHaveText('Gallery');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Gallery');
});
