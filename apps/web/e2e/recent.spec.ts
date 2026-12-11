import { type Page, expect, test } from '@playwright/test';
import { CORS, DECK, anthropicRouter, connect, deckPdf, geminiRouter, openMenu } from './fixtures.ts';

const BUILT = ['inventory', 'plan', 'papers', 'pages', 'build', 'factcheck'];
const source = { id: 'f1', name: 'Heme.pdf', pageCount: 1, pages: [{ page: 1, text: 'Heme', landscape: true }] };
const at = (minutesAgo: number) => new Date(Date.now() - minutesAgo * 60_000).toISOString();
const handout = (id: string, flags = 0, title = 'Heme', createdAt = at(0)) => ({
  id, kind: 'handout', title, createdAt, done: BUILT, source,
  flags: Array.from({ length: flags }, (_, i) => ({ id: `f${i}`, origin: 'verifier', severity: 'medium', kind: 'unsupported', message: 'Slide 2 does not say this.' })),
});
const deck = (id: string) => ({ id, kind: 'deck', createdAt: new Date().toISOString(), course: 'CVS I', brand: 'Peer support', sources: [source], papers: [], done: [] });

/** Stores Jobs with the files of their source, then opens the For MDCU screen with the menu open. */
async function seed(page: Page, jobs: Array<{ save: 'saveJob' | 'saveDeck' | 'saveLecture' | 'saveCase' | 'saveSpot'; job: { id: string } }>) {
  await connect(page);
  await page.goto('#/library');
  await expect(page.getByRole('heading', { name: 'Library' })).toBeVisible();
  await page.evaluate(async (all) => {
    const store = await import(/* @vite-ignore */ '/knowsis/src/jobs.ts');
    const image = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);
    for (const { save, job } of all) {
      for (const key of [`pdf:${job.id}:f1`, `view:${job.id}:f1:1`, `full:${job.id}:f1:1`]) await store.putFile(key, image);
      await store[save](job);
    }
  }, jobs);
  await page.goto('#/mdcu');
  await expect(page.getByRole('heading', { name: 'For MDCU', level: 1 })).toBeVisible();
  await openMenu(page);
}

const recent = (page: Page) => page.getByRole('navigation', { name: 'Recent' });

test('a finished handout with one open Flag reads Review 1, and its link opens that Job', async ({ page }) => {
  await seed(page, [{ save: 'saveJob', job: handout('h-r1', 1) }]);
  const link = recent(page).getByRole('link', { name: 'Heme, Handout, Review 1 open Flag' });
  await expect(link).toContainText('Review 1');
  await link.click();
  await expect(page).toHaveURL(/#\/handout\?job=h-r1$/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Heme');
  // The screen's own link to the Review is the only one by these words: the row's name does not hold them.
  await expect(page.getByRole('link', { name: 'Review 1 flag' })).toHaveCount(1);
});

test('a finished Job with no open Flags shows its title and nothing more', async ({ page }) => {
  await seed(page, [{ save: 'saveJob', job: handout('h-d1') }]);
  await expect(recent(page).getByRole('link', { name: 'Heme, Handout, done' })).toHaveText('Heme');
});

test('the history sits under a rule, below the menu, with no heading of its own', async ({ page }) => {
  await seed(page, [{ save: 'saveJob', job: handout('h-u1') }]);
  await expect(recent(page).getByRole('link')).toHaveText(['Heme']);
  await expect(page.getByRole('complementary', { name: 'Knowsis' }).getByText('Recent', { exact: true })).toHaveCount(0);
  const [rule, menuBottom, top] = await page.evaluate(() => {
    const history = document.querySelector('.recent')!;
    return [getComputedStyle(history).borderTopWidth, document.querySelector('.side nav[aria-label="Main"]')!.getBoundingClientRect().bottom, history.getBoundingClientRect().top];
  });
  expect(rule).toBe('1px');
  expect(top).toBeGreaterThanOrEqual(menuBottom);
});

test('the Job that is open is the current row, and no other row of its kind', async ({ page }) => {
  await seed(page, [{ save: 'saveJob', job: handout('h-o1') }, { save: 'saveJob', job: handout('h-o2', 0, 'Bilirubin') }]);
  await recent(page).getByRole('link', { name: /^Bilirubin, Handout/ }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Bilirubin');
  await openMenu(page);
  await expect(recent(page).getByRole('link', { name: /^Bilirubin, Handout/ })).toHaveAttribute('aria-current', 'page');
  await expect(recent(page).getByRole('link', { name: /^Heme, Handout/ })).not.toHaveAttribute('aria-current', 'page');
});

test('on the screen of one Job, another row of its kind opens that Job', async ({ page }) => {
  await seed(page, [{ save: 'saveJob', job: handout('h-s1', 0, 'Heme', at(2)) }, { save: 'saveJob', job: handout('h-s2', 0, 'Bilirubin', at(1)) }]);
  await recent(page).getByRole('link', { name: /^Heme, Handout/ }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Heme');
  await openMenu(page);
  await recent(page).getByRole('link', { name: /^Bilirubin, Handout/ }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Bilirubin');
});

test('a Flag decided on the screen of its Job lowers the count at once', async ({ page }) => {
  const flag = (id: string) => ({ id, origin: 'lecture-check', severity: 'medium', kind: 'unsupported', message: 'The handout does not say this.', suggestion: 'Say what slide 2 says.', locator: { kind: 'time', sourceId: 'lecture', start: 0, end: 5 } });
  const segments = [{ start: 0, end: 5, text: 'Heme' }];
  const lecture = { version: 1, source: { title: 'EP1', durationSec: 60, language: 'th' }, segments, chapters: [{ start: 0, title: 'Intro' }], summary: { overview: 'Heme.', bullets: [{ text: 'Iron', start: 0 }] }, quiz: [], flags: [flag('a'), flag('b')], provenance: { models: {}, createdAt: at(0) } };
  await seed(page, [{ save: 'saveLecture', job: { id: 'l-1', kind: 'lecture', createdAt: at(0), source: 'file', url: 'a.mp4', title: 'CVS EP1', durationSec: 60, done: ['transcribe', 'analyze'], segments, lecture } }]);
  await page.goto('#/lecture?job=l-1');
  await expect(page.getByText('2 still to decide')).toBeVisible();
  await page.getByRole('main').getByRole('button', { name: 'Dismiss' }).first().click();
  await expect(page.getByText('1 still to decide')).toBeVisible();
  await openMenu(page);
  await expect(recent(page).getByRole('link', { name: 'CVS EP1, Lecture, Review 1 open Flag' })).toContainText('Review 1');
});

test('the five newest Jobs are listed, newest first', async ({ page }) => {
  const titles = ['Six', 'Five', 'Four', 'Three', 'Two', 'One'];
  await seed(page, titles.map((title, i) => ({ save: 'saveJob' as const, job: handout(`h-n${i}`, 0, title, at(6 - i)) })));
  await expect(recent(page).locator('.title')).toHaveText(['One', 'Two', 'Three', 'Four', 'Five']);
});

test('a Job imported from a ZIP is listed without leaving the Library', async ({ page, browser, viewport }) => {
  await seed(page, [{ save: 'saveDeck', job: deck('d-z1') }]);
  await page.goto('#/library');
  const saved = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export ZIP of CVS I' }).click();
  const zip = test.info().outputPath('deck.zip');
  await (await saved).saveAs(zip);
  const other = await (await browser.newContext({ viewport })).newPage();
  await connect(other);
  await other.goto('#/library');
  await expect(other.getByRole('heading', { name: 'Library' })).toBeVisible();
  await other.getByLabel('Import ZIP').setInputFiles(zip);
  await expect(other.getByText('Imported the deck "CVS I".')).toBeVisible();
  await openMenu(other);
  await expect(recent(other).getByRole('link', { name: /^CVS I, Deck/ })).toBeVisible();
});

test('a screen opened with no Job in its address marks the row of the Job it shows', async ({ page }) => {
  await seed(page, [{ save: 'saveJob', job: handout('h-w1', 0, 'Heme', at(2)) }, { save: 'saveJob', job: handout('h-w2', 0, 'Bilirubin', at(1)) }]);
  await page.goto('#/handout');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Bilirubin');
  await openMenu(page);
  await expect(recent(page).getByRole('link', { name: /^Bilirubin, Handout/ })).toHaveAttribute('aria-current', 'page');
  await expect(recent(page).getByRole('link', { name: /^Heme, Handout/ })).not.toHaveAttribute('aria-current', 'page');
});

test('a handout made on the screen of an older one takes the current row, and the older row still opens the older one', async ({ page, browser }) => {
  await page.route('https://generativelanguage.googleapis.com/**', geminiRouter(DECK));
  await page.route('https://api.anthropic.com/**', anthropicRouter({}));
  await seed(page, [{ save: 'saveJob', job: handout('h-old', 0, 'Older handout', at(30)) }]);
  await recent(page).getByRole('link', { name: /^Older handout,/ }).click();
  const title = page.getByRole('heading', { level: 1 });
  await expect(title).toHaveText('Older handout');
  await page.getByRole('button', { name: 'New handout' }).click();
  await page.getByLabel('Lecture PDF', { exact: true }).setInputFiles({ name: 'heme_metabolism_2026.pdf', mimeType: 'application/pdf', buffer: await deckPdf(browser) });
  await page.getByRole('button', { name: 'Start the handout' }).click();
  await expect(title).toHaveText(/heme metabolism 2026/i);
  await openMenu(page);
  const older = recent(page).getByRole('link', { name: /^Older handout,/ });
  await expect(recent(page).getByRole('link', { name: /^heme metabolism 2026,/i })).toHaveAttribute('aria-current', 'page');
  await expect(older).not.toHaveAttribute('aria-current', 'page');
  // The screen is the older Job's again with no navigation, so it must open at its top as any other Job does.
  await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
  await expect.poll(() => page.evaluate(() => Math.round(scrollY))).toBeGreaterThan(0);
  await older.click();
  await expect(title).toHaveText('Older handout');
  await expect.poll(() => page.evaluate(() => Math.round(scrollY))).toBe(0);
});

test('on a phone, another Job of the same kind opens at its top, with the focus on the screen', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 500 });
  await seed(page, [{ save: 'saveJob', job: handout('h-t1', 0, 'Heme', at(2)) }, { save: 'saveJob', job: handout('h-t2', 0, 'Bilirubin', at(1)) }]);
  await recent(page).getByRole('link', { name: /^Heme, Handout/ }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Heme');
  await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
  expect(await page.evaluate(() => Math.round(scrollY))).toBeGreaterThan(200);
  await openMenu(page);
  await recent(page).getByRole('link', { name: /^Bilirubin, Handout/ }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Bilirubin');
  await expect(page.getByRole('heading', { level: 1 })).toBeInViewport({ ratio: 1 });
  expect(await page.evaluate(() => Math.round(scrollY))).toBe(0);
  expect(await page.evaluate(() => document.activeElement?.tagName)).toBe('MAIN');
});

test('a long title is cut short on its line and leaves the sidebar its width', async ({ page }) => {
  test.skip(page.viewportSize()!.width < 820, 'On a phone the menu is as wide as the screen.');
  await seed(page, [{ save: 'saveJob', job: handout('h-l1', 0, 'Heme metabolism and the porphyrias, with the lead poisoning cases from last year') }]);
  const title = recent(page).locator('.title');
  await expect(title).toBeVisible();
  expect((await page.getByRole('complementary', { name: 'Knowsis' }).boundingBox())!.width).toBeLessThan(300);
  expect(await title.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);
});

test('a long model name breaks inside the sidebar and leaves it its width', async ({ page }) => {
  const model = `hf.co/${'q'.repeat(70)}`;
  await page.addInitScript((m) => localStorage.setItem('synapse.ai', JSON.stringify({ preset: 'best', overrides: { writer: { provider: 'local', model: m } } })), model);
  await seed(page, []);
  const box = page.locator('.side .model');
  await expect(box).toContainText(model);
  expect(await box.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
  if (page.viewportSize()!.width >= 820) expect((await page.getByRole('complementary', { name: 'Knowsis' }).boundingBox())!.width).toBeLessThan(300);
});

test('with no Jobs the sidebar has no history', async ({ page }) => {
  await connect(page);
  await page.goto('#/mdcu');
  await expect(page.getByRole('heading', { name: 'For MDCU', level: 1 })).toBeVisible();
  await openMenu(page);
  await expect(recent(page)).toHaveCount(0);
});

test('on a phone the Recent Jobs are in the folded menu', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await seed(page, [{ save: 'saveJob', job: handout('h-m1', 2) }]);
  // Folded, the Recent Jobs are out of sight until the Menu opens.
  await page.getByRole('button', { name: 'Menu' }).click();
  await expect(recent(page)).toBeHidden();
  await openMenu(page);
  const link = recent(page).getByRole('link', { name: 'Heme, Handout, Review 2 open Flags' });
  await expect(link).toContainText('Review 2');
  await link.click();
  await expect(page).toHaveURL(/#\/handout\?job=h-m1$/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Heme');
});

test('a Job this tab is running carries a dot that pulses on any screen, until the run ends', async ({ page, context }) => {
  let asked = 0;
  let answer!: () => void;
  const held = new Promise<void>((done) => (answer = done));
  await context.route('https://api.anthropic.com/**', async (route) => {
    asked += 1;
    await held;
    await route.fulfill({ status: 400, json: { type: 'error', error: { type: 'invalid_request_error', message: 'No.' } }, headers: CORS });
  });
  await seed(page, [{ save: 'saveDeck', job: deck('x-1') }]);
  const link = recent(page).getByRole('link', { name: /^CVS I, Deck/ });
  await expect(link).toHaveText('CVS I0 of 6');
  await expect(link).toHaveAccessibleName('CVS I, Deck, 0 of 6 Stages done');
  await expect(link.locator('.live')).toHaveCount(0);

  await page.goto('#/tutoring');
  await page.getByRole('button', { name: /^Continue/ }).click();
  await expect.poll(() => asked).toBe(1);
  await page.goto('#/library');
  await openMenu(page);
  const dot = link.locator('.live');
  await expect(dot).toBeVisible();
  await expect(link).toHaveText('CVS I');
  const pulses = () => dot.evaluate((el) => getComputedStyle(el).animationName !== 'none');
  expect(await pulses()).toBe(true);
  // A person who asked their device for less motion gets the dot, still.
  await page.emulateMedia({ reducedMotion: 'reduce' });
  expect(await pulses()).toBe(false);
  await expect(link).toHaveAccessibleName(/running/);

  // The run ends in the provider's refusal, and its record keeps the reason until the deck runs again.
  answer();
  await expect(link).toHaveText('CVS IStopped');
  await expect(link).toHaveAccessibleName(/^CVS I, Deck, Stopped: /);
  await expect(link.locator('.live')).toHaveCount(0);
});

// A computer's own models can take minutes over one call, with nothing else to show that the run goes on.
test('the screen running a Job names the Stage in flight beside a light that blinks, over a bar of the whole Job', async ({ page, context }) => {
  let answer!: () => void;
  const held = new Promise<void>((done) => (answer = done));
  await context.route('https://api.anthropic.com/**', async (route) => {
    await held;
    await route.fulfill({ status: 400, json: { type: 'error', error: { type: 'invalid_request_error', message: 'No.' } }, headers: CORS });
  });
  await seed(page, [{ save: 'saveDeck', job: deck('x-2') }]);
  await page.goto('#/tutoring');
  await page.getByRole('button', { name: /^Continue/ }).click();
  const now = page.locator('section.now');
  // The Stage's own name, not "Starting…", while its first model call is out.
  await expect(now.getByRole('heading', { level: 2 })).toHaveText('Section plan…');
  const light = now.locator('.pulse');
  await expect(light).toBeVisible();
  expect(await light.evaluate((el) => getComputedStyle(el).animationName)).toBe('live');
  await expect(now.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '0');
  answer();
  await expect(now).toHaveCount(0);
});

test('a row is a 44 px touch target', async ({ page }) => {
  await seed(page, [{ save: 'saveJob', job: handout('h-h1') }]);
  expect((await recent(page).getByRole('link').boundingBox())!.height).toBeGreaterThanOrEqual(44);
});

// The second address is the screen as the menu opens it: it shows the newest deck without naming it.
for (const address of ['#/tutoring?job=d-k1', '#/tutoring']) {
  test(`the row of the Job the screen shows leaves a half-typed form alone, at ${address}`, async ({ page }) => {
    await seed(page, [{ save: 'saveDeck', job: deck('d-k1') }]);
    await page.goto(address);
    await page.getByRole('button', { name: 'New deck' }).click();
    const course = page.getByLabel('Course or block');
    await course.fill('Renal I');
    await openMenu(page);
    const row = recent(page).getByRole('link', { name: /^CVS I, Deck/ });
    await expect(row).toHaveAttribute('aria-current', 'page');
    await row.click();
    await expect(course).toHaveValue('Renal I');
    await expect(page).toHaveURL((url) => url.href.endsWith(address));
  });
}

test('the menu’s own link to the screen in view leaves the screen, its address and a half-typed form alone', async ({ page }) => {
  await seed(page, [{ save: 'saveDeck', job: deck('d-k1') }, { save: 'saveDeck', job: { ...deck('d-k2'), course: 'Renal I', createdAt: at(5) } }]);
  await page.goto('#/library');
  await page.goto('#/tutoring?job=d-k1');
  await page.getByRole('button', { name: 'New deck' }).click();
  const course = page.getByLabel('Course or block');
  await course.fill('Heme I');
  await openMenu(page);
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Peer Tutoring Studio' }).click();
  await expect(course).toHaveValue('Heme I');
  await expect(page).toHaveURL(/#\/tutoring\?job=d-k1$/);

  // Another Job named in the address still opens on this screen, and Back goes to the screen before this one.
  await openMenu(page);
  await recent(page).getByRole('link', { name: /^Renal I, Deck/ }).click();
  await expect(page).toHaveURL(/#\/tutoring\?job=d-k2$/);
  await expect(course).toHaveCount(0);
  await openMenu(page);
  await expect(recent(page).getByRole('link', { name: /^Renal I, Deck/ })).toHaveAttribute('aria-current', 'page');
  await page.goBack();
  await expect(page).toHaveURL(/#\/tutoring\?job=d-k1$/);
  await page.goBack();
  await expect(page).toHaveURL(/#\/library$/);
});

test('the link to the screen in view, pressed while another screen is still loading, stays on the screen in view', async ({ page }) => {
  await seed(page, [{ save: 'saveDeck', job: deck('d-k1') }]);
  await page.goto('#/tutoring?job=d-k1');
  await page.getByRole('button', { name: 'New deck' }).click();
  const course = page.getByLabel('Course or block');
  await course.fill('Heme I');
  let release = () => {};
  const held = new Promise<void>((done) => (release = done));
  await page.route(/MiscView\.vue/, async (route) => {
    await held;
    await route.continue();
  });
  const links = page.getByRole('navigation', { name: 'Main' }).getByRole('link');
  await openMenu(page);
  // Examples sits in the Miscellaneous group, which is folded here.
  await page.getByRole('navigation', { name: 'Main' }).getByText('Miscellaneous', { exact: true }).click();
  await links.filter({ hasText: 'Examples' }).click();
  await openMenu(page);
  await links.filter({ hasText: 'Peer Tutoring Studio' }).click();
  release();
  // The held screen would open about now, were it still wanted.
  await page.waitForTimeout(1500);
  await expect(page).toHaveURL(/#\/tutoring\?job=d-k1$/);
  await expect(course).toHaveValue('Heme I');
});

test('the link to the screen in view does not call off a screen the address already names', async ({ page }) => {
  await seed(page, [{ save: 'saveDeck', job: deck('d-k1') }]);
  await page.goto('#/tutoring?job=d-k1');
  await expect(page.getByRole('button', { name: 'New deck' })).toBeVisible();
  let release = () => {};
  const held = new Promise<void>((done) => (release = done));
  await page.route(/MiscView\.vue/, async (route) => {
    await held;
    await route.continue();
  });
  // The address moves first, as it does on Back or when it is typed; the screen it names is still loading.
  await page.evaluate(() => (location.hash = '#/misc'));
  await openMenu(page);
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link').filter({ hasText: 'Peer Tutoring Studio' }).click();
  release();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Examples');
  await expect(page).toHaveURL(/#\/misc$/);
});

// A saved Job of each kind, its screen, and the function that saves it.
const KINDS = {
  deck: { screen: 'tutoring', save: 'saveDeck', title: 'CVS I', job: { course: 'CVS I', brand: 'Peer support', sources: [source], papers: [], done: [] } },
  lecture: { screen: 'lecture', save: 'saveLecture', title: 'CVS EP.1', job: { source: 'file', url: 'a.mp4', title: 'CVS EP.1', durationSec: 60, done: ['transcribe'], segments: [{ start: 0, end: 5, text: 'Heme' }] } },
  case: { screen: 'case', save: 'saveCase', title: 'CVS I', job: { course: 'CVS I', text: 'A man with a cold leg.', sources: [source], done: [] } },
  spot: {
    screen: 'spot', save: 'saveSpot', title: 'Mock spot',
    job: { title: 'Mock spot', course: 'NS I', chapters: ['Neck'], sources: [source], done: [], written: [null], stations: [{ page: 2, number: 1, items: [{ number: '1', stem: 'Identify A', options: ['Artery', 'Vein'], answer: 'A' }] }] },
  },
} as const;
const full = (kind: keyof typeof KINDS, id: string) => ({ id, kind, createdAt: at(0), reviews: [], log: [], ...KINDS[kind].job });

for (const kind of ['deck', 'case', 'spot'] as const) {
  test(`a ${kind} this tab stores changes its row with no change of screen`, async ({ page }) => {
    await connect(page);
    await page.goto('#/mdcu');
    await expect(page.getByRole('heading', { name: 'For MDCU', level: 1 })).toBeVisible();
    await openMenu(page);
    await expect(recent(page)).toHaveCount(0);
    await page.evaluate(async ({ save, job }) => (await import(/* @vite-ignore */ '/knowsis/src/jobs.ts'))[save](job as never), { save: KINDS[kind].save, job: full(kind, 's-1') });
    await expect(recent(page).getByRole('link', { name: new RegExp(`^${KINDS[kind].title},`) })).toBeVisible();
  });
}

test('a handout this tab deletes leaves the list with no change of screen, and its Undo brings the row back', async ({ page }) => {
  await seed(page, [{ save: 'saveJob', job: handout('h-x1') }]);
  await expect(recent(page).getByRole('link')).toHaveCount(1);
  await page.evaluate(async () => {
    const store = await import(/* @vite-ignore */ '/knowsis/src/jobs.ts');
    (window as never as { undo: unknown }).undo = await store.deleteJob((await store.loadJob('h-x1'))!);
  });
  await expect(recent(page)).toHaveCount(0);
  expect(await page.evaluate(() => (window as never as { undo: () => Promise<string> }).undo())).toBe('restored');
  await expect(recent(page).getByRole('link')).toHaveCount(1);
});

for (const kind of ['handout', 'deck', 'lecture', 'case', 'spot'] as const) {
  test(`the ${kind} screen marks the row of the Job it shows`, async ({ page }) => {
    await seed(page, kind === 'handout' ? [{ save: 'saveJob', job: handout('c-1') }] : [{ save: KINDS[kind].save, job: full(kind, 'c-1') }]);
    await page.goto(`#/${kind === 'handout' ? 'handout' : KINDS[kind].screen}?job=c-1`);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    // The screen takes the focus as it loads, which closes the menu, so the menu is opened again until the row shows.
    await expect(async () => {
      await openMenu(page);
      await expect(recent(page).getByRole('link')).toHaveAttribute('aria-current', 'page', { timeout: 1000 });
    }).toPass();
  });
}
