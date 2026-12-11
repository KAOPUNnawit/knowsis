import { type Page, expect, test } from '@playwright/test';
import { openMenu } from './fixtures.ts';

/** The Lecture screen's code cannot be fetched until `back()` is called, as on a connection that has dropped. */
async function dropped(page: Page) {
  let down = true;
  await page.route(/LectureView\.vue/, (route) => (down ? route.abort('connectionfailed') : route.continue()));
  return () => void (down = false);
}
const line = (page: Page) => page.getByRole('alert').filter({ hasText: 'did not load' });
const lecture = (page: Page) => page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Lecture Digested™', exact: true });

test('a screen whose code cannot be fetched says so, and Try again opens it once it can', async ({ page }) => {
  await page.goto('#/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('What do you want to make today?');
  const back = await dropped(page);
  await openMenu(page);
  await lecture(page).click();
  await expect(line(page)).toBeVisible();
  await expect(line(page)).toBeInViewport({ ratio: 1 });
  // The screen in view is still the one that was there, and the address still names it.
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('What do you want to make today?');
  await expect(page).toHaveURL(/#\/$/);

  // Still down: the line stays.
  await line(page).getByRole('button', { name: 'Try again' }).click();
  await expect(line(page)).toBeVisible();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('What do you want to make today?');

  back();
  await line(page).getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Lecture Digested™');
  await expect(page).toHaveURL(/#\/lecture$/);
  await expect(line(page)).toHaveCount(0);
});

test('the line goes when the person opens another screen instead', async ({ page }) => {
  await page.goto('#/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('What do you want to make today?');
  await dropped(page);
  await openMenu(page);
  await lecture(page).click();
  await expect(line(page)).toBeVisible();
  await openMenu(page);
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Peer Tutoring Studio' }).click();
  await expect(page).toHaveURL(/#\/tutoring$/);
  await expect(line(page)).toHaveCount(0);
});

test('an address typed for a screen whose code cannot be fetched says so too, and Try again opens it', async ({ page }) => {
  await page.goto('#/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('What do you want to make today?');
  const back = await dropped(page);
  const logged: string[] = [];
  page.on('console', (message) => message.type() === 'error' && logged.push(message.text()));
  await page.evaluate(() => (location.hash = '#/lecture'));
  await expect(line(page)).toBeVisible();
  // Why it failed is in the console for whoever looks.
  expect(logged.join('\n')).toContain('LectureView');
  back();
  await line(page).getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Lecture Digested™');
  await expect(page).toHaveURL(/#\/lecture$/);
  await expect(line(page)).toHaveCount(0);
});

test('Forward to a screen whose code cannot be fetched says so, and the screen and the address still agree after it', async ({ page }) => {
  await page.goto('#/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('What do you want to make today?');
  await openMenu(page);
  await lecture(page).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Lecture Digested™');
  await page.goBack();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('What do you want to make today?');
  // A reload forgets the Lecture screen's code, and the connection drops before Forward asks for it again.
  await page.reload();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('What do you want to make today?');
  const back = await dropped(page);
  await page.goForward();
  await expect(line(page)).toBeVisible();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('What do you want to make today?');
  await expect(page).toHaveURL(/#\/$/);
  // The line is still there a moment later: nothing took it away behind the person's back.
  await page.waitForTimeout(1500);
  await expect(line(page)).toBeVisible();

  back();
  await line(page).getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Lecture Digested™');
  await page.goBack();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('What do you want to make today?');
  await expect(page).toHaveURL(/#\/$/);
});

test('a first load at a screen whose code cannot be fetched says so, and the Home link still opens Home', async ({ page }) => {
  await dropped(page);
  await page.goto('#/lecture');
  await expect(line(page)).toBeVisible();
  await openMenu(page);
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Home', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('What do you want to make today?');
  await expect(page).toHaveURL(/#\/$/);
  await expect(line(page)).toHaveCount(0);
});

/** The Lecture screen's code fails only when `fail()` is called, as on a connection that drops while it loads. */
async function slow(page: Page) {
  let fail = () => {};
  const failed = new Promise<void>((done) => (fail = done));
  await page.route(/LectureView\.vue/, async (route) => {
    await failed;
    await route.abort('connectionfailed');
  });
  return fail;
}

test('a screen that fails after the person has opened another one says nothing', async ({ page }) => {
  await page.goto('#/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('What do you want to make today?');
  const fail = await slow(page);
  await openMenu(page);
  await lecture(page).click();
  await openMenu(page);
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Peer Tutoring Studio' }).click();
  await expect(page).toHaveURL(/#\/tutoring$/);
  const failure = page.waitForEvent('requestfailed', (request) => /LectureView/.test(request.url()));
  fail();
  await failure;
  // Long enough for the line to come, were it coming.
  await page.waitForTimeout(1000);
  await expect(line(page)).toHaveCount(0);
});

test('a screen that fails after the person has pressed the link to the screen in view says nothing', async ({ page }) => {
  await page.goto('#/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('What do you want to make today?');
  const fail = await slow(page);
  await openMenu(page);
  await lecture(page).click();
  await openMenu(page);
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Home', exact: true }).click();
  const failure = page.waitForEvent('requestfailed', (request) => /LectureView/.test(request.url()));
  fail();
  await failure;
  await page.waitForTimeout(1000);
  await expect(line(page)).toHaveCount(0);
  await expect(page).toHaveURL(/#\/$/);
});

test('the line sits beside the Library’s Undo line, and covers neither it nor its button', async ({ page }) => {
  await page.setViewportSize({ width: page.viewportSize()!.width, height: 420 });
  await page.goto('#/library');
  await expect(page.getByRole('heading', { name: 'Library' })).toBeVisible();
  await page.evaluate(async () => {
    const { saveDeck } = await import(/* @vite-ignore */ '/knowsis/src/jobs.ts');
    const source = { id: 'f1', name: 'Heme.pdf', pageCount: 1, pages: [{ page: 1, text: 'Heme', landscape: true }] };
    // More Jobs than the window holds, so both lines hold to its bottom.
    for (let n = 1; n <= 9; n++) await saveDeck({ id: `d-u${n}`, kind: 'deck', createdAt: `2026-12-0${n}T09:00:00.000Z`, course: `Heme ${n}`, brand: 'Peer support', sources: [source], papers: [], done: [] } as never);
  });
  await page.reload();
  await page.getByRole('button', { name: 'Delete Heme 9' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Delete', exact: true }).click();
  const undo = page.locator('.toast').getByRole('button', { name: 'Undo' });
  await expect(undo).toBeVisible();
  await dropped(page);
  await openMenu(page);
  await lecture(page).click();
  await page.evaluate(() => scrollTo(0, 0));
  await expect(line(page)).toBeInViewport({ ratio: 1 });
  await expect(undo).toBeInViewport({ ratio: 1 });
  // Beside a line, a press goes through to the row beneath: only the lines themselves take one. On a phone the lines
  // fill the stack from side to side, and there is no such place to press.
  const beside = await page.locator('#lines').evaluate((stack) => {
    const box = stack.getBoundingClientRect();
    const lines = [...stack.children].map((line) => line.getBoundingClientRect());
    const y = box.y + box.height / 2;
    const x = [box.x + 4, box.right - 4].find((x) => !lines.some((line) => x >= line.left && x <= line.right && y >= line.top && y <= line.bottom));
    return x === undefined ? 'no room' : document.elementFromPoint(x, y) === stack ? 'the stack' : 'the screen';
  });
  expect(beside).toBe(page.viewportSize()!.width < 820 ? 'no room' : 'the screen');
  // Where the page stands, with no scroll to help: a press on the middle of each button reaches that button.
  for (const button of [undo, line(page).getByRole('button', { name: 'Try again' })]) {
    expect(await button.evaluate((el) => { const box = el.getBoundingClientRect(); return document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2) === el; })).toBe(true);
  }
});
