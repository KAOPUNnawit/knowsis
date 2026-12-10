import { type Page, expect, test } from '@playwright/test';
import { openMenu } from './fixtures.ts';

/** The Lecture screen's code cannot be fetched until `back()` is called, as on a connection that has dropped. */
async function dropped(page: Page) {
  let down = true;
  await page.route(/LectureView\.vue/, (route) => (down ? route.abort('connectionfailed') : route.continue()));
  return () => void (down = false);
}
const line = (page: Page) => page.getByRole('alert').filter({ hasText: 'did not load' });
const lecture = (page: Page) => page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Lecture', exact: true });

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
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Lecture');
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
  await page.evaluate(() => (location.hash = '#/lecture'));
  await expect(line(page)).toBeVisible();
  back();
  await line(page).getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Lecture');
  await expect(page).toHaveURL(/#\/lecture$/);
  await expect(line(page)).toHaveCount(0);
});
