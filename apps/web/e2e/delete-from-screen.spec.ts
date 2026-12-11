import { type Page, expect } from '@playwright/test';
import { test } from './fixtures.ts';

const source = { id: 'src', name: 'heme.pdf', pageCount: 1, pages: [{ page: 1, text: 'Heme', landscape: true }] };
const at = '2026-12-08T10:00:00.000Z';
// One stored Job of each kind, with the screen that opens it, the word the Library calls it, and its title.
const KINDS = {
  handout: { path: 'handout', save: 'saveJob', word: 'handout', title: 'Heme', job: { id: 'h-scr1', kind: 'handout', title: 'Heme', createdAt: at, done: ['inventory'], source: { ...source, id: 'h-scr1' } } },
  deck: { path: 'tutoring', save: 'saveDeck', word: 'deck', title: 'Heme', job: { id: 'd-scr1', kind: 'deck', createdAt: at, done: ['plan'], course: 'Heme', brand: 'Peer support', sources: [source] } },
  lecture: {
    path: 'lecture', save: 'saveLecture', word: 'lecture', title: 'Excitability',
    job: { id: 'l-scr1', kind: 'lecture', createdAt: at, source: 'file', url: 'excitability.mp4', title: 'Excitability', durationSec: 1500, done: ['transcribe'], windowsDone: 0, segments: [{ start: 0, end: 5, text: 'hello' }], reviews: [], log: [] },
  },
  case: { path: 'case', save: 'saveCase', word: 'case', title: 'Heme', job: { id: 'c-scr1', kind: 'case', createdAt: at, done: ['web'], course: 'Heme', text: 'A case.', sources: [source] } },
  spot: {
    path: 'spot', save: 'saveSpot', word: 'spot test', title: 'Mock spot',
    job: { id: 's-scr1', kind: 'spot', createdAt: at, done: ['write'], title: 'Mock spot', course: 'Heme', chapters: ['Heme'], sources: [source], written: [null], stations: [{ page: 1, number: 1, items: [{ number: '1', stem: 'Name it.', options: ['Iron', 'Zinc'], answer: 'A' }] }] },
  },
} as const;

async function store(page: Page, kind: keyof typeof KINDS) {
  await page.goto('#/library');
  // The Studio is up, so its router hears the next change of address.
  await expect(page.getByRole('heading', { name: 'Library' })).toBeVisible();
  await page.evaluate(async ([save, job]) => {
    const jobs = await import(/* @vite-ignore */ '/knowsis/src/jobs.ts');
    await (jobs as Record<string, (j: unknown) => Promise<void>>)[save as string]!(job);
  }, [KINDS[kind].save, KINDS[kind].job] as const);
}

const ids = (page: Page) =>
  page.evaluate(async () => (await (await import(/* @vite-ignore */ '/knowsis/src/jobs.ts')).listAllJobs()).map((j: { id: string }) => j.id));

for (const kind of Object.keys(KINDS) as Array<keyof typeof KINDS>) {
  test(`a ${kind}'s own screen deletes it through the Library's question, and Cancel comes back`, async ({ page }) => {
    const { path, word, title, job } = KINDS[kind];
    const screen = new RegExp(`#/${path}\\?job=${job.id}$`);
    await store(page, kind);
    await page.goto(`#/${path}?job=${job.id}`);
    const remove = page.getByRole('link', { name: 'Delete', exact: true });
    const dialog = page.getByRole('dialog');

    // Cancel, then Escape: each goes back to the Job's screen with the Job still stored.
    for (const leave of [() => dialog.getByRole('button', { name: 'Cancel' }).click(), () => page.keyboard.press('Escape')]) {
      await remove.click();
      await expect(dialog.getByRole('heading')).toHaveText(`Delete this ${word}?`);
      await expect(dialog).toContainText(`“${title}”`);
      // The id is out of the address, so a reload asks nothing.
      await expect(page).toHaveURL(/#\/library$/);
      await leave();
      await expect(page).toHaveURL(screen);
      await expect(remove).toBeVisible();
      expect(await ids(page)).toEqual([job.id]);
    }

    await remove.click();
    await dialog.getByRole('button', { name: 'Delete', exact: true }).click();
    await expect(page.locator('.toast')).toContainText(`Deleted the ${word} “${title}”.`);
    await expect(page).toHaveURL(/#\/library$/);
    await expect(page.getByText('No Jobs in this browser yet.')).toBeVisible();
    expect(await ids(page)).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);

    await page.locator('.toast').getByRole('button', { name: 'Undo' }).click();
    await expect(page.locator('.row b')).toHaveText([title]);
    expect(await ids(page)).toEqual([job.id]);
  });
}

test('an id in the address that names no stored Job asks nothing and deletes nothing', async ({ page }) => {
  await store(page, 'handout');
  await page.goto('#/library?delete=h-none');
  // The Library is already open, so it reads its list again only on a reload.
  await page.reload();
  await expect(page.locator('.row b')).toHaveText(['Heme']);
  await expect(page.getByRole('dialog')).toBeHidden();
  expect(await ids(page)).toEqual(['h-scr1']);
});

test('a start screen with no Job open offers no Delete', async ({ page }) => {
  for (const path of ['handout', 'tutoring', 'lecture', 'case', 'spot']) {
    await page.goto(`#/${path}`);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Delete', exact: true })).toHaveCount(0);
  }
});
