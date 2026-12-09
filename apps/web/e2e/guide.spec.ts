import { type Page, expect, test } from '@playwright/test';
import { openMenu } from './fixtures.ts';

const sideways = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const opened = async (page: Page) => {
  await expect(page).toHaveURL(/#\/guide$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Guide' })).toBeVisible();
};

test('Home says to look here first, and its link opens the Guide', async ({ page }) => {
  await page.goto('#/');
  await expect(page.getByRole('heading', { level: 1, name: 'What do you want to make today?' })).toBeVisible();
  await page.getByRole('link', { name: 'New here? See how Knowsis works' }).click();
  await opened(page);
});

test('the quiet Guide link in the sidebar opens the Guide, and the main menu keeps its nine links', async ({ page }) => {
  await page.goto('#/gallery');
  await expect(page.getByRole('heading', { level: 1, name: 'Gallery' })).toBeVisible();
  await openMenu(page);
  const side = page.getByRole('complementary', { name: 'Knowsis' });
  await expect(side.getByRole('navigation', { name: 'Main' }).getByRole('link')).toHaveCount(9);
  await side.getByRole('link', { name: 'Guide', exact: true }).click();
  await opened(page);
});

test('the Guide has five Start here steps and each pillar has its four steps', async ({ page }) => {
  await page.goto('#/guide');
  await opened(page);
  const start = page.getByRole('region', { name: 'Start here' });
  const steps = start.locator('ol > li');
  await expect(steps).toHaveCount(5);
  await expect(steps).toContainText(['Anthropic', 'Handout ProMax', 'Stages', 'high-severity', 'Anki']);
  for (const step of await steps.all()) await expect(step.getByRole('link')).toHaveCount(1);

  const pillars = page.getByRole('region', { name: 'How each pillar works' });
  await expect(pillars.getByRole('heading', { level: 3 })).toHaveText(['Lecture', 'Peer Tutoring Studio', 'Handout ProMax™']);
  const says = ['Lecture Format file', 'Tutor PDF', 'one topic per page'];
  const groups = pillars.locator('section');
  await expect(groups).toHaveCount(3);
  for (const [i, phrase] of says.entries()) {
    const group = groups.nth(i);
    await expect(group.locator('li')).toHaveCount(4);
    await expect(group.locator('li').filter({ hasText: phrase })).toHaveCount(1);
    await expect(group.getByRole('link')).toHaveCount(1);
  }
  expect(await sideways(page)).toBeLessThanOrEqual(0);
});

test('a step links to its screen, and a pillar links to its own', async ({ page }) => {
  await page.goto('#/guide');
  await opened(page);
  await page.getByRole('region', { name: 'Start here' }).getByRole('link', { name: 'Open AI connections' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'AI connections' })).toBeVisible();
  await page.goBack();
  await opened(page);
  await page.getByRole('region', { name: 'How each pillar works' }).locator('section').nth(2).getByRole('link').click();
  await expect(page.getByRole('heading', { level: 1, name: 'Handout ProMax™' })).toBeVisible();
});
