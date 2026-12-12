import { type Page, expect } from '@playwright/test';
import { CORS, test } from './fixtures.ts';

interface Plan { signedIn: boolean; email: string | null; planUsage: boolean }
const OUT: Plan = { signedIn: false, email: null, planUsage: false };
const IN: Plan = { signedIn: true, email: 'student@example.com', planUsage: true };

/**
 * A Companion whose ChatGPT sign-in the test steers by changing `plan`. It answers what the real one does
 * (companion/README.md, "Sign in with ChatGPT"): the Studio never gets an address, a code or a token.
 */
async function companion(page: Page, plan: Plan, answers: { revoked?: boolean; notStarted?: string; models?: unknown[] } = {}) {
  const calls: string[] = [];
  await page.route('http://127.0.0.1:8780/**', (route) => {
    const { pathname } = new URL(route.request().url());
    const call = `${route.request().method()} ${pathname}`;
    calls.push(call);
    const json = (body: unknown, status = 200) => route.fulfill({ status, json: body, headers: CORS });
    if (call === 'GET /health') return json({ ok: true, name: 'knowsis-companion', version: '0.1.0', runMode: 'Knowsis App' });
    if (call === 'GET /capabilities') return json({ gpus: [], auto: null, whisperCpp: [] });
    if (call === 'GET /chatgpt') return json(plan);
    if (call === 'POST /chatgpt/sign-in') return json(answers.notStarted ? { started: false, detail: answers.notStarted } : { started: true });
    if (call === 'POST /chatgpt/sign-out') {
      Object.assign(plan, OUT);
      return json({ signedIn: false, revoked: answers.revoked ?? true });
    }
    // OpenAI's entries, which the Companion passes on, name a model by `slug`.
    if (call === 'GET /chatgpt/v1/models') return json({ models: answers.models ?? [{ slug: 'gpt-6-luna', display_name: 'GPT-6 Luna', visibility: 'list' }, { id: 'a-model-of-tomorrow' }] });
    return json({ detail: 'Not Found' }, 404);
  });
  return calls;
}

const row = (page: Page) => page.locator('.row', { hasText: 'ChatGPT Plus or Pro' });
const saved = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem('synapse.connections') ?? '{}') as Record<string, unknown>);

test('the ChatGPT row waits for the Knowsis App when no Companion answers', async ({ page }) => {
  await page.route('http://127.0.0.1:8780/**', (route) => route.abort('connectionrefused'));
  await page.goto('#/connections');
  await expect(row(page).getByText('comes with the Knowsis App')).toBeVisible();
  await expect(row(page).getByText('Local only')).toBeVisible();
  await expect(row(page).getByRole('button', { name: 'Continue with ChatGPT' })).toBeDisabled();
  // The way to get it is on the row: the newest release's program for Windows.
  await expect(row(page).getByRole('link', { name: 'Download the Knowsis App' })).toHaveAttribute('href', 'https://github.com/kaopunnawit/knowsis/releases/latest/download/KnowsisApp.exe');
});

test('Continue with ChatGPT has the Companion open the sign-in, and the row turns signed in when the Companion says so', async ({ page }) => {
  const plan = { ...OUT };
  const calls = await companion(page, plan);
  await page.goto('#/connections');
  await expect(row(page).getByText('Not connected')).toBeVisible();
  await expect(row(page).getByRole('link', { name: 'Download the Knowsis App' })).toHaveCount(0);
  await row(page).getByRole('button', { name: 'Continue with ChatGPT' }).click();

  await expect(row(page).getByText('Waiting for sign-in…')).toBeVisible();
  await expect(row(page).getByRole('status')).toHaveText('Finish signing in on OpenAI’s page, which the Knowsis App opened in your browser.');
  await expect(row(page).getByRole('button', { name: 'Continue with ChatGPT' })).toBeDisabled();
  expect(calls.filter((c) => c === 'POST /chatgpt/sign-in')).toHaveLength(1);
  expect(await saved(page)).not.toHaveProperty('chatgpt');

  Object.assign(plan, IN);
  await expect(row(page).getByText('Signed in as student@example.com')).toBeVisible();
  await expect(row(page).getByText('Connected', { exact: true })).toBeVisible();
  await expect(row(page).getByRole('button', { name: 'Sign out of ChatGPT', exact: true })).toHaveText('Sign out');
  await expect(row(page).getByRole('button', { name: 'Continue with ChatGPT' })).toHaveCount(0);
  // The plan's own list fills the Role pickers. Neither it nor the Connection is stored: both are read from the Companion again.
  await expect(page.getByLabel('Writer model').locator('optgroup[label="ChatGPT plan"] option')).toHaveText(['GPT-6 Luna', 'a-model-of-tomorrow']);
  await expect(page.getByLabel('Writer model')).toHaveValue('chatgpt|gpt-6-luna');
  expect(await saved(page)).not.toHaveProperty('chatgpt');
  expect(await page.evaluate(() => localStorage.getItem('synapse.ai') ?? '')).not.toContain('gpt-6-luna');
});

test('a sign-in that does not allow plan usage is shown as one no Role can use', async ({ page }) => {
  await companion(page, { ...IN, planUsage: false });
  await page.goto('#/connections');
  await expect(row(page).getByText('Signed in as student@example.com')).toBeVisible();
  await expect(row(page).getByText('No plan usage')).toBeVisible();
  await expect(row(page).getByRole('status')).toContainText('does not allow plan usage, so no Role can use it');
  await expect(row(page).getByRole('button', { name: 'Sign out of ChatGPT' })).toBeVisible();
  expect(await saved(page)).not.toHaveProperty('chatgpt');
});

test('a plan whose models Knowsis does not know says to pick one for each Role, until a Role names one', async ({ page }) => {
  await companion(page, { ...IN }, { models: [{ slug: 'a-model-of-tomorrow', display_name: 'A model of tomorrow', visibility: 'list' }] });
  await page.goto('#/connections');
  await expect(row(page).getByText('Connected', { exact: true })).toBeVisible();
  await expect(row(page).getByRole('status')).toHaveText('Knowsis does not know this plan’s models yet, so Automatic gives them no Role. To use the plan, pick one of its models for each Role above.');
  await expect(page.getByLabel('Writer model')).toHaveValue('');
  await page.getByLabel('Writer model').selectOption('chatgpt|a-model-of-tomorrow');
  await expect(row(page).getByRole('status')).toHaveCount(0);
});

test('Sign out says when OpenAI did not confirm, and offers the sign-in again', async ({ page }) => {
  const calls = await companion(page, { ...IN }, { revoked: false });
  await page.goto('#/connections');
  await expect(row(page).getByText('Connected', { exact: true })).toBeVisible();
  await row(page).getByRole('button', { name: 'Sign out of ChatGPT' }).click();

  await expect(row(page).getByText('Not connected')).toBeVisible();
  await expect(row(page).getByRole('status')).toHaveText('Signed out on this computer. OpenAI did not confirm that it ended the sign-in on its side.');
  await expect(row(page).getByRole('button', { name: 'Continue with ChatGPT' })).toBeEnabled();
  expect(calls).toContain('POST /chatgpt/sign-out');
  await expect.poll(async () => await saved(page)).not.toHaveProperty('chatgpt');
});

test('a sign-in the Companion did not start shows the Companion’s own sentence, and keeps waiting', async ({ page }) => {
  await companion(page, { ...OUT }, { notStarted: 'A ChatGPT sign-in is already open in the browser. Finish it there, or try again in half a minute.' });
  await page.goto('#/connections');
  await row(page).getByRole('button', { name: 'Continue with ChatGPT' }).click();
  await expect(row(page).getByRole('status')).toHaveText('A ChatGPT sign-in is already open in the browser. Finish it there, or try again in half a minute.');
  await expect(row(page).getByText('Waiting for sign-in…')).toBeVisible();
});
