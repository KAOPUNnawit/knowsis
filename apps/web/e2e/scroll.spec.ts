import { expect, test } from '@playwright/test';
import { connect, openMenu } from './fixtures.ts';

const top = (page: import('@playwright/test').Page) => page.evaluate(() => Math.round(scrollY));

test('a new screen opens at its top, and Back returns to the place that was left', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('#/');
  // The last card's Start is far down Home on a phone.
  const start = page.getByRole('link', { name: 'Start Handout ProMax' });
  await start.scrollIntoViewIfNeeded();
  await page.evaluate(() => scrollBy(0, 200));
  const left = await top(page);
  expect(left).toBeGreaterThan(400);
  await start.click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Handout ProMax™', { timeout: 15_000 });
  await expect(page.getByRole('heading', { level: 1 })).toBeInViewport({ ratio: 1 });
  expect(await top(page)).toBe(0);

  await page.goBack();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('What do you want to make today?');
  // Within a few pixels: Home's own content may settle by a line.
  await expect.poll(async () => Math.abs((await top(page)) - left)).toBeLessThan(20);
});

test('a screen chosen from the phone menu while the page is scrolled opens at its top', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('#/');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
  expect(await top(page)).toBeGreaterThan(400);
  // The bar stays at the top of a phone's screen, so the menu is within reach from anywhere down the page.
  await openMenu(page);
  await page.locator('#side-menu nav').getByRole('link', { name: 'Gallery' }).click();
  await expect(page).toHaveURL(/#\/gallery$/);
  await expect(page.getByRole('heading', { level: 1 })).toBeInViewport({ ratio: 1 });
  expect(await top(page)).toBe(0);
});

test('a change of the address on one screen does not move the page', async ({ page }) => {
  await connect(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('#/connections');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await page.evaluate(() => scrollTo(0, 600));
  const left = await top(page);
  expect(left).toBeGreaterThan(300);
  await page.evaluate(() => (location.hash = '#/connections?from=test'));
  await expect(page).toHaveURL(/from=test$/);
  // Within a few pixels: the screen's own content may settle by a line.
  expect(Math.abs((await top(page)) - left)).toBeLessThan(20);
});
