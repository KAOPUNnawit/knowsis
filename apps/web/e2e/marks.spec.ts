import { expect } from '@playwright/test';
import { openMenu, test } from './fixtures.ts';

test('the names Knowsis and Handout ProMax carry the ™ mark where they stand as names', async ({ page }) => {
  await page.goto('#/');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  // The sidebar keeps its plain accessible name; the brand it shows carries the mark.
  const side = page.getByRole('complementary', { name: 'Knowsis', exact: true });
  await expect(side.locator('.brand')).toContainText('Knowsis™');
  await expect(page.locator('.hero .eyebrow')).toHaveText('Knowsis™ Studio');
  await expect(page.locator('.pillar h3')).toHaveText(['Lecture Digested™', 'Peer Tutoring Studio', 'Handout ProMax™']);
  await openMenu(page);
  await side.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Handout ProMax™' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Handout ProMax™');
  await expect(page.locator('.crumbs')).toHaveText('Handout ProMax™');
  // A sentence that mentions a name in passing stays plain.
  await expect(page.getByText('Knowsis draws each page in this browser')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
});
