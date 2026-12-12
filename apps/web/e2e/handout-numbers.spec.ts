import { type Page, expect } from '@playwright/test';
import { connect, test } from './fixtures.ts';

// A Job as stored once the Studio has run its last Stage, the fact-check: one logged call at a catalog price, one Flag.
const BUILT = ['inventory', 'plan', 'papers', 'pages', 'build', 'factcheck'];
const finished = (id: string, spent?: Record<string, number>, done = BUILT) => ({
  id, kind: 'handout', title: 'Heme', createdAt: new Date().toISOString(),
  done,
  source: { id, name: 'heme.pdf', pageCount: 1, pages: [{ page: 1, text: 'Heme', landscape: true }] },
  log: [{ at: '2026-12-05T10:00:00.000Z', stage: 'factcheck', kind: 'call', message: 'answered', model: 'anthropic:claude-sonnet-5-5', tokens: { input: 1_000_000, output: 100_000 } }],
  flags: [{ id: 'f1', origin: 'verifier', severity: 'medium', kind: 'unsupported', message: 'Slide 2 does not say this.' }],
  ...(spent ? { spent } : {}),
});

async function openStored(page: Page, job: ReturnType<typeof finished>) {
  await connect(page);
  await page.goto('#/library');
  // The Studio is up, so its router hears the next change of address.
  await expect(page.getByRole('heading', { name: 'Library' })).toBeVisible();
  await page.evaluate(async (stored) => {
    const { saveJob } = await import(/* @vite-ignore */ '/knowsis/src/jobs.ts');
    await saveJob(stored as never);
  }, job);
  await page.goto(`#/handout?job=${job.id}`);
  // The Handout screen has read the stored Job once its title is the heading.
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Heme');
}

test('a built and fact-checked handout says what it took, before its Review', async ({ page }) => {
  await openStored(page, finished('h-num1', { inventory: 90_000, factcheck: 150_000 }));
  await expect(page.locator('.head .lede').last()).toHaveText('Made in 4 min · 0 claims checked · 1 Flag · about $3.00 at list prices');
});

test('a handout with a Stage still to run shows no numbers', async ({ page }) => {
  await openStored(page, finished('h-num3', { inventory: 90_000 }, BUILT.slice(0, 4)));
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Heme');
  await expect(page.getByText('at list prices')).toHaveCount(0);
});

test('a handout made before the time was kept leaves "Made in" out', async ({ page }) => {
  await openStored(page, finished('h-num2'));
  const line = page.locator('.head .lede').last();
  await expect(line).toHaveText('0 claims checked · 1 Flag · about $3.00 at list prices');
  await expect(line).not.toContainText('Made in');
});
