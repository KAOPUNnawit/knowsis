import { type Page, type Route, expect, test } from '@playwright/test';
import { CORS, DECK, anthropicRouter, claudeJson, connect, deckPdf, geminiRouter } from './fixtures.ts';

test.setTimeout(300_000);

const NAMES = Array.from({ length: 12 }, (_, i) => `lecture-${String(i + 1).padStart(2, '0')}`);
const row = (page: Page, name: string) => page.locator('.row').filter({ has: page.getByText(name, { exact: true }) });

/** Counts every model call the handout makes, by kind. The third topic plan fails, as a provider outage would. */
function recordedModels(page: Page, opts: { crashOnSecondTopic2: boolean }) {
  const calls = { numbering: 0, verify: 0, plan: 0, page: [0, 0, 0, 0], aborted: 0 };
  const gemini = geminiRouter(DECK);
  const claude = anthropicRouter({ 2: 'Lead inhibits [[⟨ALA synthase⟩]] (contradict).' });
  const ready = (async () => {
    await page.route('https://generativelanguage.googleapis.com/**', (route: Route) => {
      calls[(route.request().postData() ?? '').includes('Return one verdict for every claim') ? 'verify' : 'numbering']++;
      return gemini(route);
    });
    await page.route('https://api.anthropic.com/**', async (route: Route) => {
      const raw = route.request().postData() ?? '';
      if (raw.includes('planning a follow-along lecture handout')) {
        if (++calls.plan === 3) {
          return route.fulfill({ status: 400, json: { type: 'error', error: { type: 'invalid_request_error', message: 'Your credit balance is too low to access the Anthropic API.' } }, headers: CORS });
        }
        return route.fulfill({ json: claudeJson(PLAN), headers: CORS });
      }
      const topic = Number(/Write the page for topic (\d+)/.exec(raw)?.[1] ?? 0);
      if (topic) calls.page[topic]!++;
      if (topic === 2 && opts.crashOnSecondTopic2 && calls.page[2] === 2) {
        // The tab closes while the second Job is writing its second topic: the first topic is saved, the second is lost in flight.
        calls.aborted++;
        // The reload is over once the new page is there: the test ends before a slow font lets it finish loading.
        void page.reload({ waitUntil: 'commit' });
        return route.abort().catch(() => {});
      }
      return claude(route);
    });
  })();
  return { calls, ready };
}

const PLAN = {
  lecture: { title: 'Heme metabolism', course: 'Hematology · Year 2', lecturer: null, date: null },
  topics: [
    { title: 'Heme structure and roles', from: 2, to: 3 },
    { title: 'Synthesis and its rate-limiting step', from: 4, to: 5 },
    { title: 'Porphyrias and lead poisoning', from: 6, to: 7 },
  ],
  skipped: [{ page: 1, reason: 'Title page' }, { page: 8, reason: 'References' }],
};

test('queues 12 lecture PDFs, stops each Job at its plan and Review, keeps going past a failure, and resumes after a restart without paying twice', async ({ page, browser }) => {
  await connect(page);
  const models = recordedModels(page, { crashOnSecondTopic2: true });
  await models.ready;
  const { calls } = models;
  const pdf = await deckPdf(browser);

  await page.goto('#/handout');
  await page.getByLabel('Lecture PDF', { exact: true }).setInputFiles(NAMES.map((name) => ({ name: `${name}.pdf`, mimeType: 'application/pdf', buffer: pdf })));
  await page.getByRole('button', { name: 'Queue 12 handouts' }).click();

  // Every Job is read, numbered and planned one at a time. The third plan fails, and the fourth Job is planned anyway.
  await expect(page.getByText('Batch of 12 handouts')).toBeVisible({ timeout: 60_000 });
  const waiting = page.getByText('Waiting for you to approve the topic plan');
  await expect(waiting).toHaveCount(11, { timeout: 180_000 });
  await expect(row(page, 'lecture-03')).toContainText('Stopped at Topic plan: Anthropic says this account has no credit left');
  await expect(row(page, 'lecture-04')).toContainText('Waiting for you to approve the topic plan');
  await expect(page.getByText('1 still to run here, 11 waiting for you')).toBeVisible();
  expect(calls).toMatchObject({ numbering: 12, plan: 12, verify: 0, page: [0, 0, 0, 0] });

  // The tutor approves two plans. The first runs to its Review; the tab closes while the second writes its second topic.
  await page.getByRole('button', { name: 'Approve the topic plan of lecture-01' }).click();
  await page.getByRole('button', { name: 'Approve the topic plan of lecture-02' }).click();
  await expect(row(page, 'lecture-01')).toContainText('Waiting for you to review 1 flag', { timeout: 120_000 });
  await expect.poll(() => calls.aborted, { timeout: 120_000 }).toBe(1);
  const verifiedOnce = calls.verify;
  expect(verifiedOnce).toBeGreaterThan(0);

  // After the restart the Library says what each Job needs, and nothing runs until the tutor resumes the batch.
  await expect(page.getByRole('button', { name: 'Resume the batch' })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText('2 still to run here, 10 waiting for you')).toBeVisible();
  await expect(row(page, 'lecture-01')).toContainText('Waiting for you to review 1 flag');
  await expect(row(page, 'lecture-02')).toContainText('Queued: Pages is next');
  await expect(row(page, 'lecture-03')).toContainText('Queued: Topic plan is next');
  await expect(row(page, 'lecture-05')).toContainText('Waiting for you to approve the topic plan');
  expect(calls.plan).toBe(12);

  await page.getByRole('button', { name: 'Resume the batch' }).click();
  await expect(row(page, 'lecture-02')).toContainText('Waiting for you to review 1 flag', { timeout: 120_000 });
  await expect(row(page, 'lecture-03')).toContainText('Waiting for you to approve the topic plan', { timeout: 60_000 });
  await expect(page.getByRole('button', { name: 'Resume the batch' })).toHaveCount(0);

  // Each Stage was paid once per Job: numbering 12, plans 12 and the one retry, each topic page twice (two Jobs) plus the lost call.
  expect(calls).toMatchObject({ numbering: 12, plan: 13, verify: 2 * verifiedOnce, page: [0, 2, 3, 2] });

  // The Flags belong to their own Job: its Review has one Flag, and the other Jobs have none.
  await row(page, 'lecture-02').getByRole('link', { name: 'Open' }).click();
  await expect(page.getByRole('link', { name: 'Review 1 flag', exact: true })).toBeVisible();
});

test('a second tab does not run a batch the first tab holds', async ({ page, context }) => {
  await connect(page);
  let calls = 0;
  for (const host of ['https://generativelanguage.googleapis.com/**', 'https://api.anthropic.com/**']) await page.route(host, (route) => (calls++, route.abort()));
  await page.goto('#/library');
  await page.evaluate(async () => {
    const { saveJob } = await import(/* @vite-ignore */ '/knowsis/src/jobs.ts');
    await saveJob({
      id: 'h-lock1', kind: 'handout', title: 'Heme', createdAt: new Date().toISOString(), batch: 'b-lock', done: [],
      source: { id: 'h-lock1', name: 'heme.pdf', pageCount: 1, pages: [{ page: 1, text: 'Heme', landscape: true }] },
    } as never);
    void navigator.locks.request('knowsis-batch-b-lock', () => new Promise(() => {}));
  });

  const other = await context.newPage();
  await other.goto('#/library');
  await other.getByRole('button', { name: 'Resume the batch' }).click();
  await expect(other.getByRole('status')).toHaveText('This batch is running in another tab of Knowsis.');
  expect(calls).toBe(0);
});

type CallCounts = { numbering: number; plan: number; page: number[]; summary: number; hooks: number; verify: number };
const ZERO: CallCounts = { numbering: 0, plan: 0, page: [0, 0, 0, 0], summary: 0, hooks: 0, verify: 0 };

async function delayedModels(page: Page, delay: number, holdFirst?: Promise<void>): Promise<CallCounts> {
  const calls: CallCounts = { numbering: 0, plan: 0, page: [0, 0, 0, 0], summary: 0, hooks: 0, verify: 0 };
  const gemini = geminiRouter(DECK);
  const claude = anthropicRouter({ 2: 'Lead inhibits [[⟨ALA synthase⟩]] (contradict).' });
  const wait = () => new Promise((ok) => setTimeout(ok, delay));
  await page.route('https://generativelanguage.googleapis.com/**', async (route: Route) => {
    const isVerify = (route.request().postData() ?? '').includes('Return one verdict for every claim');
    calls[isVerify ? 'verify' : 'numbering']++;
    if (!isVerify && calls.numbering === 1 && holdFirst) await holdFirst;
    await wait();
    return gemini(route).catch(() => {});
  });
  await page.route('https://api.anthropic.com/**', async (route: Route) => {
    const raw = route.request().postData() ?? '';
    const topic = Number(/Write the page for topic (\d+)/.exec(raw)?.[1] ?? 0);
    if (raw.includes('planning a follow-along lecture handout')) calls.plan++;
    else if (topic) calls.page[topic]!++;
    else if (raw.includes('writing the Summary pages')) calls.summary++;
    else if (raw.includes('Netflix-based learning')) calls.hooks++;
    await wait();
    return claude(route).catch(() => {});
  });
  return calls;
}

async function settle(...all: CallCounts[]) {
  let last = '';
  for (;;) {
    const now = JSON.stringify(all);
    if (now === last) return;
    last = now;
    await new Promise((ok) => setTimeout(ok, 3500));
  }
}

const pdfFiles = (pdf: Buffer, names: string[]) => names.map((name) => ({ name: `${name}.pdf`, mimeType: 'application/pdf', buffer: pdf }));

test('same tab: opening a running batch Job never starts a second runner', async ({ page, browser }) => {
  await connect(page);
  let release!: () => void;
  const hold = new Promise<void>((ok) => (release = ok));
  const calls = await delayedModels(page, 100, hold);
  const pdf = await deckPdf(browser);
  await page.goto('#/handout');
  await page.getByLabel('Lecture PDF', { exact: true }).setInputFiles(pdfFiles(pdf, ['lecture-01', 'lecture-02']));
  await page.getByRole('button', { name: 'Queue 2 handouts' }).click();
  await expect(row(page, 'lecture-01')).toContainText('Running:', { timeout: 60_000 });

  await row(page, 'lecture-01').getByRole('link', { name: 'Open' }).click();
  await expect(page.getByRole('heading', { name: 'lecture-01' })).toBeVisible();
  const cont = page.getByRole('button', { name: /^Continue:/ });
  const sawLiveProgress = await page.locator('section.now').isVisible();
  if (await cont.isVisible()) await cont.click();
  const sawNotice = await page.getByRole('status').isVisible();
  release();

  await page.evaluate(() => (location.hash = '#/library'));
  await expect(row(page, 'lecture-02')).toContainText('Waiting for you to approve the topic plan', { timeout: 120_000 });
  await settle(calls);

  expect(calls).toEqual({ numbering: 2, plan: 2, page: [0, 0, 0, 0], summary: 0, hooks: 0, verify: 0 });
  expect(sawLiveProgress || sawNotice).toBe(true);
});

test('same tab: Continue on a waiting plan while the batch runner plans others pays each Stage once', async ({ page, browser }) => {
  await connect(page);
  const calls = await delayedModels(page, 1200);
  const pdf = await deckPdf(browser);
  await page.goto('#/handout');
  await page.getByLabel('Lecture PDF', { exact: true }).setInputFiles(pdfFiles(pdf, ['lecture-01', 'lecture-02', 'lecture-03']));
  await page.getByRole('button', { name: 'Queue 3 handouts' }).click();
  await expect(row(page, 'lecture-01')).toContainText('Waiting for you to approve the topic plan', { timeout: 90_000 });
  await expect(row(page, 'lecture-02')).toContainText('Running:');

  await row(page, 'lecture-01').getByRole('link', { name: 'Open' }).click();
  await page.getByRole('button', { name: /^Continue:/ }).click();
  await expect(page.getByRole('link', { name: /^Review \d+ flags?$/ })).toBeVisible({ timeout: 150_000 });
  await page.evaluate(() => (location.hash = '#/library'));
  await expect(row(page, 'lecture-03')).toContainText('Waiting for you to approve the topic plan', { timeout: 150_000 });
  await settle(calls);

  expect(calls).toEqual({ numbering: 3, plan: 3, page: [0, 1, 1, 1], summary: 1, hooks: 1, verify: 4 });
});

test('two tabs: Continue in a second tab on a running batch Job makes zero model calls', async ({ page, context, browser }) => {
  await connect(page);
  let release!: () => void;
  const hold = new Promise<void>((ok) => (release = ok));
  const a = await delayedModels(page, 100, hold);
  const other = await context.newPage();
  const b = await delayedModels(other, 100);
  const pdf = await deckPdf(browser);

  await page.goto('#/handout');
  await page.getByLabel('Lecture PDF', { exact: true }).setInputFiles(pdfFiles(pdf, ['lecture-01', 'lecture-02']));
  await page.getByRole('button', { name: 'Queue 2 handouts' }).click();
  await expect(row(page, 'lecture-01')).toContainText('Running:', { timeout: 60_000 });

  await other.goto('#/library');
  await row(other, 'lecture-01').getByRole('link', { name: 'Open' }).click();
  await other.getByRole('button', { name: /^Continue:/ }).click();
  await expect(other.getByRole('status')).toHaveText('This handout is already running in another tab of Knowsis.');
  release();
  await expect(row(page, 'lecture-02')).toContainText('Waiting for you to approve the topic plan', { timeout: 120_000 });
  await settle(a, b);

  expect(b).toEqual(ZERO);
  expect(a).toEqual({ numbering: 2, plan: 2, page: [0, 0, 0, 0], summary: 0, hooks: 0, verify: 0 });
});

test('two tabs: stale Approve plan after Review makes zero calls and keeps the Review', async ({ page, context, browser }) => {
  await connect(page);
  const a = await delayedModels(page, 200);
  const pdf = await deckPdf(browser);

  await page.goto('#/handout');
  await page.getByLabel('Lecture PDF', { exact: true }).setInputFiles(pdfFiles(pdf, ['lecture-01', 'lecture-02']));
  await page.getByRole('button', { name: 'Queue 2 handouts' }).click();
  await expect(page.getByText('Waiting for you to approve the topic plan')).toHaveCount(2, { timeout: 90_000 });

  const other = await context.newPage();
  const b = await delayedModels(other, 200);
  await other.goto('#/library');
  await expect(other.getByRole('button', { name: 'Approve the topic plan of lecture-01' })).toBeVisible();

  await page.getByRole('button', { name: 'Approve the topic plan of lecture-01' }).click();
  await expect(row(page, 'lecture-01')).toContainText('Waiting for you to review 1 flag', { timeout: 90_000 });
  await row(page, 'lecture-01').getByRole('link', { name: 'Open' }).click();
  await page.getByRole('link', { name: 'Review 1 flag', exact: true }).click();
  await page.getByLabel('Your name, for the review log').fill('Tutor Ploy');
  await page.locator('body').click({ position: { x: 5, y: 5 } });
  await page.keyboard.press('r');
  await expect(page.locator('.flag').filter({ hasText: 'Rejected' })).toHaveCount(1);
  await page.goto('#/library');
  await expect(row(page, 'lecture-01')).toContainText('Waiting for you to publish it');

  await other.getByRole('button', { name: 'Approve the topic plan of lecture-01' }).click();
  await expect(row(other, 'lecture-01')).toContainText(/Waiting for you to (review|publish)/, { timeout: 90_000 });
  await settle(a, b);
  await page.reload();
  const saved = await page.evaluate(async () => {
    const { listJobs } = await import(/* @vite-ignore */ '/knowsis/src/jobs.ts');
    const job = (await listJobs()).find((j: { title: string }) => j.title === 'lecture-01');
    return { done: job.done, reviews: job.reviews.length, flags: job.flags.length };
  });

  expect({ b, reviews: saved.reviews, flags: saved.flags }).toEqual({ b: ZERO, reviews: 1, flags: 1 });
  expect(a).toEqual({ numbering: 2, plan: 2, page: [0, 1, 1, 1], summary: 1, hooks: 1, verify: 4 });
  await expect(row(page, 'lecture-01')).toContainText('1 of 1 flags reviewed');
  await expect(row(page, 'lecture-01')).toContainText('Waiting for you to publish it');
});
