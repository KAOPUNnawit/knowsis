import { expect, test } from '@playwright/test';
import { openMenu } from './fixtures.ts';

// A mistyped or outdated link: an address the Studio has no screen for, at the top level and under a real screen.
for (const address of ['#/nope', '#/library/extra', '#/handout/review/old']) {
  test(`${address} says the Studio has no screen there, keeps the address, and offers Home`, async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto(address);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('No screen at this address');
    // The address stays as typed, and the screen names it, so the person can see what was wrong with it.
    await expect(page).toHaveURL(new RegExp(`${address.replace(/[/#]/g, '\\$&')}$`));
    await expect(page.getByRole('main')).toContainText(address);
    await page.getByRole('main').getByRole('link', { name: 'Go to Home' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('What do you want to make today?');
    expect(errors).toEqual([]);
  });
}

test('the menu still works from a screen that does not exist, and no menu link is marked as the current one', async ({ page }) => {
  await page.goto('#/nope');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('No screen at this address');
  await openMenu(page);
  const nav = page.getByRole('navigation', { name: 'Main' });
  await expect(nav.locator('[aria-current="page"]')).toHaveCount(0);
  await nav.getByRole('link', { name: 'For MDCU' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('For MDCU');
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
});
