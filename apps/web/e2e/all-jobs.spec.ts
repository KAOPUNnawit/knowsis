import { expect, test } from '@playwright/test';
import { openMenu } from './fixtures.ts';

test('the menu has no Library and no Review; All Jobs under the history opens the Library, also with no Jobs', async ({ page }) => {
  await page.goto('#/');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await openMenu(page);
  const side = page.getByRole('complementary', { name: 'Knowsis' });
  await expect(side.getByRole('navigation', { name: 'Main' }).getByRole('link')).toHaveText([
    'Home', 'Lecture', 'Peer Tutoring Studio', 'Handout ProMax™', 'Case presentation', 'Spot test', 'Playground', 'For MDCU', 'Miscellaneous',
  ]);
  await side.getByRole('link', { name: 'All Jobs' }).click();
  await expect(page).toHaveURL(/#\/library$/);
  await expect(page.getByRole('heading')).toHaveText(['Library', 'Your Jobs']);
  await expect(page.getByLabel('Import ZIP')).toBeAttached();
  // The Review screen keeps its address too.
  await page.goto('#/review');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Review');
  await expect(page).toHaveURL(/#\/review$/);
});

test('with Jobs stored, All Jobs sits under the history and is not one of its rows', async ({ page }) => {
  await page.goto('#/library');
  await expect(page.getByRole('heading', { name: 'Library' })).toBeVisible();
  await page.evaluate(async () => {
    const { saveLecture } = await import(/* @vite-ignore */ '/knowsis/src/jobs.ts');
    await saveLecture({ id: 'l-all1', kind: 'lecture', createdAt: '2026-12-09T09:00:00.000Z', source: 'file', url: 'a.mp4', title: 'Excitability', durationSec: 1500, done: ['transcribe'], windowsDone: 0, segments: [{ start: 0, end: 5, text: 'hello' }], reviews: [], log: [] } as never);
  });
  await page.goto('#/');
  // Home's own heading: the Library's is still on screen until Home has loaded, and a tap before then leaves the Library as it was.
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('What do you want to make today?');
  await openMenu(page);
  const side = page.getByRole('complementary', { name: 'Knowsis' });
  const rows = side.getByRole('navigation', { name: 'Recent' }).getByRole('link');
  await expect(rows).toHaveCount(1);
  const all = side.getByRole('link', { name: 'All Jobs' });
  const [row, link] = [await rows.first().boundingBox(), await all.boundingBox()];
  expect(link!.y).toBeGreaterThanOrEqual(row!.y + row!.height);
  await all.click();
  await expect(page.locator('.row b')).toHaveText(['Excitability']);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
});
