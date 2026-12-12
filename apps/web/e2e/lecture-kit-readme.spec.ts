import { readFileSync } from 'node:fs';
import { expect } from '@playwright/test';
import { test } from './fixtures.ts';

// The repository is private, so a visitor with no GitHub account reads the Lecture Kit's README on the Studio's own site.
const README = readFileSync(new URL('../../../packages/lecture-kit/README.md', import.meta.url), 'utf8');

test('the Lecture Kit link opens its README on the Studio, and no link in the panel leaves the Studio', async ({ page }) => {
  await page.goto('#/library');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Library');
  await page.evaluate(async () => {
    const { saveLecture } = await import(/* @vite-ignore */ '/knowsis/src/jobs.ts');
    const createdAt = '2026-12-05T10:00:00.000Z';
    await saveLecture({
      id: 'l-kit', kind: 'lecture', createdAt, source: 'file', url: 'CVS EP.1.mp4', title: 'CVS EP.1', durationSec: 1500,
      done: ['transcribe', 'analyze'], windowsDone: 0, segments: [{ start: 0, end: 5, text: 'hello' }],
      lecture: {
        version: 1, source: { title: 'CVS EP.1', durationSec: 1500, language: 'th' },
        segments: [{ start: 0, end: 5, text: 'hello' }], chapters: [{ start: 0, title: 'Intro' }],
        summary: { overview: 'Excitability', bullets: [] }, quiz: [], flags: [], provenance: { models: {}, createdAt },
      },
      reviews: [], log: [],
    } as never);
  });
  await page.goto('#/lecture');
  await page.getByRole('button', { name: 'Build this into your player' }).click();

  const origin = new URL(page.url()).origin;
  const hrefs = await page.locator('.kit a').evaluateAll((links) => links.map((a) => (a as HTMLAnchorElement).href));
  for (const href of hrefs) expect(new URL(href).origin).toBe(origin);

  const opened = page.waitForEvent('popup');
  await page.getByRole('link', { name: 'its README' }).click();
  const readme = await opened;
  for (const [, heading] of README.matchAll(/^#+ (.+)$/gm)) await expect(readme.getByRole('heading', { name: heading, exact: true })).toBeVisible();
  // The opening paragraph, with its inline code shown as text.
  await expect(readme.locator('body')).toContainText(README.split('\n\n')[1]!.replaceAll('`', ''));
});
