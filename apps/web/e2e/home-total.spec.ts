import { type Page, expect } from '@playwright/test';
import { test } from './fixtures.ts';

const at = '2026-12-08T10:00:00.000Z';
const source = { id: 'src', name: 'heme.pdf', pageCount: 1, pages: [{ page: 1, text: 'Heme', landscape: true }] };
const flag = { id: 'f1', origin: 'verifier', severity: 'medium', kind: 'unsupported', message: 'Slide 2 does not say this.' };
// Stored Jobs: a handout, a deck and a lecture with no Stage left to run and one Flag each, and a case stopped partway.
const JOBS = {
  handout: ['saveJob', { id: 'h-tot1', kind: 'handout', title: 'Heme', createdAt: at, done: ['inventory', 'plan', 'papers', 'pages', 'build', 'factcheck'], source: { ...source, id: 'h-tot1' }, flags: [flag] }],
  deck: ['saveDeck', { id: 'd-tot1', kind: 'deck', createdAt: at, done: ['plan', 'cards', 'papers', 'answers', 'layers', 'factcheck'], course: 'Heme', brand: 'Peer support', sources: [source], flags: [flag] }],
  lecture: ['saveLecture', {
    id: 'l-tot1', kind: 'lecture', createdAt: at, source: 'file', url: 'a.mp4', title: 'CVS EP.1', durationSec: 1500, done: ['transcribe', 'analyze'], windowsDone: 0, segments: [], reviews: [], log: [],
    lecture: {
      version: 1, source: { title: 'CVS EP.1', durationSec: 1500, language: 'th' }, segments: [{ start: 905, end: 910, text: 'hypercalcemia' }], chapters: [],
      summary: { overview: '', bullets: [] }, quiz: [], provenance: { models: {}, createdAt: at },
      flags: [{ id: 'f-1', origin: 'lecture-check', severity: 'medium', kind: 'factual_error', message: 'Wrong.', suggestion: 'The fix', locator: { kind: 'time', sourceId: 'l', start: 905, end: 905 } }],
    },
  }],
  case: ['saveCase', { id: 'c-tot1', kind: 'case', createdAt: '2026-12-08T11:00:00.000Z', done: ['web'], course: 'Limb ischemia', text: 'A case.', sources: [source] }],
} as const;

async function home(page: Page, kinds: Array<keyof typeof JOBS>) {
  await page.goto('#/library');
  // The Studio is up, so its router hears the next change of address.
  await expect(page.getByRole('heading', { name: 'Library' })).toBeVisible();
  await page.evaluate(async (jobs) => {
    const store = (await import(/* @vite-ignore */ '/knowsis/src/jobs.ts')) as Record<string, (j: unknown) => Promise<void>>;
    for (const [save, job] of jobs) await store[save]!(job);
  }, kinds.map((kind) => JOBS[kind]));
  await page.goto('#/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('What do you want to make today?');
  // Home has read the Jobs once Continue lists the newest, the case.
  await expect(page.getByRole('region', { name: 'Continue' }).locator('.row b').first()).toHaveText('Limb ischemia');
}

test('Home says what this browser has made, counting only Jobs with no Stage left to run', async ({ page }) => {
  await home(page, ['handout', 'deck', 'lecture', 'case']);
  await expect(page.getByText('Made in this browser')).toHaveText('Made in this browser: 1 handout, 1 deck and 1 lecture · 0 claims checked · 3 Flags');
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
});

test('a browser whose only Job stopped partway has made nothing yet, and Home says nothing', async ({ page }) => {
  await home(page, ['case']);
  await expect(page.getByText('Made in this browser')).toHaveCount(0);
});
