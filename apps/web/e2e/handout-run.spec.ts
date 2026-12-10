import { readFileSync } from 'node:fs';
import { type Page, type Route, expect, test } from '@playwright/test';
import { CORS, DECK, anthropicRouter, connect, deckPdf, everShown, geminiJson, geminiRouter, holdDatabase, silenceModels } from './fixtures.ts';

const PLANNER = 'https://api.anthropic.com/**';
const base64 = (file: string) => readFileSync(new URL(`../public/samples/${file}`, import.meta.url)).toString('base64');

/** Slide numbers are read from the page images; the planner's provider is out of credit, so a run stops at its topic plan. */
async function mockModels(page: Page): Promise<string[]> {
  await connect(page);
  await page.route('https://generativelanguage.googleapis.com/**', async (route) => {
    const body = route.request().postDataJSON() as { contents: Array<{ parts: Array<{ text?: string }> }> };
    const asked = body.contents.flatMap((c) => c.parts).flatMap((p) => [...(p.text ?? '').matchAll(/^PDF page (\d+):$/gm)].map((m) => Number(m[1])));
    await route.fulfill({ json: geminiJson({ pages: asked.map((n) => ({ page: n, printed: n === 1 ? null : String(n) })) }), headers: CORS });
  });
  const planner: string[] = [];
  await page.route(PLANNER, async (route) => {
    planner.push(route.request().postData() ?? '');
    await route.fulfill({ status: 400, json: { type: 'error', error: { type: 'invalid_request_error', message: 'Your credit balance is too low to access the Anthropic API.' } }, headers: CORS });
  });
  return planner;
}

/** Keeps the planner waiting until `answer`, so a run stays in its topic plan Stage. */
async function holdPlanner(page: Page) {
  const waiting: Route[] = [];
  const hold = (route: Route) => void waiting.push(route);
  await page.route(PLANNER, hold);
  const answer = async () => {
    await page.unroute(PLANNER, hold);
    for (const route of waiting) await route.fallback();
  };
  return { waiting, answer };
}

/** Keeps a sample's PDF from arriving until `release`, so its handout stays in its read. */
async function holdSample(page: Page, id: string) {
  let release = () => {};
  const held = new Promise<void>((done) => (release = done));
  await page.route(new RegExp(`samples/${id}\\.pdf`), async (route) => {
    await held;
    await route.fallback();
  });
  return release;
}

/** Holds every lecture PDF this page reads from now on until `release`, as a slow phone holds a long one. */
async function holdRead(page: Page) {
  await page.evaluate(() => {
    const read = File.prototype.arrayBuffer;
    const held = new Promise<void>((done) => ((window as unknown as { releaseRead: () => void }).releaseRead = done));
    File.prototype.arrayBuffer = async function (this: File) {
      await held;
      return read.call(this);
    };
  });
  return () => page.evaluate(() => (window as unknown as { releaseRead: () => void }).releaseRead());
}

const handouts = (page: Page) =>
  page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((done) => { const open = indexedDB.open('synapse-jobs'); open.onsuccess = () => done(open.result); });
    return new Promise<number>((done) => { const count = db.transaction('jobs').objectStore('jobs').count(); count.onsuccess = () => done(count.result); });
  });

test('a Handout screen opened again during a run says why the run stopped', async ({ page }) => {
  const planner = await mockModels(page);
  const { waiting, answer } = await holdPlanner(page);
  await page.goto('#/handout');
  await page.getByRole('button', { name: 'Medicine' }).click();
  await expect.poll(() => waiting.length, { timeout: 30_000 }).toBe(1);

  // Leave for Home and open Handout ProMax again while the run waits for its topic plan.
  await page.goto('#/');
  await page.getByRole('link', { name: 'Start Handout ProMax' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('cardiac-cycle');
  await expect(page.getByRole('button', { name: /^Continue/ })).toHaveCount(0);

  await answer();
  await expect(page.getByRole('alert')).toContainText('Anthropic says this account has no credit left');
  await expect(page.getByRole('button', { name: 'Continue: Topic plan' })).toBeVisible();
  expect(planner).toHaveLength(1);
});

test('Continue after a stop shows no old reason while the turn runs, and the next stop shows only its own', async ({ page }) => {
  const planner = await mockModels(page);
  const offline = (route: Route) => route.abort('internetdisconnected');
  await page.route(PLANNER, offline);
  await page.goto('#/handout');
  await page.getByRole('button', { name: 'Medicine' }).click();
  await expect(page.getByRole('alert')).toContainText('Could not reach Anthropic', { timeout: 30_000 });

  await page.unroute(PLANNER, offline);
  const { waiting, answer } = await holdPlanner(page);
  await page.getByRole('button', { name: 'Continue: Topic plan' }).click();
  await expect.poll(() => waiting.length, { timeout: 30_000 }).toBe(1);
  await expect(page.getByRole('alert')).toHaveCount(0);

  // The planner answers that the account has no credit: that is the reason now, and the old one is gone.
  await answer();
  await expect(page.getByRole('alert')).toContainText('Anthropic says this account has no credit left');
  await expect(page.getByRole('alert')).not.toContainText('Could not reach');
  expect(planner).toHaveLength(1);
});

test('a sample tapped on Home while another sample loads starts nothing more', async ({ page }) => {
  const planner = await mockModels(page);
  let release = () => {};
  const held = new Promise<void>((done) => (release = done));
  await page.route(/samples\/cardiac-cycle\.pdf/, async (route) => {
    await held;
    await route.fallback();
  });
  await page.goto('#/');
  await page.getByRole('link', { name: 'Try the Medicine sample handout' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Loading' })).toHaveText('Loading the Medicine sample…');
  await page.goBack();
  await page.getByRole('link', { name: 'Try the Physics sample handout' }).click();
  await expect.soft(page.getByRole('status').filter({ hasText: 'not started' })).toHaveText('Another handout is still loading, so the Physics sample was not started.');
  // Nor can this screen's form start one meanwhile.
  await expect(page.getByRole('button', { name: 'Biology' })).toBeDisabled();
  release();

  // The Medicine sample's run reaches the planner, which has no credit, and stops.
  await expect(page.getByRole('alert')).toContainText('Anthropic says this account has no credit left', { timeout: 30_000 });
  await expect.poll(() => planner.some((body) => body.includes(base64('cardiac-cycle.pdf'))), { timeout: 30_000 }).toBe(true);
  expect(await handouts(page)).toBe(1);
  expect(planner).toHaveLength(1);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('cardiac-cycle');
});

test('a sample tapped on Home after a stop shows its own loading on the first screen, and no older reason', async ({ page }) => {
  const planner = await mockModels(page);
  await page.goto('#/');
  await page.getByRole('link', { name: 'Try the Medicine sample handout' }).click();
  await expect(page.getByRole('alert')).toContainText('Anthropic says this account has no credit left', { timeout: 30_000 });

  const release = await holdSample(page, 'laws-of-motion');
  await page.goto('#/');
  await page.getByRole('link', { name: 'Try the Physics sample handout' }).click();
  await expect(page.getByText('Loading the Physics sample…')).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
  // On a phone too, the first screen says what is happening.
  await expect(page.getByRole('status').filter({ hasText: 'Loading' })).toBeInViewport();

  release();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('laws-of-motion', { timeout: 30_000 });
  await expect(page.getByRole('alert')).toContainText('Anthropic says this account has no credit left');
  expect(planner).toHaveLength(2);
});

test('a new lecture read after a stop shows no older reason', async ({ page, browser }) => {
  const planner = await mockModels(page);
  await page.goto('#/handout');
  await page.getByRole('button', { name: 'Medicine' }).click();
  await expect(page.getByRole('alert')).toContainText('Anthropic says this account has no credit left', { timeout: 30_000 });

  await page.getByRole('button', { name: 'New handout' }).click();
  await page.getByLabel('Lecture PDF', { exact: true }).setInputFiles({ name: 'heme.pdf', mimeType: 'application/pdf', buffer: await deckPdf(browser) });
  const release = await holdRead(page);
  await page.getByRole('button', { name: 'Start the handout' }).click();
  await expect(page.getByText('Reading heme.pdf')).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);

  await release();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('heme', { timeout: 30_000 });
  await expect(page.getByRole('alert')).toContainText('Anthropic says this account has no credit left');
  expect(planner).toHaveLength(2);
});

test('an older Job opened while another handout is read shows its own state, not that read', async ({ page }) => {
  await mockModels(page);
  await page.goto('#/');
  await page.getByRole('link', { name: 'Try the Medicine sample handout' }).click();
  await expect(page.getByRole('alert')).toContainText('Anthropic says this account has no credit left', { timeout: 30_000 });

  const release = await holdSample(page, 'laws-of-motion');
  await page.goto('#/');
  await page.getByRole('link', { name: 'Try the Physics sample handout' }).click();
  await expect(page.getByText('Loading the Physics sample…')).toBeVisible();
  await page.goto('#/');
  await page.getByRole('link', { name: /^Open .*cardiac-cycle/ }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('cardiac-cycle');
  await expect(page.getByRole('alert')).toContainText('Anthropic says this account has no credit left');
  await expect(page.getByRole('button', { name: 'Continue: Topic plan' })).toBeVisible();
  await expect(page.getByText('Loading the Physics sample…')).toHaveCount(0);

  // The Physics handout is made out of sight; this screen stays on the Job it was opened for.
  release();
  await expect.poll(() => handouts(page), { timeout: 30_000 }).toBe(2);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('cardiac-cycle');
  await expect(page.getByRole('button', { name: 'Continue: Topic plan' })).toBeVisible();
});

test('a Handout screen opened again while a sample loads shows that handout once it is read, and offers no second sample', async ({ page }) => {
  const planner = await mockModels(page);
  const { waiting, answer } = await holdPlanner(page);
  const release = await holdSample(page, 'cardiac-cycle');
  await page.goto('#/');
  await page.getByRole('link', { name: 'Try the Medicine sample handout' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Loading' })).toHaveText('Loading the Medicine sample…');
  await page.goBack();
  await page.getByRole('link', { name: 'Start Handout ProMax' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Loading' })).toHaveText('Loading the Medicine sample…');
  await expect(page.getByRole('button', { name: 'Physics' })).toBeDisabled();

  // Read, the sample's Job plans; this screen shows it, so there is no form to start a second one from.
  release();
  await expect.poll(() => waiting.length, { timeout: 30_000 }).toBe(1);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('cardiac-cycle');
  await expect(page.getByRole('button', { name: 'Physics' })).toHaveCount(0);

  await answer();
  await expect(page.getByRole('alert')).toContainText('Anthropic says this account has no credit left');
  expect(await handouts(page)).toBe(1);
  expect(planner).toHaveLength(1);
});

test('a Handout screen that did not start a failed read says why it failed, and no Job is made', async ({ page }) => {
  // Two whole sample paths: more screens than any other test here, on a runner that is often busy.
  test.slow();
  const planner = await mockModels(page);
  // Each Medicine download waits until the test fails it, as flaky wifi does a moment after the tap.
  const downloads: Route[] = [];
  await page.route(/samples\/cardiac-cycle\.pdf/, (route) => void downloads.push(route));
  const lose = async (n: number) => {
    await expect.poll(() => downloads.length, { timeout: 30_000 }).toBe(n);
    await downloads[n - 1]!.fulfill({ status: 404 });
  };

  // Back from the Medicine sample for the Physics one: that screen started nothing, so it says why the Medicine read failed.
  await page.goto('#/');
  await page.getByRole('link', { name: 'Try the Medicine sample handout' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Loading' })).toHaveText('Loading the Medicine sample…');
  await page.goBack();
  await page.getByRole('link', { name: 'Try the Physics sample handout' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'not started' })).toHaveText('Another handout is still loading, so the Physics sample was not started.');
  await lose(1);
  await expect(page.getByRole('alert')).toHaveText('The Medicine sample did not load (HTTP 404).');
  await expect(page.getByRole('button', { name: 'Medicine' })).toBeEnabled();

  // The same from Handout ProMax opened on Home while the read runs.
  await page.goto('#/');
  await page.getByRole('link', { name: 'Try the Medicine sample handout' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Loading' })).toHaveText('Loading the Medicine sample…');
  await page.goto('#/');
  await page.getByRole('link', { name: 'Start Handout ProMax' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Loading' })).toHaveText('Loading the Medicine sample…');
  await lose(2);
  await expect(page.getByRole('alert')).toHaveText('The Medicine sample did not load (HTTP 404).');
  await expect(page.getByRole('button', { name: 'Medicine' })).toBeEnabled();
  expect(await handouts(page)).toBe(0);
  expect(planner).toHaveLength(0);
});

test('a screen reader hears a whole turn Stage by Stage, and nothing more after the last Stage’s step', async ({ page, browser }) => {
  test.slow();
  // Each text the live region takes, in order, as a screen reader hears it.
  await page.addInitScript(() => {
    const heard: string[] = [];
    (window as unknown as { heard: string[] }).heard = heard;
    new MutationObserver(() => {
      const said = document.querySelector('[aria-live]')?.textContent?.trim();
      if (said && said !== heard.at(-1)) heard.push(said);
    }).observe(document, { subtree: true, childList: true, characterData: true });
  });
  await connect(page);
  await page.route('https://generativelanguage.googleapis.com/**', geminiRouter(DECK));
  await page.route(PLANNER, anthropicRouter());
  await page.goto('#/handout');
  await page.getByLabel('Lecture PDF', { exact: true }).setInputFiles({ name: 'heme.pdf', mimeType: 'application/pdf', buffer: await deckPdf(browser) });
  await page.getByRole('button', { name: 'Start the handout' }).click();
  // The turn has ended once New handout can be pressed again; the live region is gone with it.
  await expect(page.getByRole('button', { name: 'New handout' })).toBeEnabled({ timeout: 60_000 });
  await expect(page.locator('[aria-live]')).toHaveCount(0);

  const heard = await page.evaluate(() => (window as unknown as { heard: string[] }).heard);
  expect(heard).toContain('Inventory and numbering…');
  expect(heard.at(-1)).toMatch(/^Checking claims: part (\d+) of \1$/);
  expect(heard).not.toContain('Running…');
});

const olderHandout = {
  id: 'h-older', kind: 'handout', title: 'An older handout', createdAt: '2026-01-01T00:00:00.000Z', done: [],
  source: { id: 'h-older', name: 'Older.pdf', pageCount: 1, pages: [{ page: 1, text: 'Heme', landscape: true }] },
};

test('a handout started before the saved handouts have loaded stays on screen when they load, and no older one shows', async ({ page, browser }) => {
  await connect(page);
  await silenceModels(page);
  const olderShown = await everShown(page, 'An older handout');
  const loadSavedHandouts = await holdDatabase(page, 'synapse-jobs', 'jobs', { [olderHandout.id]: olderHandout });
  await page.goto('#/handout');
  await page.getByLabel('Lecture PDF', { exact: true }).setInputFiles({ name: 'heme.pdf', mimeType: 'application/pdf', buffer: await deckPdf(browser) });
  // The saved handouts load while the lecture is still being read, as on a slow disk with a long PDF.
  const readLecture = await holdRead(page);
  await page.getByRole('button', { name: 'Start the handout' }).click();
  const reading = page.getByRole('status').filter({ hasText: 'Reading heme.pdf' });
  await expect(reading).toBeVisible();

  await loadSavedHandouts();
  await expect(reading).toBeVisible();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Handout ProMax™');
  await readLecture();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('heme', { timeout: 60_000 });
  expect(await olderShown()).toBe(false);
});

test('a lecture picked before the saved handouts have loaded stays in the form when they load', async ({ page, browser }) => {
  await connect(page);
  const olderShown = await everShown(page, 'An older handout');
  const loadSavedHandouts = await holdDatabase(page, 'synapse-jobs', 'jobs', { [olderHandout.id]: olderHandout });
  await page.goto('#/handout');
  await page.getByLabel('Lecture PDF', { exact: true }).setInputFiles({ name: 'heme.pdf', mimeType: 'application/pdf', buffer: await deckPdf(browser) });

  await loadSavedHandouts();
  await expect(page.getByRole('button', { name: 'Start the handout' })).toBeEnabled();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Handout ProMax™');
  expect(await olderShown()).toBe(false);
});

test('a sample tapped before the saved handouts have loaded stays on screen when they load, and no older handout shows', async ({ page }) => {
  await connect(page);
  await silenceModels(page);
  const olderShown = await everShown(page, 'An older handout');
  const loadSavedHandouts = await holdDatabase(page, 'synapse-jobs', 'jobs', { [olderHandout.id]: olderHandout });
  await page.goto('#/handout');
  await page.getByRole('button', { name: 'Medicine', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: /cardiac-cycle|Medicine/ })).toBeVisible({ timeout: 30_000 });

  await loadSavedHandouts();
  await expect(page.getByRole('heading', { level: 1 })).not.toHaveText('Handout ProMax™', { timeout: 60_000 });
  expect(await olderShown()).toBe(false);
});

test('a subject block chosen before the saved handouts have loaded stays when they load', async ({ page }) => {
  await connect(page);
  const olderShown = await everShown(page, 'An older handout');
  const loadSavedHandouts = await holdDatabase(page, 'synapse-jobs', 'jobs', { [olderHandout.id]: olderHandout });
  await page.goto('#/handout');
  const subject = page.getByLabel('Subject block (sets the accent colour)');
  await subject.selectOption({ index: 1 });
  const chosen = await subject.inputValue();

  await loadSavedHandouts();
  await expect(subject).toHaveValue(chosen);
  expect(await olderShown()).toBe(false);
});

test('a rule problem on the Summary pages is listed without a topic number', async ({ page, browser }) => {
  await connect(page);
  await page.route('https://generativelanguage.googleapis.com/**', geminiRouter(DECK));
  await page.route('https://api.anthropic.com/**', anthropicRouter());
  await page.goto('#/handout');
  await page.getByLabel('Lecture PDF', { exact: true }).setInputFiles({ name: 'heme_metabolism_2026.pdf', mimeType: 'application/pdf', buffer: await deckPdf(browser) });
  await page.getByRole('button', { name: 'Start the handout' }).click();
  await expect(page.locator('.step.done')).toHaveCount(6, { timeout: 60_000 });
  // The pages Stage leaves one problem on a topic page and one on the Summary pages, which belong to no topic.
  await page.evaluate(async () => {
    const { listJobs, saveJob } = await import(/* @vite-ignore */ '/knowsis/src/jobs.ts');
    const job = (await listJobs())[0];
    await saveJob({ ...job, issues: [{ stage: 'pages', topic: 1, message: 'A placeholder problem on a topic page.' }, { stage: 'pages', message: 'Summary pages: a placeholder problem.' }] });
  });
  await page.reload();
  const row = page.locator('.row').filter({ hasText: 'Bullets and citations' });
  await expect(row.getByText('Topic 1: A placeholder problem on a topic page.')).toBeVisible();
  await expect(row.getByText('Summary pages: a placeholder problem.', { exact: true })).toBeVisible();
  await expect(row).not.toContainText('Topic :');
});
