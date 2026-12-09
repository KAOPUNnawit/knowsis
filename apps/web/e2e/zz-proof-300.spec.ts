import { expect, test } from '@playwright/test';

// Temporary, for #300: fails on purpose so that the run uploads its trace. Removed before review.
test('fails on purpose to show the trace upload', async ({ page }) => {
  await page.goto('#/library');
  await expect(page.getByRole('heading', { name: 'No such heading 300' })).toBeVisible({ timeout: 2000 });
});
