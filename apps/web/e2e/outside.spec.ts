import { expect } from '@playwright/test';
import { test } from './fixtures.ts';

// A screen test that waits on a server outside this machine fails when that server is slow (#315).
test('a request no test answers never leaves this machine', async ({ page }) => {
  await page.goto('#/');
  const reached = await page.evaluate(() => fetch('https://example.com/', { mode: 'no-cors' }).then(() => true, () => false));
  expect(reached).toBe(false);
});
