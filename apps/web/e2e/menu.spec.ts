import { expect, test } from '@playwright/test';
import { openMenu } from './fixtures.ts';

test('on a phone the menu is a slim bar: Home comes first, and Menu opens and closes the links', async ({ page }) => {
  test.skip(page.viewportSize()!.width >= 820, 'the sidebar is always open on a wide screen');
  await page.goto('#/');
  const bar = page.getByRole('complementary', { name: 'Knowsis' });
  const menu = bar.getByRole('button', { name: 'Menu' });
  const links = page.getByRole('navigation', { name: 'Main' }).getByRole('link');
  // The bar is slim, and the screen's own heading is on the first screen.
  expect((await bar.boundingBox())!.height).toBeLessThanOrEqual(64);
  expect((await menu.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await expect(page.getByRole('heading', { level: 1 })).toBeInViewport({ ratio: 1 });
  await expect(menu).toHaveAttribute('aria-expanded', 'false');
  await expect(links).toHaveCount(0);

  await menu.click();
  await expect(menu).toHaveAttribute('aria-expanded', 'true');
  await expect(page.locator(`#${await menu.getAttribute('aria-controls')}`)).toBeVisible();
  await expect(links.first()).toBeVisible();
  await expect(bar.getByRole('link', { name: 'New material' })).toBeVisible();
  await expect(bar.getByRole('link', { name: 'AI connections' })).toBeVisible();

  // A tap on the screen that shows below the menu closes it; so does Escape, which hands the focus back to Menu.
  await page.mouse.click(5, page.viewportSize()!.height - 10);
  await expect(menu).toHaveAttribute('aria-expanded', 'false');
  await menu.click();
  await links.last().focus();
  await page.keyboard.press('Escape');
  await expect(menu).toHaveAttribute('aria-expanded', 'false');
  await expect(menu).toBeFocused();
  // Choosing a link opens its screen and closes the menu.
  await menu.click();
  // Examples is a long screen on a phone, which the scroll below needs.
  await page.getByRole('navigation', { name: 'Main' }).getByText('Miscellaneous', { exact: true }).click();
  await links.filter({ hasText: 'Examples' }).click();
  await expect(page).toHaveURL(/#\/misc$/);
  await expect(menu).toHaveAttribute('aria-expanded', 'false');
  await expect(links).toHaveCount(0);
  await expect(page.getByRole('heading', { level: 1 })).toBeInViewport({ ratio: 1 });

  // The link to the screen that is already open closes the menu too.
  await menu.click();
  await links.filter({ hasText: 'Examples' }).click();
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
  await expect(page.getByRole('navigation', { name: 'Main' }).getByRole('link')).toHaveCount(5);
});

test('on a phone the open menu closes when the keyboard moves past it, on Escape from the screen, and on Back', async ({ page }) => {
  test.skip(page.viewportSize()!.width >= 820, 'the sidebar is always open on a wide screen');
  await page.goto('#/');
  const bar = page.getByRole('complementary', { name: 'Knowsis' });
  const menu = bar.getByRole('button', { name: 'Menu' });
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('What do you want to make today?');

  // Tab past the menu's last link: the menu folds, and the control that takes the focus is not under the bar.
  await menu.click();
  await bar.getByRole('link', { name: 'AI connections' }).focus();
  await page.keyboard.press('Tab');
  await expect(menu).toHaveAttribute('aria-expanded', 'false');
  const focused = page.locator('main :focus');
  await expect(focused).toHaveCount(1);
  expect((await focused.boundingBox())!.y).toBeGreaterThanOrEqual((await bar.boundingBox())!.height);

  // Escape closes it from the screen below too.
  await menu.click();
  await page.evaluate(() => (document.activeElement as HTMLElement).blur());
  await page.keyboard.press('Escape');
  await expect(menu).toHaveAttribute('aria-expanded', 'false');

  // A link chosen from the menu hands the focus to the screen, and Back does not bring the menu with it.
  await menu.click();
  await bar.getByRole('link', { name: 'For MDCU' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('For MDCU');
  await expect(page.getByRole('main')).toBeFocused();
  await menu.click();
  await page.goBack();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('What do you want to make today?');
  await expect(menu).toHaveAttribute('aria-expanded', 'false');
});

test('on a phone the bar never covers the control that has the focus', async ({ page }) => {
  test.skip(page.viewportSize()!.width >= 820, 'the sidebar is always open on a wide screen');
  // Home's layout does not move as the focus moves, so each stop's place is the bar's doing alone.
  await page.goto('#/');
  await expect(page.locator('.shots a')).toHaveCount(4);
  const barBottom = (await page.getByRole('complementary', { name: 'Knowsis' }).boundingBox())!.height;
  // From the bottom of the screen back up to its top, by keyboard. The jump to the bottom is not the End key, whose
  // scroll is animated and would still be running at the first stops.
  await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
  await page.locator('main a').last().focus();
  const stop = () =>
    page.evaluate(() => {
      const el = document.activeElement!;
      return { inScreen: Boolean(el.closest('main')) && el.tagName !== 'MAIN', top: el.getBoundingClientRect().top, name: el.textContent?.trim().slice(0, 30) || el.tagName };
    });
  let stops = 0;
  for (; stops < 40 && (await stop()).inScreen; stops++) {
    // The page may still be scrolling the control into view, so its place is read until it settles.
    await expect.poll(async () => (await stop()).top, { message: `"${(await stop()).name}" is under the bar` }).toBeGreaterThanOrEqual(barBottom);
    await page.keyboard.press('Shift+Tab');
  }
  expect(stops).toBeGreaterThan(10);
  // A place the page scrolls to stops below the bar as well.
  await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
  expect(await page.getByRole('heading', { level: 1 }).evaluate((h1) => (h1.scrollIntoView({ block: 'start' }), h1.getBoundingClientRect().top))).toBeGreaterThanOrEqual(barBottom);
});

test('on a phone the menu opens over the screen, so opening and closing it leaves the page where it was', async ({ page }) => {
  // The page's fonts can land after the scroll. Here they land then on every run; until they do, the page has not
  // finished loading.
  let release = () => {};
  const held = new Promise<void>((done) => (release = done));
  await page.route(/\.woff2$/, async (route) => {
    await held;
    await route.continue();
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('#/', { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  const top = () => page.evaluate(() => Math.round(scrollY));
  await page.evaluate(() => scrollTo(0, 600));
  // As the fonts land the browser keeps the screen still by moving scrollY, so the place is read once they are in.
  release();
  await page.evaluate(() => document.fonts.ready);
  const left = await top();
  expect(left).toBeGreaterThan(400);
  const bar = page.getByRole('complementary', { name: 'Knowsis' });
  const menu = bar.getByRole('button', { name: 'Menu' });

  await menu.click();
  await expect(bar.getByRole('link', { name: 'AI connections' })).toBeVisible();
  // The bar keeps its height: the links lie over the screen and push nothing down.
  expect((await bar.boundingBox())!.height).toBeLessThanOrEqual(64);
  expect(await top()).toBe(left);
  await menu.click();
  await expect(menu).toHaveAttribute('aria-expanded', 'false');
  expect(await top()).toBe(left);
});

test('on a short phone screen the menu scrolls inside itself, so every link can be reached', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 500 });
  await page.goto('#/');
  const bar = page.getByRole('complementary', { name: 'Knowsis' });
  await bar.getByRole('button', { name: 'Menu' }).click();
  expect((await bar.boundingBox())!.height).toBeLessThanOrEqual(500);
  const last = bar.getByRole('link', { name: 'AI connections' });
  await last.scrollIntoViewIfNeeded();
  await expect(last).toBeInViewport({ ratio: 1 });
  expect((await last.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  // The menu scrolled, not the page behind it.
  expect(await page.evaluate(() => scrollY)).toBe(0);
  await last.click();
  await expect(page).toHaveURL(/#\/connections$/);
});

test('the fold begins under 820 px: at 820 the sidebar stands beside the screen', async ({ page }) => {
  for (const [width, folded] of [[820, false], [819, true]] as const) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto('#/');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Menu' }), `at ${width} px`).toHaveCount(folded ? 1 : 0);
    const side = (await page.getByRole('complementary', { name: 'Knowsis' }).boundingBox())!;
    const main = (await page.getByRole('main').boundingBox())!;
    expect(main.x >= side.width - 1, `at ${width} px the screen is beside the sidebar`).toBe(!folded);
  }
});

test('on a wide screen the sidebar is open and has no Menu button', async ({ page }) => {
  test.skip(page.viewportSize()!.width < 820, 'a phone folds the sidebar away');
  await page.goto('#/');
  await expect(page.getByRole('button', { name: 'Menu' })).toHaveCount(0);
  await expect(page.getByRole('navigation', { name: 'Main' }).getByRole('link')).toHaveCount(5);
  await expect(page.getByRole('complementary', { name: 'Knowsis' }).getByRole('link', { name: 'AI connections' })).toBeVisible();
});

test('the menu shows the first tools, and folds Case presentation, Spot test, Playground and Examples under Miscellaneous', async ({ page }) => {
  await page.goto('#/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('What do you want to make today?');
  await openMenu(page);
  const nav = page.getByRole('navigation', { name: 'Main' });
  const group = nav.locator('details.more');
  await expect(nav.getByRole('link')).toHaveText(['Home', 'For MDCU', 'Lecture Digested™', 'Peer Tutoring Studio', 'Handout ProMax™']);
  await expect(group).not.toHaveAttribute('open', '');
  // The group follows the pillars, behind a rule.
  const last = (await nav.getByRole('link', { name: 'Handout ProMax™' }).boundingBox())!;
  const fold = (await group.boundingBox())!;
  expect(fold.y).toBeGreaterThanOrEqual(last.y + last.height);
  expect(await group.evaluate((el) => getComputedStyle(el).borderTopWidth)).toBe('1px');

  // Open by keyboard: the summary takes the focus, Enter opens it.
  await group.locator('summary').focus();
  await page.keyboard.press('Enter');
  await expect(group).toHaveAttribute('open', '');
  const links = group.getByRole('link');
  await expect(links).toHaveText([/^Case presentation\s*Preview$/, /^Spot test\s*Preview$/, /^Playground\s*Preview$/, 'Examples']);
  await expect(group.locator('.tag')).toHaveText(['Preview', 'Preview', 'Preview']);

  // Every visible target is tall enough to touch.
  for (const target of [...(await nav.getByRole('link').all()), group.locator('summary')]) {
    expect((await target.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);

  // Each of the four opens its screen.
  for (const [name, heading] of [['Case presentation', 'Case presentation'], ['Spot test', 'Spot test'], ['Playground', 'Playground'], ['Examples', 'Examples']]) {
    await openMenu(page);
    if ((await group.getAttribute('open')) === null) await group.locator('summary').click();
    await links.filter({ hasText: name }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(heading);
  }
});

test('the Miscellaneous group opens on a screen inside it, and the person\'s own fold stays until the next move to one of its screens', async ({ page }) => {
  await page.goto('#/case');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Case presentation');
  await openMenu(page);
  const nav = page.getByRole('navigation', { name: 'Main' });
  const group = nav.locator('details.more');
  await expect(group).toHaveAttribute('open', '');
  await group.locator('summary').click();
  await expect(group).not.toHaveAttribute('open', '');
  // Leaving to a screen outside the group keeps it as the person left it; a move to a screen of the group opens it again.
  await nav.getByRole('link', { name: 'Home' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('What do you want to make today?');
  await openMenu(page);
  await expect(group).not.toHaveAttribute('open', '');
  await page.goto('#/spot');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Spot test');
  await openMenu(page);
  await expect(group).toHaveAttribute('open', '');
  // A review screen belongs to the group too: folded by hand on Spot test, it opens again there.
  await group.locator('summary').click();
  await expect(group).not.toHaveAttribute('open', '');
  await page.goto('#/spot/review');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Review');
  await openMenu(page);
  await expect(group).toHaveAttribute('open', '');
});
