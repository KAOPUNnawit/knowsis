import { type Page, expect } from '@playwright/test';
import { connect, test } from './fixtures.ts';

// A Job as stored once its last Stage, the fact-check, is done: one logged call at a catalog price, one Flag.
const common = (id: string, done: string[]) => ({
  id, createdAt: new Date().toISOString(), done,
  spent: { [done[0]!]: 90_000, [done.at(-1)!]: 150_000 },
  log: [{ at: '2026-12-05T10:00:00.000Z', stage: 'factcheck', kind: 'call', message: 'answered', model: 'anthropic:claude-sonnet-5-5', tokens: { input: 1_000_000, output: 100_000 } }],
  flags: [{ id: 'f1', origin: 'verifier', severity: 'medium', kind: 'unsupported', message: 'Slide 2 does not say this.' }],
});
const source = { id: 'src', name: 'heme.pdf', pageCount: 1, pages: [{ page: 1, text: 'Heme', landscape: true }] };
const KINDS = {
  deck: {
    path: 'tutoring', save: 'saveDeck', all: ['plan', 'cards', 'papers', 'answers', 'layers', 'factcheck'],
    job: { kind: 'deck', course: 'Heme', brand: 'Peer support', sources: [source] },
  },
  case: {
    path: 'case', save: 'saveCase', all: ['web', 'plan', 'flow', 'slides', 'factcheck'],
    job: { kind: 'case', course: 'Heme', text: 'A case.', sources: [source] },
  },
  spot: {
    path: 'spot', save: 'saveSpot', all: ['write', 'factcheck'],
    job: { kind: 'spot', title: 'Mock spot', course: 'Heme', chapters: ['Heme'], sources: [source], written: [null], stations: [{ page: 1, number: 1, items: [{ number: '1', stem: 'Name it.', options: ['Iron', 'Zinc'], answer: 'A' }] }] },
  },
} as const;

async function openStored(page: Page, kind: keyof typeof KINDS, done: number) {
  const k = KINDS[kind];
  const stored = { ...common(`${kind}-num`, k.all.slice(0, done)), ...k.job };
  await connect(page);
  await page.goto('#/library');
  // The Studio is up, so its router hears the next change of address.
  await expect(page.getByRole('heading', { name: 'Library' })).toBeVisible();
  await page.evaluate(async ([save, job]) => {
    const jobs = await import(/* @vite-ignore */ '/knowsis/src/jobs.ts');
    await (jobs as Record<string, (j: unknown) => Promise<void>>)[save as string]!(job);
  }, [k.save, stored] as const);
  await page.goto(`#/${k.path}?job=${stored.id}`);
  // The screen has read the stored Job once it offers the next step: a Stage to continue, or the Review of its Flag.
  await expect(page.getByRole('button', { name: /^Continue/ }).or(page.getByRole('link', { name: /Review 1 flag/ }))).toBeVisible();
}

for (const kind of ['deck', 'case', 'spot'] as const) {
  test(`a finished ${kind} says what it took`, async ({ page }) => {
    await openStored(page, kind, KINDS[kind].all.length);
    await expect(page.locator('.head .lede').last()).toHaveText('Made in 4 min · 0 claims checked · 1 Flag · about $3.00 at list prices');
  });

  test(`a ${kind} with a Stage still to run shows no numbers`, async ({ page }) => {
    await openStored(page, kind, 1);
    await expect(page.getByText('at list prices')).toHaveCount(0);
  });
}
