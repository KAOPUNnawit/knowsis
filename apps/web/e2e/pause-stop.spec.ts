import { type Page, expect, test } from '@playwright/test';
import { CORS, connect, openMenu } from './fixtures.ts';

// Pause, Continue and Stop for a running Job (#400). Every model request is held until the test lets it go, so the
// Job is mid-call when a button is pressed; a request answered after a Pause or Stop is the late answer.
const at = '2026-12-11T10:00:00.000Z';
const source = { id: 'f1', name: 'Heme.pdf', pageCount: 1, pages: [{ page: 1, text: 'Heme', landscape: true }] };
const JOBS = {
  handout: { screen: 'handout', save: 'saveJob', title: 'Heme', job: { title: 'Heme', source, papers: [], done: [] } },
  deck: { screen: 'tutoring', save: 'saveDeck', title: 'CVS I', job: { course: 'CVS I', brand: 'Peer support', sources: [source], papers: [], done: [] } },
  lecture: { screen: 'lecture', save: 'saveLecture', title: 'CVS EP.1', job: { source: 'file', url: 'a.mp4', title: 'CVS EP.1', durationSec: 60, done: ['transcribe'], segments: [{ start: 0, end: 5, text: 'Heme' }] } },
  case: { screen: 'case', save: 'saveCase', title: 'CVS I', job: { course: 'CVS I', text: 'A man with a cold leg.', sources: [source], done: [] } },
  spot: {
    screen: 'spot',
    save: 'saveSpot',
    title: 'Mock spot',
    job: {
      title: 'Mock spot', course: 'NS I', chapters: ['Neck'], sources: [source], done: [], written: [null],
      stations: [{ page: 2, number: 1, items: [{ number: '1', stem: 'Identify A', options: ['Artery', 'Vein'], answer: 'A' }] }],
    },
  },
} as const;
type Kind = keyof typeof JOBS;

/** Stores Jobs with the files their first Stage reads. Each is `[save function, Job]`. */
async function seed(page: Page, jobs: Array<[string, Record<string, unknown>]>) {
  await page.goto('#/library');
  await expect(page.getByRole('heading', { name: 'Library' })).toBeVisible();
  await page.evaluate(async (all) => {
    const store = await import(/* @vite-ignore */ '/knowsis/src/jobs.ts');
    const image = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);
    for (const [save, job] of all) {
      const id = job.id as string;
      for (const key of [`pdf:${id}`, `view:${id}:1`, `full:${id}:1`, `pdf:${id}:f1`, `view:${id}:f1:1`, `full:${id}:f1:1`, `photo:${id}:2`]) await store.putFile(key, image);
      await store[save](job);
    }
  }, jobs as never);
}
/** Opens a screen inside the loaded Studio, as a link does. */
const go = (page: Page, hash: string) => page.evaluate((to) => (location.hash = to), hash);
const stored = (kind: Kind, id: string, extra: object = {}): [string, Record<string, unknown>] => [JOBS[kind].save, { id, kind, createdAt: at, reviews: [], log: [], ...JOBS[kind].job, ...extra }];

/** Holds every model request; `release()` answers the oldest one held with a refusal. Counts the requests sent. */
async function holdModels(page: Page) {
  const held: Array<() => void> = [];
  const models = { asked: 0, release: () => held.shift()?.() };
  await page.context().route(/^https:\/\/(api\.anthropic\.com|generativelanguage\.googleapis\.com)\//, async (route) => {
    models.asked += 1;
    await new Promise<void>((answer) => held.push(answer));
    // A request the page gave up has no one left to answer.
    await route.fulfill({ status: 400, json: { type: 'error', error: { type: 'invalid_request_error', message: 'No.' } }, headers: CORS }).catch(() => undefined);
  });
  return models;
}

for (const kind of Object.keys(JOBS) as Kind[]) {
  const { screen, title } = JOBS[kind];
  test(`a running ${kind} pauses and stops from its screen, and a reload shows the same state`, async ({ page }) => {
    const models = await holdModels(page);
    await connect(page);
    // Another Job, so Home's Continue rows are drawn.
    await seed(page, [stored(kind, 'x-1'), stored('deck', 'y-1', { course: 'Neuro I', createdAt: '2026-12-10T10:00:00.000Z' })]);
    await go(page, `#/${screen}?job=x-1`);
    const resume = page.getByRole('button', { name: /^Continue/ });
    const pause = page.getByRole('button', { name: `Pause ${title}` });
    const stop = page.getByRole('button', { name: `Stop ${title}` });
    const said = page.getByRole('status').filter({ hasText: /^(Paused|Stopped)/ });

    // Pause gives up the call in flight: no error, no further request, and Continue is back where the keyboard is.
    await resume.click();
    await expect.poll(() => models.asked).toBe(1);
    await expect(stop).toBeVisible();
    await pause.click();
    await expect(said).toHaveText('Paused. Continue takes it up at the Stage it was in.');
    await expect(resume).toBeFocused();
    await expect(pause).toHaveCount(0);
    models.release();
    await expect(page.getByRole('alert')).toHaveCount(0);
    await openMenu(page);
    await expect(page.getByRole('navigation', { name: 'Recent' }).getByRole('link', { name: new RegExp(`^${title}, .*, Paused, `) })).toBeVisible();
    await page.reload();
    await expect(resume).toBeVisible();
    await expect(page.getByRole('alert')).toHaveCount(0);
    expect(models.asked).toBe(1);

    // Continue asks again for the Stage it was in; Stop halts it the same way and marks it stopped by the person.
    await resume.click();
    await expect.poll(() => models.asked).toBe(2);
    await stop.click();
    await expect(said).toHaveText('Stopped. Nothing continues it until you start it again.');
    const again = page.getByRole('button', { name: /^Start again/ });
    await expect(again).toBeFocused();
    models.release();
    await page.reload();
    await expect(again).toBeVisible();
    await expect(page.getByText('Stopped by you', { exact: true })).toBeVisible();
    await openMenu(page);
    await expect(page.getByRole('navigation', { name: 'Recent' }).getByRole('link', { name: new RegExp(`^${title}, .*, Stopped by you`) })).toBeVisible();
    expect(models.asked).toBe(2);

    // Home offers the other Job to continue, not the stopped one.
    await go(page, '#/');
    await expect(page.getByRole('link', { name: 'Open Neuro I' })).toBeVisible();
    await expect(page.getByRole('link', { name: `Open ${title}` })).toHaveCount(0);

    // Starting it again from its screen clears the mark: the run ends in the refusal, and the button says Continue.
    await go(page, `#/${screen}?job=x-1`);
    await again.click();
    await expect.poll(() => models.asked).toBe(3);
    models.release();
    await expect(page.getByRole('alert')).toHaveText(/returned an error \(400\)\.$/);
    await expect(resume).toBeVisible();
    await page.reload();
    await expect(resume).toBeVisible();
  });
}

test('the Library pauses and stops a running Job and a running batch', async ({ page }) => {
  const models = await holdModels(page);
  await connect(page);
  const queued = (id: string, title: string, minute: number) => stored('handout', id, { title, batch: 'b-1', createdAt: `2026-12-11T10:0${minute}:00.000Z` });
  await seed(page, [queued('h-1', 'lecture-01', 1), queued('h-2', 'lecture-02', 2), stored('deck', 'd-1')]);
  const batch = page.locator('.row').filter({ hasText: 'Batch of 2 handouts' });
  const row = (title: string) => page.locator('.row').filter({ has: page.getByText(title, { exact: true }) });

  // A deck runs from its screen; its Library row stops it.
  await go(page, '#/tutoring?job=d-1');
  await page.getByRole('button', { name: /^Continue/ }).click();
  await expect.poll(() => models.asked).toBe(1);
  await go(page, '#/library');
  await row('CVS I').getByRole('button', { name: 'Stop CVS I' }).click();
  await expect(page.getByRole('status').filter({ hasText: /^Stopped/ })).toHaveCount(1);
  await expect(row('CVS I').getByRole('button', { name: 'Stop CVS I' })).toHaveCount(0);
  models.release();

  // The batch's Pause halts the Job it runs and starts no other.
  await batch.getByRole('button', { name: 'Resume the batch' }).click();
  await expect.poll(() => models.asked).toBe(2);
  await batch.getByRole('button', { name: 'Pause the batch' }).click();
  await expect(batch.getByRole('button', { name: 'Resume the batch' })).toBeVisible();
  models.release();
  await expect(row('lecture-01')).toContainText('Inventory and numbering is next');
  expect(models.asked).toBe(2);

  // Stop on a Job of a running batch stops that Job, and the batch goes on to the next one.
  await batch.getByRole('button', { name: 'Resume the batch' }).click();
  await expect.poll(() => models.asked).toBe(3);
  await row('lecture-01').getByRole('button', { name: 'Stop lecture-01' }).click();
  await expect.poll(() => models.asked).toBe(4);
  await expect(row('lecture-02')).toContainText('Running:');
  await batch.getByRole('button', { name: 'Stop the batch' }).click();
  models.release();
  models.release();
  await expect(batch).toContainText('0 still to run here');
  await expect(batch.getByRole('button', { name: /batch$/ })).toHaveCount(0);
  expect(models.asked).toBe(4);

  // After a reload both stopped Jobs still say so, and the batch has nothing left to run on its own.
  await page.reload();
  await expect(row('lecture-01')).toContainText('Stopped by you');
  await expect(row('lecture-02')).toContainText('Stopped by you');
  await expect(batch).toContainText('0 still to run here');
  await expect(row('CVS I')).toContainText('Stopped by you');
});
