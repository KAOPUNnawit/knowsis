import { type Page, expect } from '@playwright/test';
import { test } from './fixtures.ts';

// Verification of #423, round 2 (do not merge). Every test is a tab that has not chosen to look around.
test.use({ lookedAround: false });

const QUESTION = 'How do you want to connect an AI?';
const WARNING = 'Knowsis cannot make new material without an AI';
const dialog = (page: Page) => page.getByRole('dialog', { name: QUESTION });
const warning = (page: Page) => page.getByRole('dialog', { name: WARNING });
const heading = (page: Page) => page.getByRole('heading', { level: 1 });
const noCompanion = (page: Page) => page.route('http://127.0.0.1:8780/**', (route) => route.abort('connectionrefused'));
const flag = (page: Page) => page.evaluate(() => sessionStorage.getItem('knowsis.lookAround'));

// I again: Escape twice on an arrival question, then wait for the flag rather than reading it at once.
test('I2 Escape twice on an arrival question with no earlier click: the tab ends up looking around', async ({ page }) => {
  await noCompanion(page);
  await page.goto('#/lecture');
  await expect(dialog(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(warning(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('dialog[open]')).toHaveCount(0);
  const at = Date.now();
  await expect.poll(() => flag(page), { timeout: 5000 }).toBe('true');
  console.log(`I2: the flag was set ${Date.now() - at} ms after the last dialog closed`);
  await expect(heading(page)).toBeFocused();
  await page.goto('#/handout');
  await expect(heading(page)).toBeVisible();
  await page.waitForTimeout(1000);
  await expect(page.locator('dialog[open]')).toHaveCount(0);
});

// H1: the warning is open and the person goes Back to Home: nothing is chosen for them, and the next screen asks again.
test('H1 Back to Home from the warning chooses nothing, and the screen asks again on Forward', async ({ page }) => {
  await noCompanion(page);
  await page.goto('#/');
  await expect(heading(page)).toHaveText('What do you want to make today?');
  await page.goto('#/lecture');
  await dialog(page).getByRole('button', { name: 'Not now' }).click();
  await expect(warning(page)).toBeVisible();
  await page.goBack();
  await expect(heading(page)).toHaveText('What do you want to make today?');
  await expect(page.locator('dialog[open]')).toHaveCount(0);
  await page.waitForTimeout(500);
  expect(await flag(page)).toBeNull();
  await page.goForward();
  await expect(page).toHaveURL(/#\/lecture$/);
  await expect(dialog(page)).toBeVisible();
});

// H2: the question is open and the person goes Back to another screen that asks: one question, still open.
test('H2 Back from a question to another screen that asks keeps one question open', async ({ page }) => {
  await noCompanion(page);
  await page.goto('#/handout');
  await expect(dialog(page)).toBeVisible();
  await page.goto('#/lecture');
  await expect(heading(page)).toBeVisible();
  await expect(dialog(page)).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(/#\/handout$/);
  await expect(dialog(page)).toBeVisible();
  await expect(page.locator('dialog[open]')).toHaveCount(1);
});

// H3: the warning is open and the person goes Back to another screen that asks: what shows, and what Look around does.
test('H3 Back from the warning to another screen that asks', async ({ page }) => {
  await noCompanion(page);
  await page.goto('#/handout');
  await expect(dialog(page)).toBeVisible();
  await page.goto('#/lecture');
  await dialog(page).getByRole('button', { name: 'Not now' }).click();
  await expect(warning(page)).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(/#\/handout$/);
  await page.waitForTimeout(500);
  const open = await page.locator('dialog[open]').evaluateAll((els) => els.map((el) => el.getAttribute('aria-labelledby')));
  console.log(`H3: open over the handout screen: ${JSON.stringify(open)}`);
  await expect(page.locator('dialog[open]')).toHaveCount(1);
});
