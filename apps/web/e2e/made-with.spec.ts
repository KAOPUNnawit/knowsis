import { readFileSync } from 'node:fs';
import { type Page, expect } from '@playwright/test';
import { test } from './fixtures.ts';

type Data = { examples: Array<{ id: string; kind: string; title: string; url: string }> };
const DATA = JSON.parse(readFileSync(new URL('../../../data/gallery.json', import.meta.url), 'utf8')) as Data;
const of = (kinds: readonly string[]) => DATA.examples.filter((e) => kinds.includes(e.kind));
const made = (page: Page) => page.getByRole('region', { name: 'Made with this' });

const STARTS = [
  ['#/handout', 'Handout ProMax™', ['handout']],
  ['#/tutoring', 'Deck builder', ['deck']],
  ['#/case', 'Case presentation', ['case']],
  ['#/playground', 'Playground', ['game', 'flashcard']],
] as const;

for (const [address, heading, kinds] of STARTS) {
  test(`the ${heading} start screen shows what was made with it`, async ({ page }) => {
    expect(of(kinds).length).toBeGreaterThan(0);
    await page.goto(address);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(heading);
    const cards = made(page).locator('a.shot');
    // Every example of the screen's kinds, in the data file's order.
    await expect(cards.locator('h3')).toHaveText(of(kinds).map((e) => e.title));
    const first = of(kinds)[0]!;
    await expect(cards.first()).toHaveAttribute('href', first.url);
    await expect(cards.first()).toHaveAttribute('target', '_blank');
    await cards.first().scrollIntoViewIfNeeded();
    await expect(cards.first().locator('img')).toHaveJSProperty('complete', true);
    expect(await cards.first().locator('img').evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  });
}

for (const [address, heading] of [['#/lecture', 'Lecture Digested™'], ['#/spot', 'Spot test']] as const) {
  test(`the ${heading} start screen, with no example in the Gallery yet, shows no section`, async ({ page }) => {
    await page.goto(address);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(heading);
    await expect(made(page)).toHaveCount(0);
  });
}

test('a screen with a Job open shows no examples: they belong to the start screen', async ({ page }) => {
  await page.goto('#/library');
  await expect(page.getByRole('heading', { name: 'Library' })).toBeVisible();
  await page.evaluate(async () => {
    const { saveJob } = await import(/* @vite-ignore */ '/knowsis/src/jobs.ts');
    await saveJob({
      id: 'h-made1', kind: 'handout', title: 'Heme', createdAt: '2026-12-08T10:00:00.000Z', done: ['inventory'],
      source: { id: 'h-made1', name: 'heme.pdf', pageCount: 1, pages: [{ page: 1, text: 'Heme', landscape: true }] },
    } as never);
  });
  await page.goto('#/handout?job=h-made1');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Heme');
  await expect(made(page)).toHaveCount(0);
  // Starting another handout brings the start screen back, and its examples with it.
  await page.getByRole('button', { name: 'New handout' }).click();
  await expect(made(page).locator('a.shot h3')).toHaveText(of(['handout']).map((e) => e.title));
});
