import { type Page, type Route, expect, test } from '@playwright/test';
import { CORS, DECK, HEME_PLAN, claudeJson, connect, deckPdf, geminiJson, geminiRouter, openMenu } from './fixtures.ts';

const PLANNER = 'https://api.anthropic.com/**';
const NO_CREDIT = { type: 'error', error: { type: 'invalid_request_error', message: 'Your credit balance is too low to access the Anthropic API.' } };
type Shown = { title: string; options: { body?: string; tag?: string } };
type Fake = Window & { __shown: Shown[]; __made: Array<{ onclick?: () => void; closed?: boolean }>; __hidden: boolean };

/** A Notification the page can show, and a tab the test can hide, before the app loads. `permission: null` is a browser without the API. */
async function fakeBrowser(page: Page, permission: string | null = 'default') {
  await page.addInitScript((initial) => {
    const w = window as unknown as Fake & { Notification?: unknown };
    w.__shown = [];
    w.__made = [];
    w.__hidden = false;
    Object.defineProperty(document, 'hidden', { get: () => w.__hidden });
    Object.defineProperty(document, 'visibilityState', { get: () => (w.__hidden ? 'hidden' : 'visible') });
    if (initial === null) return;
    class FakeNotification {
      static permission = initial;
      static requestPermission() {
        FakeNotification.permission = 'granted';
        return Promise.resolve('granted');
      }
      onclick?: () => void;
      closed = false;
      constructor(title: string, options: { body?: string; tag?: string }) {
        w.__shown.push({ title, options });
        w.__made.push(this);
      }
      close() {
        this.closed = true;
      }
    }
    w.Notification = FakeNotification;
  }, permission);
}

/** Answers the page reads, and keeps the planner waiting until `answer`, so a sample's run stays in its topic plan Stage; it then ends with the planner out of credit. */
async function holdRun(page: Page) {
  await connect(page);
  await page.route('https://generativelanguage.googleapis.com/**', async (route) => {
    const body = route.request().postDataJSON() as { contents: Array<{ parts: Array<{ text?: string }> }> };
    const asked = body.contents.flatMap((c) => c.parts).flatMap((p) => [...(p.text ?? '').matchAll(/^PDF page (\d+):$/gm)].map((m) => Number(m[1])));
    await route.fulfill({ json: geminiJson({ pages: asked.map((n) => ({ page: n, printed: n === 1 ? null : String(n) })) }), headers: CORS });
  });
  const waiting: Route[] = [];
  await page.route(PLANNER, (route) => void waiting.push(route));
  return async () => {
    await expect.poll(() => waiting.length, { timeout: 30_000 }).toBe(1);
    await waiting[0]!.fulfill({ status: 400, json: NO_CREDIT, headers: CORS });
  };
}

const startSample = async (page: Page) => {
  await page.goto('#/');
  await page.getByRole('link', { name: 'Try the Medicine sample handout' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('cardiac-cycle');
  await openMenu(page);
};
/** The phone project is Android Chrome, which throws on `new Notification`: there the Studio offers nothing. */
const ANDROID = 'Android Chrome cannot show a page notification';
const android = (info: { project: { name: string } }) => info.project.name === 'phone';
const tell = (page: Page) => page.getByRole('button', { name: 'Tell me when it finishes' });
const shown = (page: Page) => page.evaluate(() => (window as unknown as Fake).__shown);
const hide = (page: Page, hidden: boolean) => page.evaluate((h) => ((window as unknown as Fake).__hidden = h), hidden);

test('no button while nothing runs; the button while a Job runs, gone after the press', async ({ page }, info) => {
  test.skip(android(info), ANDROID);
  await fakeBrowser(page);
  const answer = await holdRun(page);
  await page.goto('#/');
  await openMenu(page);
  await expect(page.getByRole('link', { name: 'All Jobs' })).toBeVisible();
  await expect(tell(page)).toHaveCount(0);

  await startSample(page);
  await expect(tell(page)).toBeVisible();
  expect((await tell(page).boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await tell(page).focus();
  await page.keyboard.press('Enter');
  await expect(tell(page)).toHaveCount(0);
  // The press is answered in the button's place, and the keyboard stays beside it.
  const line = page.locator('.recent p.all');
  await expect(line).toHaveText('You will be told when it finishes');
  await expect(page.getByRole('status').filter({ hasText: 'You will be told when it finishes' })).toHaveCount(1);
  await expect(page.getByRole('link', { name: 'Guide', exact: true })).toBeFocused();
  await answer();
  await expect(line).toHaveCount(0);
});

test('a run that ends with the tab hidden shows one notification with the Job title and its status, and pressing it opens the Job', async ({ page }, info) => {
  test.skip(android(info), ANDROID);
  await fakeBrowser(page);
  const answer = await holdRun(page);
  await startSample(page);
  await tell(page).click();
  await hide(page, true);
  await answer();
  await expect.poll(() => shown(page), { timeout: 30_000 }).toHaveLength(1);
  const [note] = await shown(page);
  expect(note!.title).toBe('cardiac-cycle');
  expect(note!.options.body).toBe('Handout: Stopped: Anthropic says this account has no credit left. Add credit at console.anthropic.com/settings/billing.');
  await page.waitForTimeout(500);
  expect(await shown(page)).toHaveLength(1);

  await page.goto('#/library');
  await expect(page.getByRole('heading', { name: 'Library' })).toBeVisible();
  await page.evaluate(() => (window as unknown as Fake).__made[0]!.onclick!());
  await expect(page).toHaveURL(/#\/handout\?job=/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('cardiac-cycle');
  expect(await page.evaluate(() => (window as unknown as Fake).__made[0]!.closed)).toBe(true);
});

test('a run that ends with the tab visible shows no notification', async ({ page }, info) => {
  test.skip(android(info), ANDROID);
  await fakeBrowser(page);
  const answer = await holdRun(page);
  await startSample(page);
  await tell(page).click();
  await answer();
  await expect(page.getByRole('alert')).toContainText('Anthropic says this account has no credit left', { timeout: 30_000 });
  await page.waitForTimeout(500);
  expect(await shown(page)).toHaveLength(0);
});

for (const [name, permission] of [['no Notification API', null], ['permission denied', 'denied']] as const) {
  test(`${name}: no button and no page error`, async ({ page }) => {
    const errors: Error[] = [];
    page.on('pageerror', (e) => errors.push(e));
    await fakeBrowser(page, permission);
    const answer = await holdRun(page);
    await startSample(page);
    await expect(page.getByRole('navigation', { name: 'Recent' }).getByRole('link', { name: /^cardiac-cycle/ })).toBeVisible();
    await expect(tell(page)).toHaveCount(0);
    await hide(page, true);
    await answer();
    await expect(page.getByRole('alert')).toContainText('no credit left', { timeout: 30_000 });
    expect(errors).toEqual([]);
    expect(await shown(page)).toHaveLength(0);
  });
}

test('on Android no button is offered even where the API exists', async ({ page }, info) => {
  test.skip(!android(info), 'Only the phone project is Android');
  await fakeBrowser(page);
  const answer = await holdRun(page);
  await startSample(page);
  await expect(page.getByRole('navigation', { name: 'Recent' }).getByRole('link', { name: /^cardiac-cycle/ })).toBeVisible();
  await expect(tell(page)).toHaveCount(0);
  await answer();
});

test('a deck, which runs by another road than a handout, tells the same way', async ({ page }, info) => {
  test.skip(android(info), ANDROID);
  await fakeBrowser(page, 'granted');
  await page.route(PLANNER, (route) => route.fulfill({ status: 400, json: { type: 'error', error: { type: 'invalid_request_error', message: 'No.' } }, headers: CORS }));
  await connect(page);
  await page.goto('#/library');
  await expect(page.getByRole('heading', { name: 'Library' })).toBeVisible();
  await page.evaluate(async () => {
    const jobs = await import(/* @vite-ignore */ '/knowsis/src/jobs.ts');
    for (const key of ['pdf:d-tell:f1', 'view:d-tell:f1:1', 'full:d-tell:f1:1']) await jobs.putFile(key, new Uint8Array([0xff, 0xd8, 0xff, 0xd9]));
    const source = { id: 'f1', name: 'Heme.pdf', pageCount: 1, pages: [{ page: 1, text: 'Heme', landscape: true }] };
    await jobs.saveDeck({ id: 'd-tell', kind: 'deck', createdAt: '2026-12-10T02:00:00.000Z', course: 'CVS I', brand: 'Peer support', sources: [source], papers: [], done: [], reviews: [], log: [] } as never);
  });
  await page.goto('#/tutoring');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Deck builder');
  await hide(page, true);
  await page.getByRole('button', { name: /^Continue/ }).click();
  await expect(page.getByRole('alert')).toHaveText('Anthropic returned an error (400).');
  expect(await shown(page)).toEqual([{ title: 'CVS I', options: { body: 'Deck: Stopped: Anthropic returned an error (400).', tag: 'd-tell' } }]);
});

test('a queued block of three handouts tells once, when its turn ends, and opens the Library', async ({ page, browser }, info) => {
  test.skip(android(info), ANDROID);
  test.slow();
  await fakeBrowser(page, 'granted');
  await connect(page);
  await page.route('https://generativelanguage.googleapis.com/**', geminiRouter(DECK));
  await page.route(PLANNER, (route) => route.fulfill({ json: claudeJson(HEME_PLAN), headers: CORS }));
  const pdf = await deckPdf(browser);
  await page.goto('#/handout');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Handout ProMax™');
  await page.getByLabel('Lecture PDF', { exact: true }).setInputFiles(['a', 'b', 'c'].map((n) => ({ name: `lecture-${n}.pdf`, mimeType: 'application/pdf', buffer: pdf })));
  await hide(page, true);
  await page.getByRole('button', { name: 'Queue 3 handouts' }).click();
  await expect.poll(() => shown(page), { timeout: 120_000 }).toHaveLength(1);
  const [note] = await shown(page);
  expect(note).toMatchObject({ title: 'Block of 3 handouts', options: { body: '3 waiting for plan approval' } });
  // A turn with nothing to run, as a reload or a second look starts one, tells nothing.
  await page.evaluate(async (block) => {
    const { runBatch } = await import(/* @vite-ignore */ '/knowsis/src/handouts.ts');
    await runBatch(block);
  }, note!.options.tag!);
  await page.waitForTimeout(1000);
  expect(await shown(page)).toHaveLength(1);
  await page.evaluate(() => (window as unknown as Fake).__made[0]!.onclick!());
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Library');
});
