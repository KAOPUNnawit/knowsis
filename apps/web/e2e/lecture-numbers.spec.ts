import { expect, test } from '@playwright/test';
import { connect } from './fixtures.ts';

// A Lecture as stored: one logged call at a catalog price, and one Flag in its Lecture Format file.
async function openStored(page: import('@playwright/test').Page, done: string[], spent: Record<string, number>) {
  await connect(page);
  await page.goto('#/library');
  // The Studio is up, so its router hears the next change of address.
  await expect(page.getByRole('heading', { name: 'Library' })).toBeVisible();
  await page.evaluate(async ([done, spent]) => {
    const { saveLecture } = await import(/* @vite-ignore */ '/knowsis/src/jobs.ts');
    const at = '2026-12-06T10:00:00.000Z';
    const finished = done.includes('analyze');
    await saveLecture({
      id: 'l-num', kind: 'lecture', createdAt: at, source: 'file', url: 'a.mp4', title: 'CVS EP.1', durationSec: 1500, done, windowsDone: 0, segments: [],
      spent,
      ...(finished
        ? {
            lecture: {
              version: 1, source: { title: 'CVS EP.1', durationSec: 1500, language: 'th' }, segments: [{ start: 905, end: 910, text: 'hypercalcemia' }], chapters: [],
              summary: { overview: '', bullets: [] }, quiz: [], provenance: { models: {}, createdAt: at },
              flags: [{ id: 'f-1', origin: 'lecture-check', severity: 'medium', kind: 'factual_error', message: 'Wrong.', suggestion: 'The fix', locator: { kind: 'time', sourceId: 'l', start: 905, end: 905 } }],
            },
          }
        : {}),
      reviews: [],
      log: [{ at, stage: 'analyze', kind: 'call', message: 'answered', model: 'anthropic:claude-sonnet-5-5', tokens: { input: 1_000_000, output: 100_000 } }],
    } as never);
  }, [done, spent] as const);
  await page.goto('#/lecture?job=l-num');
  await expect(page.getByRole('heading', { name: 'CVS EP.1' })).toBeVisible();
}

test('a finished Lecture says what it took', async ({ page }) => {
  await openStored(page, ['transcribe', 'analyze'], { transcribe: 90_000, analyze: 150_000 });
  await expect(page.getByText('at list prices')).toHaveText('Made in 4 min · 1 Flag · about $3.00 at list prices');
});

test('a Lecture the Companion transcribed gives no time, because the transcript was made outside the Stages', async ({ page }) => {
  await openStored(page, ['transcribe', 'analyze'], { analyze: 150_000 });
  await expect(page.getByText('at list prices')).toHaveText('1 Flag · about $3.00 at list prices');
});

test('a Lecture with its analysis still to run shows no numbers', async ({ page }) => {
  await openStored(page, ['transcribe'], { transcribe: 90_000 });
  await expect(page.getByRole('button', { name: /^Continue/ }).first()).toBeVisible();
  await expect(page.getByText('at list prices')).toHaveCount(0);
});
