import { expect, test } from '@playwright/test';

const SHEET = 'https://fonts.googleapis.com/**';

test('the Studio draws while the fonts’ stylesheet has not answered, and takes the fonts when it does', async ({ page }) => {
  let answer = () => {};
  const held = new Promise<void>((resolve) => (answer = resolve));
  await page.route(SHEET, async (route) => {
    await held;
    await route.fulfill({ contentType: 'text/css', body: 'html { --fonts-in: 1; }' });
  });
  // The page's load event waits for the stylesheet, so the test does not wait for it.
  await page.goto('#/', { waitUntil: 'commit' });
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible({ timeout: 5_000 });
  const fontsIn = () => page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--fonts-in').trim());
  expect(await fontsIn()).toBe('');

  answer();
  await expect.poll(fontsIn).toBe('1');
});

test('the Studio draws when the fonts’ stylesheet cannot be reached', async ({ page }) => {
  await page.route(SHEET, (route) => route.abort('connectionfailed'));
  await page.goto('#/', { waitUntil: 'commit' });
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible({ timeout: 5_000 });
});
