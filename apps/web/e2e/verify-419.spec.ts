import { type Page, expect, test } from '@playwright/test';

// Verification for #419, not for merging: what lasts when a person leaves AI connections and comes back in the same
// tab, with no reload, and what a reload clears.

const noCompanion = (page: Page) => page.route('http://127.0.0.1:8780/**', (route) => route.abort('connectionrefused'));
const go = (page: Page, hash: string) => page.evaluate((h) => void (location.hash = h), hash);
const heading = (page: Page) => page.getByRole('heading', { name: 'AI connections', level: 1 });

async function leaveAndReturn(page: Page) {
  await go(page, '#/');
  await expect(heading(page)).toBeHidden();
  await go(page, '#/connections');
  await expect(heading(page)).toBeVisible();
  // The same document: no reload happened between the visits.
  expect(await page.evaluate(() => (window as unknown as { marker?: number }).marker)).toBe(419);
}

test('verify 419: drafts, the open form and the last test line outlast leaving AI connections, in memory only', async ({ page }) => {
  await noCompanion(page);
  await page.route('**/api/session', (route) => route.fulfill({ status: 401, json: { error: 'No session.' } }));
  await page.goto('#/connections');
  await expect(heading(page)).toBeVisible();
  await page.evaluate(() => void ((window as unknown as { marker: number }).marker = 419));

  // A local server that does not answer: a saved Connection whose test says Not working. Then a second address is typed
  // and not saved.
  await page.route('http://localhost:12345/**', (route) => route.abort('connectionrefused'));
  const localRow = page.locator('.row', { hasText: 'Models on your computer' });
  await localRow.getByLabel('Model server address').fill('http://localhost:12345/v1');
  await localRow.getByRole('button', { name: 'Save and test' }).click();
  await expect(localRow.getByText(/No model server answered at that address/)).toBeVisible();
  await localRow.getByLabel('Model server address').fill('http://localhost:9999/v1');

  const anthropic = page.locator('.row', { hasText: 'Anthropic' });
  await anthropic.getByRole('button', { name: 'Add key' }).click();
  await anthropic.getByLabel('Anthropic API key').fill('sk-ant-half-typed');
  await page.getByLabel('Judge code').fill('JUDGE-half-typed');

  await leaveAndReturn(page);

  // Said in the PR body: a half-typed key, the open Add key form and the last test's line stay.
  await expect.soft(anthropic.getByLabel('Anthropic API key')).toHaveValue('sk-ant-half-typed');
  await expect.soft(localRow.getByText(/No model server answered at that address/)).toBeVisible();
  await expect.soft(localRow.getByText('Not working', { exact: true })).toBeVisible();
  await expect.soft(localRow.getByLabel('Model server address')).toHaveValue('http://localhost:9999/v1');
  // Not named in the PR body: the judge code being typed stays too.
  await expect.soft(page.getByLabel('Judge code')).toHaveValue('JUDGE-half-typed');

  // The GitHub token being typed, and its open Add token form.
  const github = page.locator('.row', { hasText: 'GitHub' });
  await github.getByRole('button', { name: 'Add token' }).click();
  await github.getByLabel('GitHub token').fill('github_pat_half_typed');
  await leaveAndReturn(page);
  await expect.soft(github.getByLabel('GitHub token')).toHaveValue('github_pat_half_typed');

  // Nothing typed reaches storage.
  const stored = await page.evaluate(() => JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage }));
  expect.soft(stored).not.toContain('half');
  expect.soft(stored).not.toContain('9999');
  expect.soft(stored).toContain('localhost:12345');

  // A reload clears all of it.
  await page.reload();
  await expect(heading(page)).toBeVisible();
  await expect.soft(github.getByLabel('GitHub token')).toHaveCount(0);
  await expect.soft(anthropic.getByLabel('Anthropic API key')).toHaveCount(0);
  await expect.soft(page.getByLabel('Judge code')).toHaveValue('');
  await expect.soft(localRow.getByLabel('Model server address')).toHaveValue('http://localhost:12345/v1');
  await expect.soft(localRow.getByText(/No model server answered at that address/)).toHaveCount(0);
  await expect.soft(localRow.getByText('Saved, not tested', { exact: true })).toBeVisible();
});
