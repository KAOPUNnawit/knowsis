import { expect, test } from '@playwright/test';
import { openMenu } from './fixtures.ts';

// The modules Home does not need to draw: the Job store, the Pipelines' barrel and the model gateway with its provider libraries.
const LATER = /\/src\/jobs\.ts|\/packages\/pipelines\/src\/index\.ts|\/packages\/ai\/src\/gateway\.ts/;

test('Home draws before the Job code and the model gateway arrive; the history and the Continue rows follow them', async ({ page }) => {
  await page.goto('#/library');
  await expect(page.getByRole('heading', { name: 'Library' })).toBeVisible();
  await page.evaluate(async () => {
    const { saveLecture } = await import(/* @vite-ignore */ '/knowsis/src/jobs.ts');
    await saveLecture({ id: 'l-first', kind: 'lecture', createdAt: '2026-12-10T09:00:00.000Z', source: 'file', url: 'a.mp4', title: 'Excitability', durationSec: 1500, done: ['transcribe'], windowsDone: 0, segments: [{ start: 0, end: 5, text: 'hello' }], reviews: [], log: [] } as never);
  });

  // Hold those modules back, as a slow line does, and open the Studio afresh on Home.
  let release!: () => void;
  const line = new Promise<void>((open) => (release = open));
  const held: string[] = [];
  await page.route(LATER, async (route) => {
    held.push(route.request().url());
    await line;
    await route.continue();
  });
  await page.goto('#/');
  await page.reload();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('What do you want to make today?');
  await expect(page.getByRole('region', { name: 'Start from a lecture' }).getByRole('heading', { level: 3 })).toHaveText(['Lecture', 'Peer Tutoring Studio', 'Handout ProMax™']);
  await expect(page.getByRole('region', { name: 'More tools' }).getByRole('link')).toHaveCount(3);
  await expect(page.getByRole('region', { name: 'Finished examples' }).locator('.shot')).toHaveCount(4);
  // The status line needs the settings and the catalog, not the gateway.
  await expect(page.getByRole('link', { name: 'Connect an AI' })).toBeVisible();
  // Nothing that reads Jobs is on the page yet, and the Job store was asked for only after Home had its code.
  await expect(page.getByRole('heading', { name: 'Continue' })).toHaveCount(0);
  await expect(page.locator('.recent')).toHaveCount(0);
  await expect.poll(() => held.some((url) => /\/src\/jobs\.ts/.test(url))).toBe(true);

  release();
  await expect(page.getByRole('region', { name: 'Continue' }).getByRole('link', { name: 'Open Excitability' })).toBeVisible();
  await openMenu(page);
  const side = page.getByRole('complementary', { name: 'Knowsis' });
  await expect(side.getByRole('navigation', { name: 'Recent' }).getByRole('link')).toHaveCount(1);
  await expect(side.getByRole('link', { name: 'All Jobs' })).toBeVisible();
});

test('a Job screen opened by its address still gets the history: the sidebar waits for the first screen, not for Home', async ({ page }) => {
  await page.goto('#/handout');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Handout ProMax™');
  await openMenu(page);
  await expect(page.getByRole('complementary', { name: 'Knowsis' }).getByRole('link', { name: 'All Jobs' })).toBeVisible();
});
