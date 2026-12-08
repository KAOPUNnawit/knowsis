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

/** Stores Jobs with the files of their source, then opens the Gallery with the menu open. */
async function seed(page: Page, jobs: Array<{ save: 'saveJob' | 'saveDeck' | 'saveLecture'; job: { id: string } }>) {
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
  await page.goto('#/gallery');
  await expect(page.getByRole('heading', { name: 'Gallery', level: 1 })).toBeVisible();
  await openMenu(page);
}

const recent = (page: Page) => page.getByRole('navigation', { name: 'Recent' });

test('a finished handout with one open Flag reads Review 1, and its link opens that Job', async ({ page }) => {
  await seed(page, [{ save: 'saveJob', job: handout('h-r1', 1) }]);
  const link = recent(page).getByRole('link', { name: 'Heme, Handout, 1 Flag to review' });
  await expect(link).toContainText('Review 1');
  await link.click();
  await expect(page).toHaveURL(/#\/handout\?job=h-r1$/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Heme');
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
  await expect(recent(page).getByRole('link', { name: 'CVS EP1, Lecture, 1 Flag to review' })).toContainText('Review 1');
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
  await older.click();
  await expect(title).toHaveText('Older handout');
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

test('with no Jobs the sidebar has no history', async ({ page }) => {
  await connect(page);
  await page.goto('#/gallery');
  await expect(page.getByRole('heading', { name: 'Gallery', level: 1 })).toBeVisible();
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
  const link = recent(page).getByRole('link', { name: 'Heme, Handout, 2 Flags to review' });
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

  answer();
  await expect(link).toHaveText('CVS I0 of 6');
  await expect(link.locator('.live')).toHaveCount(0);
});
