import { type Page, expect, test } from '@playwright/test';
import { CORS, connect, openMenu } from './fixtures.ts';

const BUILT = ['inventory', 'plan', 'papers', 'pages', 'build', 'factcheck'];
const source = { id: 'f1', name: 'Heme.pdf', pageCount: 1, pages: [{ page: 1, text: 'Heme', landscape: true }] };
const handout = (id: string, flags = 0, title = 'Heme') => ({
  id, kind: 'handout', title, createdAt: new Date().toISOString(), done: BUILT, source,
  flags: Array.from({ length: flags }, (_, i) => ({ id: `f${i}`, origin: 'verifier', severity: 'medium', kind: 'unsupported', message: 'Slide 2 does not say this.' })),
});
const deck = (id: string) => ({ id, kind: 'deck', createdAt: new Date().toISOString(), course: 'CVS I', brand: 'Peer support', sources: [source], papers: [], done: [] });

/** Stores Jobs, then moves to another screen, which is when the sidebar reads them. */
async function seed(page: Page, jobs: Array<{ save: 'saveJob' | 'saveDeck'; job: object }>) {
  await connect(page);
  await page.goto('#/library');
  await expect(page.getByRole('heading', { name: 'Library' })).toBeVisible();
  await page.evaluate(async (all) => {
    const store = await import(/* @vite-ignore */ '/knowsis/src/jobs.ts');
    const image = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);
    for (const key of ['pdf:x-1:f1', 'view:x-1:f1:1', 'full:x-1:f1:1']) await store.putFile(key, image);
    for (const { save, job } of all) await store[save](job);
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

test('a Job with no open Flags reads Done', async ({ page }) => {
  await seed(page, [{ save: 'saveJob', job: handout('h-d1') }]);
  await expect(recent(page).getByRole('link', { name: 'Heme, Handout, done' })).toContainText('Done');
});

test('the Job that is open is the current row, and no other row of its kind', async ({ page }) => {
  await seed(page, [{ save: 'saveJob', job: handout('h-o1') }, { save: 'saveJob', job: handout('h-o2', 0, 'Bilirubin') }]);
  await recent(page).getByRole('link', { name: /^Bilirubin, Handout/ }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Bilirubin');
  await openMenu(page);
  await expect(recent(page).getByRole('link', { name: /^Bilirubin, Handout/ })).toHaveAttribute('aria-current', 'page');
  await expect(recent(page).getByRole('link', { name: /^Heme, Handout/ })).not.toHaveAttribute('aria-current', 'page');
});

test('a long title is cut short on its line and leaves the sidebar its width', async ({ page }) => {
  test.skip(page.viewportSize()!.width < 820, 'On a phone the menu is as wide as the screen.');
  await seed(page, [{ save: 'saveJob', job: handout('h-l1', 0, 'Heme metabolism and the porphyrias, with the lead poisoning cases from last year') }]);
  const title = recent(page).locator('.title');
  await expect(title).toBeVisible();
  expect((await page.getByRole('complementary', { name: 'Knowsis' }).boundingBox())!.width).toBeLessThan(300);
  expect(await title.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);
});

test('with no Jobs there is no Recent section', async ({ page }) => {
  await connect(page);
  await page.goto('#/gallery');
  await expect(page.getByRole('heading', { name: 'Gallery', level: 1 })).toBeVisible();
  await openMenu(page);
  await expect(page.getByText('Recent', { exact: true })).toHaveCount(0);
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

test('a Job this tab is running shows Running on any screen, and its chip changes when the run ends', async ({ page, context }) => {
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
  await expect(link).toContainText('0 of 6 done');

  await page.goto('#/tutoring');
  await page.getByRole('button', { name: /^Continue/ }).click();
  await expect.poll(() => asked).toBe(1);
  await page.goto('#/library');
  await openMenu(page);
  await expect(link).toContainText('Running');
  await expect(link).toHaveAccessibleName(/running/);

  answer();
  await expect(link).not.toContainText('Running');
  await expect(link).toContainText('0 of 6 done');
});
