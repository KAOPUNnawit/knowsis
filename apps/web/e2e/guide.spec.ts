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

test('the quiet Guide link in the sidebar opens the Guide, and the main menu keeps its five links outside the folded group', async ({ page }) => {
  await page.goto('#/mdcu');
  await expect(page.getByRole('heading', { level: 1, name: 'For MDCU' })).toBeVisible();
  await openMenu(page);
  const side = page.getByRole('complementary', { name: 'Knowsis' });
  await expect(side.getByRole('navigation', { name: 'Main' }).getByRole('link')).toHaveCount(5);
  await side.getByRole('link', { name: 'Guide', exact: true }).click();
  await opened(page);
});

test('the Guide has five Start here steps and each pillar has its four steps', async ({ page }) => {
  await page.goto('#/guide');
  await opened(page);
  const start = page.getByRole('region', { name: 'Start here' });
  const steps = start.locator('ol > li');
  await expect(steps).toHaveCount(5);
  // The steps are numbered: a list class that hides its markers would lose the order.
  expect(await steps.first().evaluate((li) => getComputedStyle(li).listStyleType)).toBe('decimal');
  await expect(steps).toContainText(['Anthropic', 'Handout ProMax', 'Stages', 'high-severity', 'Anki']);
  for (const step of await steps.all()) await expect(step.getByRole('link')).toHaveCount(1);

  const pillars = page.getByRole('region', { name: 'How each pillar works' });
  await expect(pillars.getByRole('heading', { level: 3 })).toHaveText(['Lecture Digested™', 'Peer Tutoring Studio', 'Handout ProMax™']);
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

test('every step links to its screen, and every pillar to its own', async ({ page }) => {
  // Link text, then the heading of the screen it must open.
  const start = [['Open AI connections', 'AI connections'], ['Open Home', 'What do you want to make today?'], ['See your Jobs', 'Library'], ['Open the handout Review screen', 'Review'], ['Find it in All Jobs', 'Library']] as const;
  const pillars = [['Open Lecture Digested™', 'Lecture Digested™'], ['Open Peer Tutoring Studio', 'Deck builder'], ['Open Handout ProMax™', 'Handout ProMax™']] as const;
  for (const [region, links] of [['Start here', start], ['How each pillar works', pillars]] as const)
    for (const [link, heading] of links) {
      await page.goto('#/guide');
      await opened(page);
      await page.getByRole('region', { name: region }).getByRole('link', { name: link, exact: true }).click();
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(heading);
    }
});
