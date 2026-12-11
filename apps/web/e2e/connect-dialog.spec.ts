import { type Page, expect, test } from '@playwright/test';
import { CORS, connect, openMenu } from './fixtures.ts';

// The dialog that asks which of three ways to connect an AI (#399). It uses the screen's own sign-in, key and local
// model parts, so every request here is answered by a fake, as in chatgpt.spec.ts and connections.spec.ts.

const QUESTION = 'How do you want to connect an AI?';
const dialog = (page: Page) => page.getByRole('dialog', { name: QUESTION });

/** A Companion whose ChatGPT sign-in the test steers by changing `plan`, as chatgpt.spec.ts does. */
async function companion(page: Page, plan: { signedIn: boolean; email: string | null; planUsage: boolean }) {
  await page.route('http://127.0.0.1:8780/**', (route) => {
    const call = `${route.request().method()} ${new URL(route.request().url()).pathname}`;
    const json = (body: unknown, status = 200) => route.fulfill({ status, json: body, headers: CORS });
    if (call === 'GET /health') return json({ ok: true, name: 'knowsis-companion', version: '0.1.0', runMode: 'Knowsis App' });
    if (call === 'GET /capabilities') return json({ gpus: [], auto: null, whisperCpp: [] });
    if (call === 'GET /chatgpt') return json(plan);
    if (call === 'POST /chatgpt/sign-in') return json({ started: true });
    if (call === 'GET /chatgpt/v1/models') return json({ models: [{ slug: 'gpt-6-luna' }] });
    return json({ detail: 'Not Found' }, 404);
  });
}
const noCompanion = (page: Page) => page.route('http://127.0.0.1:8780/**', (route) => route.abort('connectionrefused'));

test('with no AI connected, Connect an AI on Home asks which of three ways, ChatGPT first, and Escape gives the keyboard back', async ({ page }) => {
  await noCompanion(page);
  await page.goto('#/');
  await page.locator('.hero .status').getByRole('link', { name: 'Connect an AI' }).click();

  await expect(dialog(page)).toBeVisible();
  // The question opens once: the address loses what asked for it, so a reload asks nothing.
  await expect(page).toHaveURL(/#\/connections$/);
  await expect(dialog(page).locator('.way b')).toHaveText(['Sign in with ChatGPT', 'Models on this computer', 'An API key']);
  await expect(dialog(page).locator('.way .meta')).toHaveText([
    'For people with ChatGPT Plus or Pro. Needs the Knowsis App on this computer.',
    'For private or offline work. Needs the Knowsis App and a powerful computer, and making material can take a long time.',
    'For people with an API key from Anthropic, Google, OpenAI or OpenRouter.',
  ]);
  await expect(dialog(page).getByRole('button', { name: /^Sign in with ChatGPT/ })).toBeFocused();

  await page.keyboard.press('Escape');
  await expect(dialog(page)).toBeHidden();
  await expect(page.getByRole('button', { name: 'Choose how to connect' })).toBeFocused();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'AI connections' })).toBeVisible();
  await expect(dialog(page)).toBeHidden();
});

test('the key way says a key is apart from a chat plan, saves and tests the key, and says the AI is connected', async ({ page }) => {
  await noCompanion(page);
  await page.route('https://api.anthropic.com/**', (route) =>
    route.fulfill({
      json: {
        id: 'msg_1', type: 'message', role: 'assistant', model: 'claude-haiku-5-5',
        content: [{ type: 'text', text: 'OK' }], stop_reason: 'end_turn', stop_details: null,
        usage: { input_tokens: 9, output_tokens: 1 },
      },
      headers: CORS,
    }),
  );
  await page.goto('#/connections');
  await expect(dialog(page)).toBeHidden();
  const opener = page.getByRole('button', { name: 'Choose how to connect' });
  await opener.click();
  await dialog(page).getByRole('button', { name: /^An API key/ }).click();

  await expect(dialog(page)).toContainText('A Claude Pro or Google AI Pro plan does not include an API key: a key is made in the provider’s developer console and billed apart from the plan.');
  await dialog(page).getByLabel('Provider').selectOption('anthropic');
  await expect(dialog(page).getByRole('link', { name: 'Get a key' })).toHaveAttribute('href', 'https://console.anthropic.com/settings/keys');
  await dialog(page).getByLabel('Anthropic API key').fill('sk-ant-e2e-dialog');
  await dialog(page).getByRole('button', { name: 'Save and test' }).click();

  await expect(dialog(page).getByText(/claude-haiku-5-5 answered in/)).toBeVisible();
  await expect(dialog(page).locator('.done')).toHaveText('Connected. Knowsis can make a handout now.');
  // The same Connection the Providers list shows: the dialog keeps no key of its own.
  await expect(page.locator('.row', { hasText: 'Anthropic' }).getByText('····alog')).toBeAttached();
  await dialog(page).getByRole('button', { name: 'Done' }).click();
  await expect(dialog(page)).toBeHidden();
  await expect(opener).toBeFocused();
});

test('the local way says what it needs before the person commits, and says when no model server answers', async ({ page }) => {
  await noCompanion(page);
  await page.route('http://localhost:11434/**', (route) => route.abort('connectionrefused'));
  await page.goto('#/connections');
  await page.getByRole('button', { name: 'Choose how to connect' }).click();
  await expect(dialog(page).getByRole('button', { name: /^Models on this computer/ })).toContainText('a powerful computer, and making material can take a long time');
  await dialog(page).getByRole('button', { name: /^Models on this computer/ }).click();

  await expect(dialog(page)).toContainText('Start Ollama or LM Studio on this computer, then save its address and test it.');
  await dialog(page).getByRole('button', { name: 'Save and test' }).click();
  await expect(dialog(page).getByRole('status')).toContainText('No model server answered at that address');
  await expect(dialog(page).locator('.done')).toHaveCount(0);
  await dialog(page).getByRole('button', { name: 'Back' }).click();
  await expect(dialog(page).locator('.way')).toHaveCount(3);
});

test('the ChatGPT way offers the Knowsis App when no Companion answers', async ({ page }) => {
  await noCompanion(page);
  await page.goto('#/connections');
  await page.getByRole('button', { name: 'Choose how to connect' }).click();
  await dialog(page).getByRole('button', { name: /^Sign in with ChatGPT/ }).click();
  await expect(dialog(page)).toContainText('The Knowsis App is not running on this computer.');
  await expect(dialog(page).getByRole('link', { name: 'Download the Knowsis App' })).toHaveAttribute('href', 'https://github.com/kaopunnawit/knowsis/releases/latest/download/KnowsisApp.exe');
  await expect(dialog(page).getByRole('button', { name: 'Continue with ChatGPT' })).toBeDisabled();
});

test('the ChatGPT way signs in through the Companion and ends connected, storing nothing about the plan', async ({ page }) => {
  const plan = { signedIn: false, email: null as string | null, planUsage: false };
  await companion(page, plan);
  await page.goto('#/connections');
  await page.getByRole('button', { name: 'Choose how to connect' }).click();
  await dialog(page).getByRole('button', { name: /^Sign in with ChatGPT/ }).click();
  await dialog(page).getByRole('button', { name: 'Continue with ChatGPT' }).click();
  await expect(dialog(page).getByRole('status')).toHaveText('Finish signing in on OpenAI’s page, which the Knowsis App opened in your browser.');

  Object.assign(plan, { signedIn: true, email: 'student@example.com', planUsage: true });
  await expect(dialog(page).locator('.done')).toContainText(/^Connected/);
  expect(await page.evaluate(() => `${localStorage.getItem('synapse.connections')} ${localStorage.getItem('synapse.ai')}`)).not.toMatch(/chatgpt|gpt-6-luna/);
});

test('a ChatGPT sign-in without plan usage says so in the dialog, and offers to sign out', async ({ page }) => {
  await companion(page, { signedIn: true, email: 'student@example.com', planUsage: false });
  await page.goto('#/connections');
  await page.getByRole('button', { name: 'Choose how to connect' }).click();
  await dialog(page).getByRole('button', { name: /^Sign in with ChatGPT/ }).click();
  await expect(dialog(page).getByRole('status')).toContainText('does not allow plan usage, so no Role can use it');
  await expect(dialog(page).getByRole('button', { name: 'Sign out of ChatGPT' })).toBeVisible();
  await expect(dialog(page).locator('.done')).toHaveCount(0);
});

test('a person with a Connection is not stopped by the question on the way to AI connections', async ({ page }) => {
  await connect(page);
  await noCompanion(page);
  await page.goto('#/');
  await openMenu(page);
  await page.getByRole('complementary', { name: 'Knowsis' }).getByRole('link', { name: 'AI connections' }).click();
  await expect(page.getByRole('heading', { name: 'AI connections' })).toBeVisible();
  await page.goto('#/connections?connect');
  await expect(page).toHaveURL(/#\/connections$/);
  await expect(dialog(page)).toBeHidden();
});

test('in judge mode the AI is Knowsis’s, so the question is not asked', async ({ page }) => {
  await noCompanion(page);
  await page.route('**/api/session', (route) => route.fulfill({ json: { role: 'judge' } }));
  await page.goto('#/connections?connect');
  await expect(page.locator('#judge-h')).toBeVisible();
  await expect(page).toHaveURL(/#\/connections$/);
  await expect(dialog(page)).toBeHidden();
  await expect(page.getByRole('button', { name: 'Choose how to connect' })).toHaveCount(0);
});
