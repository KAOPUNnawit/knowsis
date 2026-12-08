import { expect, test } from '@playwright/test';

test('on a phone the menu is a slim bar: Home comes first, and Menu opens and closes the links', async ({ page }) => {
  test.skip(page.viewportSize()!.width >= 820, 'the sidebar is always open on a wide screen');
  await page.goto('#/');
  const bar = page.getByRole('complementary', { name: 'Knowsis' });
  const menu = bar.getByRole('button', { name: 'Menu' });
  const links = page.getByRole('navigation', { name: 'Main' }).getByRole('link');
  // The bar is slim, and the screen's own heading is on the first screen.
  expect((await bar.boundingBox())!.height).toBeLessThanOrEqual(64);
  await expect(page.getByRole('heading', { level: 1 })).toBeInViewport({ ratio: 1 });
  await expect(menu).toHaveAttribute('aria-expanded', 'false');
  await expect(links).toHaveCount(0);

  await menu.click();
  await expect(menu).toHaveAttribute('aria-expanded', 'true');
  await expect(page.locator(`#${await menu.getAttribute('aria-controls')}`)).toBeVisible();
  await expect(links.first()).toBeVisible();
  await expect(bar.getByRole('link', { name: 'New material' })).toBeVisible();
  await expect(bar.getByRole('link', { name: 'AI connections' })).toBeVisible();

  // A tap on the screen below closes it; so does Escape, which hands the focus back to Menu.
  await page.getByRole('main').click({ position: { x: 5, y: 5 } });
  await expect(menu).toHaveAttribute('aria-expanded', 'false');
  await menu.click();
  await page.keyboard.press('Escape');
  await expect(menu).toHaveAttribute('aria-expanded', 'false');
  await expect(menu).toBeFocused();
  // Choosing a link opens its screen and closes the menu.
  await menu.click();
  await links.filter({ hasText: 'Gallery' }).click();
  await expect(page).toHaveURL(/#\/gallery$/);
  await expect(menu).toHaveAttribute('aria-expanded', 'false');
  await expect(links).toHaveCount(0);
  await expect(page.getByRole('heading', { level: 1 })).toBeInViewport({ ratio: 1 });

  // The link to the screen that is already open closes the menu too.
  await menu.click();
  await links.filter({ hasText: 'Gallery' }).click();
  await expect(menu).toHaveAttribute('aria-expanded', 'false');

  // The bar stays at the top while the screen scrolls under it.
  await page.mouse.wheel(0, 900);
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(300);
  expect((await bar.boundingBox())!.y).toBe(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);

  // A screen that is short, or still loading, does not stretch the bar.
  await page.getByRole('main').evaluate((main) => main.replaceChildren());
  expect((await bar.boundingBox())!.height).toBeLessThanOrEqual(64);
});

test('on a phone a menu opened while the first screen is loading stays open', async ({ page }) => {
  test.skip(page.viewportSize()!.width >= 820, 'the sidebar is always open on a wide screen');
  let release = () => {};
  const held = new Promise<void>((done) => (release = done));
  await page.route(/views\/HomeView\.vue/, async (route) => {
    await held;
    await route.continue();
  });
  await page.goto('#/');
  const menu = page.getByRole('button', { name: 'Menu' });
  await menu.click();
  await expect(menu).toHaveAttribute('aria-expanded', 'true');
  release();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('What do you want to make today?');
  await expect(menu).toHaveAttribute('aria-expanded', 'true');
  await expect(page.getByRole('navigation', { name: 'Main' }).getByRole('link')).toHaveCount(10);
});

test('on a wide screen the sidebar is open and has no Menu button', async ({ page }) => {
  test.skip(page.viewportSize()!.width < 820, 'a phone folds the sidebar away');
  await page.goto('#/');
  await expect(page.getByRole('button', { name: 'Menu' })).toHaveCount(0);
  await expect(page.getByRole('navigation', { name: 'Main' }).getByRole('link')).toHaveCount(10);
  await expect(page.getByRole('complementary', { name: 'Knowsis' }).getByRole('link', { name: 'AI connections' })).toBeVisible();
});
