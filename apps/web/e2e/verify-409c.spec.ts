import { type Page, expect } from '@playwright/test';
import { CORS, connect, test } from './fixtures.ts';

// Verification of PR 409 (do not merge). Helpers copied from pause-stop.spec.ts.
const at = '2026-12-11T10:00:00.000Z';
const source = { id: 'f1', name: 'Heme.pdf', pageCount: 1, pages: [{ page: 1, text: 'Heme', landscape: true }] };
const handout = (id: string, title: string, minute: number, extra: object = {}): [string, Record<string, unknown>] => [
  'saveJob',
  { id, kind: 'handout', createdAt: `2026-12-11T10:0${minute}:00.000Z`, reviews: [], log: [], title, source, papers: [], done: [], batch: 'b-1', ...extra },
];
const planned = {
  done: ['inventory', 'plan'],
  numbering: { source: 'slides', labels: { 1: '1' }, unreadable: [], doubts: [] },
  plan: { lecture: null, topics: [{ title: 'Heme', from: 1, to: 1 }], skipped: [] },
  pages: [null],
};

async function seed(page: Page, jobs: Array<[string, Record<string, unknown>]>) {
  await page.goto('#/library');
  await expect(page.getByRole('heading', { name: 'Library' })).toBeVisible();
  await page.evaluate(async (all) => {
    const store = await import(/* @vite-ignore */ '/knowsis/src/jobs.ts');
    const image = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);
    for (const [save, job] of all) {
      const id = job.id as string;
      for (const key of [`pdf:${id}`, `view:${id}:1`, `full:${id}:1`]) await store.putFile(key, image);
      await store[save](job);
    }
  }, jobs as never);
}
const go = (page: Page, hash: string) => page.evaluate((to) => (location.hash = to), hash);

async function holdModels(page: Page) {
  const held: Array<() => void> = [];
  const models = { asked: 0, release: () => held.shift()?.() };
  await page.context().route(/^https:\/\/(api\.anthropic\.com|generativelanguage\.googleapis\.com)\//, async (route) => {
    models.asked += 1;
    await new Promise<void>((answer) => held.push(answer));
    await route.fulfill({ status: 400, json: { type: 'error', error: { type: 'invalid_request_error', message: 'No.' } }, headers: CORS }).catch(() => undefined);
  });
  return models;
}

test('verify A: a Job of a batch paused on its own screen stays paused when the plan of another Job of the batch is approved', async ({ page }) => {
  const models = await holdModels(page);
  await connect(page);
  // lecture-02 is new and older; lecture-01 waits for its topic plan to be approved.
  await seed(page, [handout('h-2', 'lecture-02', 1), handout('h-1', 'lecture-01', 2, planned)]);

  // The person runs lecture-02 from its own screen, and pauses it there.
  await go(page, '#/handout?job=h-2');
  await page.getByRole('button', { name: /^Continue/ }).click();
  await expect.poll(() => models.asked).toBe(1);
  await page.getByRole('button', { name: 'Pause lecture-02' }).click();
  await expect(page.getByRole('status').filter({ hasText: /^Paused/ })).toHaveText('Paused. Continue takes it up at the Stage it was in.');
  models.release();

  // In the Library the person approves the topic plan of lecture-01.
  await go(page, '#/library');
  const row = (title: string) => page.locator('.row').filter({ has: page.getByText(title, { exact: true }) });
  await row('lecture-01').getByRole('button', { name: 'Approve the topic plan of lecture-01' }).click();
  await page.waitForTimeout(3000);
  console.log(`verify A: model requests after Approve: ${models.asked}; lecture-02 row: ${await row('lecture-02').innerText()}`);
  // What the paused screen said: only Continue takes lecture-02 up.
  expect(models.asked).toBe(1);
  await expect(row('lecture-02')).not.toContainText('Running:');
});

test('verify B: Approve plan on a Job of a stopped batch moves the keyboard to the line that says so', async ({ page }) => {
  const models = await holdModels(page);
  await connect(page);
  await seed(page, [handout('h-1', 'lecture-01', 1), handout('h-2', 'lecture-02', 2, planned)]);
  await page.reload();
  const batch = page.locator('.row').filter({ hasText: 'Batch of 2 handouts' });
  const row = (title: string) => page.locator('.row').filter({ has: page.getByText(title, { exact: true }) });
  await batch.getByRole('button', { name: 'Resume the batch' }).click();
  await expect.poll(() => models.asked).toBe(1);
  await batch.getByRole('button', { name: 'Stop the batch' }).click();
  await expect(batch.getByRole('status')).toHaveText('Stopped. The batch starts no other Job until you resume it, and not the one you stopped.');
  models.release();
  await row('lecture-02').getByRole('button', { name: 'Approve the topic plan of lecture-02' }).click();
  const said = page.getByRole('status').filter({ hasText: 'is approved' });
  await expect(said).toHaveText('The topic plan of “lecture-02” is approved. The batch is stopped, so Resume the batch runs it.');
  await expect(said).toBeFocused();
  await expect(batch.getByRole('button', { name: 'Resume the batch' })).toBeVisible();
  expect(models.asked).toBe(1);
});
