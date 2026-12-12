import { type Page, expect } from '@playwright/test';
import { CORS, connect, holdStore, openMenu, test } from './fixtures.ts';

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

/**
 * Starts a deck's run that a halt cannot end at once. A model call ends as soon as its Job is halted (#425), but work
 * that is no model call runs on to its next model call or save: here the plan Stage's read of the page images, which a
 * long write from elsewhere holds in IndexedDB, as a stalled disk would. The function returned lets the read land.
 */
async function startHeld(page: Page) {
  await page.getByRole('button', { name: /^Continue/ }).waitFor();
  const release = await holdStore(page, 'synapse-files', 'files');
  await page.getByRole('button', { name: /^Continue/ }).click();
  return release;
}

/** A finished lecture and a handout to check it against, as the Lecture screen's handout check needs. */
async function seedCheck(page: Page) {
  await page.goto('#/library');
  await expect(page.getByRole('heading', { name: 'Library' })).toBeVisible();
  await page.evaluate(async (at) => {
    const { putFile, saveJob, saveLecture } = await import(/* @vite-ignore */ '/knowsis/src/jobs.ts');
    const pages = [{ page: 1, text: 'Ca raises the threshold potential', landscape: true }];
    const segments = [{ start: 905, end: 910, text: 'hypercalcemia ก็จะ block excitability' }];
    await saveJob({ id: 'h-cvs', kind: 'handout', title: 'CVS handout', createdAt: at, source: { id: 'src-cvs', name: 'cvs.pdf', pageCount: 1, pages }, papers: [], done: [] } as never);
    await putFile('full:h-cvs:1', new Uint8Array([255, 216, 255, 217]));
    await saveLecture({
      id: 'l-check', kind: 'lecture', createdAt: at, source: 'file', url: 'session.mp4', title: 'CVS EP.1', durationSec: 1500, done: ['transcribe', 'analyze'], windowsDone: 0, segments,
      analysis: { title: 'CVS EP.1', overview: 'ติว CVS', topics: [], youtube: { intro: 'ติว CVS', chapters: [{ time: '00:00:00', title: 'Intro' }], hashtags: [] }, issues: [], summary: [], quiz: [], glossary: [] },
      lecture: { version: 1, source: { title: 'CVS EP.1', durationSec: 1500, language: 'th' }, chapters: [], summary: { overview: '', bullets: [] }, quiz: [], flags: [], provenance: { models: {}, createdAt: at }, segments },
      reviews: [], log: [],
    } as never);
  }, at);
}
/** Starts the handout check on the Lecture screen. */
async function startCheck(page: Page) {
  await go(page, '#/lecture?job=l-check');
  await page.getByRole('button', { name: /^Flags/ }).click();
  await page.getByLabel('Handout to check against').selectOption('h-cvs');
  await page.getByRole('button', { name: 'Check against this handout' }).click();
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
    // A part-way Job reads as part-way: nothing stored says a person paused it, and many a part-way Job nobody paused.
    await openMenu(page);
    await expect(page.getByRole('navigation', { name: 'Recent' }).getByRole('link', { name: new RegExp(`^${title}, [^,]+, \\d+ of \\d+ Stages done$`) })).toBeVisible();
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

// Home's Continue rows and Recent's rows have no Pause or Stop of their own (#421). A running Job's row is a link to the
// Job's screen, which has them, so each kind of Job is checked from both rows.
for (const kind of Object.keys(JOBS) as Kind[]) {
  const { screen, title } = JOBS[kind];
  test(`from Home's Continue row and from Recent, a running ${kind} opens its screen with Pause and Stop`, async ({ page }) => {
    const models = await holdModels(page);
    await connect(page);
    await seed(page, [stored(kind, 'x-1')]);
    await go(page, `#/${screen}?job=x-1`);
    await page.getByRole('button', { name: /^Continue/ }).click();
    await expect.poll(() => models.asked).toBe(1);

    // Home lists the running Job with Open, which leads to the buttons.
    await go(page, '#/');
    await page.getByRole('link', { name: `Open ${title}` }).click();
    await expect(page).toHaveURL(new RegExp(`#/${screen}\\?job=x-1$`));
    await expect(page.getByRole('button', { name: `Pause ${title}` })).toBeVisible();
    await expect(page.getByRole('button', { name: `Stop ${title}` })).toBeVisible();

    // So does its row in Recent, from another screen.
    await go(page, '#/guide');
    await openMenu(page);
    await page.getByRole('navigation', { name: 'Recent' }).getByRole('link', { name: new RegExp(`^${title}, [^,]+, running`) }).click();
    await expect(page).toHaveURL(new RegExp(`#/${screen}\\?job=x-1$`));
    await page.getByRole('button', { name: `Stop ${title}` }).click();
    await expect(page.getByRole('status').filter({ hasText: /^Stopped/ })).toBeVisible();
    models.release();
  });
}

test("from Home and Recent, a running Job of a batch opens its own screen with Pause and Stop, and the batch's own buttons stay in the Library", async ({ page }) => {
  const models = await holdModels(page);
  await connect(page);
  const queued = (id: string, title: string, minute: number) => stored('handout', id, { title, batch: 'b-1', createdAt: `2026-12-11T10:0${minute}:00.000Z` });
  await seed(page, [queued('h-1', 'lecture-01', 1), queued('h-2', 'lecture-02', 2)]);
  // The Library read its Jobs before the seed stored them.
  await page.reload();
  await page.locator('.row').filter({ hasText: 'Batch of 2 handouts' }).getByRole('button', { name: 'Resume the batch' }).click();
  await expect.poll(() => models.asked).toBe(1);

  await go(page, '#/');
  await page.getByRole('link', { name: 'Open lecture-01' }).click();
  await expect(page.getByRole('button', { name: 'Pause lecture-01' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Stop lecture-01' })).toBeVisible();
  // A batch is no row of Home or Recent, so there is no batch button on the Job's screen.
  await expect(page.getByRole('button', { name: /the batch$/ })).toHaveCount(0);

  await go(page, '#/guide');
  await openMenu(page);
  await page.getByRole('navigation', { name: 'Recent' }).getByRole('link', { name: /^lecture-01, [^,]+, running/ }).click();
  await expect(page.getByRole('button', { name: 'Stop lecture-01' })).toBeVisible();

  // The batch's Stop stays on its Library row, and halts the Job that runs.
  await go(page, '#/library');
  await page.locator('.row').filter({ hasText: 'Batch of 2 handouts' }).getByRole('button', { name: 'Stop the batch' }).click();
  models.release();
  await expect(page.locator('.row').filter({ hasText: 'Batch of 2 handouts' }).getByRole('status')).toHaveText('Stopped. The batch starts no other Job until you resume it, and not the one you stopped.');
});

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
  // The row has no Start again of its own: its line says where the Job is started again.
  await expect(row('CVS I').getByRole('status')).toHaveText('Stopped. Nothing continues it until you start it again on its screen.');
  await expect(row('CVS I').getByRole('button', { name: 'Stop CVS I' })).toHaveCount(0);
  models.release();

  // The batch's Pause halts the Job it runs and starts no other.
  await batch.getByRole('button', { name: 'Resume the batch' }).click();
  await expect.poll(() => models.asked).toBe(2);
  await batch.getByRole('button', { name: 'Pause the batch' }).click();
  await expect(batch.getByRole('button', { name: 'Resume the batch' })).toBeVisible();
  // The row's line names the row's own button, and the line of the Job it ran names the same one, as that row has no Continue.
  await expect(batch.getByRole('status')).toHaveText('Paused. Resume the batch takes it up where it was.');
  await expect(row('lecture-01').getByRole('status')).toHaveText('Paused. Resume the batch takes it up at the Stage it was in.');
  models.release();
  await expect(row('lecture-01')).toContainText('Inventory and numbering is next');
  expect(models.asked).toBe(2);

  // Stop on a Job of a running batch stops that Job, and the batch goes on to the next one.
  await batch.getByRole('button', { name: 'Resume the batch' }).click();
  await expect.poll(() => models.asked).toBe(3);
  await row('lecture-01').getByRole('button', { name: 'Stop lecture-01' }).click();
  await expect(row('lecture-01').getByRole('status')).toHaveText('Stopped. The batch passes it over until you start it again on its screen.');
  await expect.poll(() => models.asked).toBe(4);
  await expect(row('lecture-02')).toContainText('Running:');
  await batch.getByRole('button', { name: 'Stop the batch' }).click();
  models.release();
  models.release();
  await expect(batch).toContainText('0 still to run here');
  await expect(batch.getByRole('button', { name: /batch$/ })).toHaveCount(0);
  await expect(batch.getByRole('status')).toHaveText('Stopped. The batch starts no other Job until you resume it, and not the one you stopped.');
  expect(models.asked).toBe(4);

  // After a reload both stopped Jobs still say so, and the batch has nothing left to run on its own.
  await page.reload();
  await expect(row('lecture-01')).toContainText('Stopped by you');
  await expect(row('lecture-02')).toContainText('Stopped by you');
  await expect(batch).toContainText('0 still to run here');
  await expect(row('CVS I')).toContainText('Stopped by you');
});

test('while a Pause or a Stop ends, the button pressed says so, and the line says only how the run ended', async ({ page }) => {
  const models = await holdModels(page);
  await connect(page);
  await seed(page, [stored('deck', 'x-1')]);
  await go(page, '#/tutoring?job=x-1');
  const release = await startHeld(page);
  const said = page.getByRole('status').filter({ hasText: /^(Paused|Stopped)/ });

  // Pause waits for the read in hand: its button says so and takes no second press, and Stop can still be pressed.
  await page.getByRole('button', { name: 'Pause CVS I' }).click();
  const pausing = page.getByRole('button', { name: 'Pausing CVS I' });
  await expect(pausing).toHaveText('Pausing…');
  await expect(pausing).toBeVisible();
  await expect(pausing).toBeDisabled();
  await expect(pausing).toBeFocused();
  await expect(said).toHaveCount(0);
  const stop = page.getByRole('button', { name: 'Stop CVS I' });
  await expect(stop).toBeEnabled();
  await stop.click();
  const stopping = page.getByRole('button', { name: 'Stopping CVS I' });
  await expect(stopping).toHaveText('Stopping…');
  await expect(stopping).toBeDisabled();
  await expect(said).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^(Continue|Start again)/ })).toHaveCount(0);

  // Once the read lands, the run ends before its first model request, and the line says how.
  await release();
  await expect(said).toHaveText('Stopped. Nothing continues it until you start it again.');
  await expect(page.getByRole('button', { name: /^Start again/ })).toBeFocused();
  expect(models.asked).toBe(0);
});

test('Stop pressed while a Pause is still ending wins: the Job ends stopped, and stays stopped after a reload', async ({ page }) => {
  const models = await holdModels(page);
  await connect(page);
  await seed(page, [stored('deck', 'x-1'), stored('deck', 'y-1', { course: 'Neuro I', createdAt: '2026-12-10T10:00:00.000Z' })]);
  await go(page, '#/tutoring?job=x-1');
  const release = await startHeld(page);
  await page.getByRole('button', { name: 'Pause CVS I' }).click();
  await expect(page.getByRole('button', { name: 'Pausing CVS I' })).toBeVisible();
  await page.getByRole('button', { name: 'Stop CVS I' }).click();
  await release();

  const again = page.getByRole('button', { name: /^Start again/ });
  await expect(again).toBeFocused();
  await expect(page.getByRole('status').filter({ hasText: /^(Paused|Stopped)/ })).toHaveText('Stopped. Nothing continues it until you start it again.');
  await page.reload();
  await expect(again).toBeVisible();
  await expect(page.getByText('Stopped by you', { exact: true })).toBeVisible();
  await go(page, '#/');
  await expect(page.getByRole('link', { name: 'Open Neuro I' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Open CVS I' })).toHaveCount(0);
  expect(models.asked).toBe(0);
});

test('Stop on the handout check of a finished lecture stops the check and leaves the lecture finished', async ({ page }) => {
  const models = await holdModels(page);
  await connect(page);
  await seedCheck(page);
  await startCheck(page);
  await expect.poll(() => models.asked).toBe(1);
  await page.getByRole('button', { name: 'Stop CVS EP.1' }).click();

  // The screen says the check stopped, where the keyboard now is; the lecture has no Stage left, so nothing marks it.
  const said = page.getByRole('status').filter({ hasText: /check/ });
  await expect(said).toHaveText('The check is stopped. Check against this handout takes it up where it left off.');
  await expect(said).toBeFocused();
  await expect(page.getByText('Stopped by you', { exact: true })).toHaveCount(0);
  models.release();
  const mark = () => page.evaluate(async () => (await (await import(/* @vite-ignore */ '/knowsis/src/jobs.ts')).listLectures()).find((j: { id: string }) => j.id === 'l-check')?.stopped);
  expect(await mark()).toBeUndefined();

  // Home offers it as before, and the Library counts it as a finished lecture.
  await page.reload();
  await expect(page.getByRole('heading', { name: 'CVS EP.1' })).toBeVisible();
  await expect(page.getByText('Stopped by you', { exact: true })).toHaveCount(0);
  await go(page, '#/');
  await expect(page.getByRole('link', { name: 'Open CVS EP.1' })).toBeVisible();
  await go(page, '#/library');
  const row = page.locator('.row').filter({ hasText: 'CVS EP.1' });
  await expect(row).toContainText('2 of 2 Stages done');
  await expect(row).not.toContainText('Stopped by you');
});

test("Pause and Stop on the handout check from the lecture's Library row say the check's own words, and mark nothing", async ({ page }) => {
  const models = await holdModels(page);
  await connect(page);
  await seedCheck(page);
  const row = page.locator('.row').filter({ hasText: 'CVS EP.1' });

  // The row has no Continue, and the lecture no Stage left: the line names the check's own button and where it is.
  await startCheck(page);
  await expect.poll(() => models.asked).toBe(1);
  await go(page, '#/library');
  await row.getByRole('button', { name: 'Pause CVS EP.1' }).click();
  await expect(row.getByRole('status')).toHaveText("The check is paused. Check against this handout, under the lecture's Flags, takes it up where it left off.");
  models.release();

  await startCheck(page);
  await expect.poll(() => models.asked).toBe(2);
  await go(page, '#/library');
  await row.getByRole('button', { name: 'Stop CVS EP.1' }).click();
  await expect(row.getByRole('status')).toHaveText("The check is stopped. Check against this handout, under the lecture's Flags, takes it up where it left off.");
  models.release();
  await page.reload();
  await expect(row).toContainText('2 of 2 Stages done');
  await expect(row).not.toContainText('Stopped by you');
});

test('after the batch is stopped, Approve plan approves that plan and runs nothing; only Resume the batch runs it', async ({ page }) => {
  const models = await holdModels(page);
  await connect(page);
  const queued = (id: string, title: string, minute: number, extra: object = {}) => stored('handout', id, { title, batch: 'b-1', createdAt: `2026-12-11T10:0${minute}:00.000Z`, ...extra });
  // A Job whose topic plan waits for the person, with what its Pages Stage reads.
  const planned = {
    done: ['inventory', 'plan'],
    numbering: { source: 'slides', labels: { 1: '1' }, unreadable: [], doubts: [] },
    plan: { lecture: null, topics: [{ title: 'Heme', from: 1, to: 1 }], skipped: [] },
    pages: [null],
  };
  await seed(page, [queued('h-1', 'lecture-01', 1), queued('h-2', 'lecture-02', 2, planned)]);
  // The Library read its Jobs before the seed stored them.
  await page.reload();
  const batch = page.locator('.row').filter({ hasText: 'Batch of 2 handouts' });
  const row = (title: string) => page.locator('.row').filter({ has: page.getByText(title, { exact: true }) });

  await batch.getByRole('button', { name: 'Resume the batch' }).click();
  await expect.poll(() => models.asked).toBe(1);
  await batch.getByRole('button', { name: 'Stop the batch' }).click();
  await expect(batch.getByRole('status')).toHaveText('Stopped. The batch starts no other Job until you resume it, and not the one you stopped.');
  models.release();

  // Approve plan approves that plan only: the batch stays stopped, and the screen says what runs it now.
  await row('lecture-02').getByRole('button', { name: 'Approve the topic plan of lecture-02' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'is approved' })).toHaveText('The topic plan of “lecture-02” is approved. The batch is stopped, so Resume the batch runs it.');
  await expect(row('lecture-02')).toContainText('Queued: Past-paper pool is next');
  await expect(batch.getByText('Running', { exact: true })).toHaveCount(0);
  expect(models.asked).toBe(1);

  // Resume the batch runs the approved Job, and not the one the person stopped.
  await batch.getByRole('button', { name: 'Resume the batch' }).click();
  await expect.poll(() => models.asked).toBe(2);
  await expect(row('lecture-02')).toContainText('Running: Pages');
  await expect(row('lecture-01')).toContainText('Stopped by you');
});
