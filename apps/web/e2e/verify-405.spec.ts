import { type Page, expect, test } from '@playwright/test';
import { CORS, openMenu } from './fixtures.ts';

// Verification of #405 after its review (scratch; do not merge). Every request is answered by a fake.

const QUESTION = 'How do you want to connect an AI?';
const dialog = (page: Page) => page.getByRole('dialog', { name: QUESTION });
const noCompanion = (page: Page) => page.route('http://127.0.0.1:8780/**', (route) => route.abort('connectionrefused'));
const CLAUDE_OK = {
  id: 'msg_1', type: 'message', role: 'assistant', model: 'claude-haiku-5-5',
  content: [{ type: 'text', text: 'OK' }], stop_reason: 'end_turn', stop_details: null,
  usage: { input_tokens: 9, output_tokens: 1 },
};

/** A fake Ollama that lists `models` and answers a chat with OK; `hold` delays the model list. */
async function ollama(page: Page, models: string[], hold?: Promise<void>, counter?: { lists: number }) {
  await page.route('http://localhost:11434/**', async (route) => {
    const url = new URL(route.request().url());
    const method = route.request().method();
    const json = (body: unknown, status = 200) => route.fulfill({ status, json: body, headers: CORS });
    if (method === 'GET' && url.pathname === '/v1/models') {
      if (counter) counter.lists++;
      if (hold) await hold;
      return json({ object: 'list', data: models.map((id) => ({ id, object: 'model', created: 0, owned_by: 'library' })) });
    }
    if (method === 'POST' && url.pathname === '/v1/chat/completions') {
      const asked = (JSON.parse(route.request().postData() ?? '{}') as { model?: string }).model;
      return json({ id: 'chatcmpl-1', object: 'chat.completion', created: 0, model: asked, choices: [{ index: 0, message: { role: 'assistant', content: 'OK' }, finish_reason: 'stop' }], usage: { prompt_tokens: 5, completion_tokens: 1, total_tokens: 6 } });
    }
    if (url.pathname === '/api/ps') return json({ models: models.map((name) => ({ name, model: name, digest: name, context_length: 65536 })) });
    if (url.pathname === '/api/tags') return json({ models: models.map((name) => ({ name, model: name, digest: name })) });
    return json({ error: 'not found' }, 404);
  });
}

const timeless = (text: string | null) => (text ?? '').replace(/answered in [\d.]+ s/, 'answered in N s').replace(/\s+/g, ' ').trim();

const CASES: Record<string, { serve: (page: Page) => Promise<unknown>; setup: boolean; done: boolean }> = {
  'nothing answers': { serve: (page) => page.route('http://localhost:11434/**', (route) => route.abort('connectionrefused')), setup: true, done: false },
  'the server refuses this page (403)': { serve: (page) => page.route('http://localhost:11434/**', (route) => route.fulfill({ status: 403 })), setup: true, done: false },
  'a model is missing': { serve: (page) => ollama(page, ['qwen3.6:27b']), setup: true, done: true },
  'all good': { serve: (page) => ollama(page, ['gpt-oss:20b', 'gemma4:12b', 'qwen3.6:27b']), setup: false, done: true },
};

for (const [name, { serve, setup, done }] of Object.entries(CASES)) {
  test(`verify-405 local, ${name}: the card and the dialog show the same report`, async ({ page }) => {
    await noCompanion(page);
    await serve(page);
    await page.goto('#/connections');
    const card = page.locator('.row', { has: page.locator('#local-url') });
    // The card alone, as before #405.
    await card.getByRole('button', { name: 'Save and test' }).click();
    await expect(card.locator('.local-report [role=status]')).toBeVisible();
    const cardFirst = timeless(await card.locator('.local-report').textContent());

    await page.getByRole('button', { name: 'Choose how to connect' }).click();
    await dialog(page).getByRole('button', { name: /^Models on your computer/ }).click();
    await dialog(page).getByRole('button', { name: 'Save and test' }).click();
    await expect(dialog(page).getByText('Testing…')).toHaveCount(0);
    await expect(dialog(page).locator('.local-report [role=status]')).toBeVisible();
    const inDialog = timeless(await dialog(page).locator('.local-report').textContent());
    const cardNow = timeless(await card.locator('.local-report').textContent());
    console.log(`verify-405 [${name}] dialog: ${inDialog}`);
    const doneLine = (await dialog(page).locator('.done').count()) ? await dialog(page).locator('.done').textContent() : '(none)';
    console.log(`verify-405 [${name}] done line: ${doneLine}`);
    expect(inDialog).toBe(cardFirst);
    expect(cardNow).toBe(cardFirst);
    await expect(dialog(page).locator('.setup')).toHaveCount(setup ? 1 : 0);
    if (setup) await expect(dialog(page).locator('.setup')).toContainText('Then press Save and test again.');
    await expect(dialog(page).locator('.done')).toHaveCount(done ? 1 : 0);
    // The commands wrap inside the dialog, also at a phone's width.
    expect(await dialog(page).evaluate((d) => d.scrollWidth - d.clientWidth)).toBeLessThanOrEqual(0);
    // The card's lines keep #402's look.
    const style = await card.locator('.local-report .meta').evaluate((el) => getComputedStyle(el).fontSize);
    expect(style).toBe('13.5px');
  });
}

test('verify-405 Fully local Preset, its models missing: the dialog says a handout can be made, and Home says Ready', async ({ page }) => {
  await noCompanion(page);
  await page.addInitScript(() => localStorage.getItem('synapse.ai') ?? localStorage.setItem('synapse.ai', JSON.stringify({ preset: 'local' })));
  await ollama(page, ['llama3.2:1b']);
  await page.goto('#/connections');
  await page.getByRole('button', { name: 'Choose how to connect' }).click();
  await dialog(page).getByRole('button', { name: /^Models on your computer/ }).click();
  await dialog(page).getByRole('button', { name: 'Save and test' }).click();
  await expect(dialog(page).getByText('ollama pull gpt-oss:20b')).toBeVisible();
  await expect(dialog(page).getByText('ollama pull gemma4:12b')).toBeVisible();
  console.log(`verify-405 [fully local, missing] dialog: ${timeless(await dialog(page).textContent())}`);
  await expect(dialog(page).locator('.done')).toHaveText('Connected. Knowsis can make a handout now.');
  await page.keyboard.press('Escape');
  await page.goto('#/');
  console.log(`verify-405 [fully local, missing] Home: ${timeless(await page.locator('.hero .status').textContent())}`);
  await expect(page.locator('.hero .status')).toContainText('Ready');
});

test('verify-405 key way: a double click, Enter while testing and an empty key start one test', async ({ page }) => {
  await noCompanion(page);
  let calls = 0;
  let answer = () => {};
  const held = new Promise<void>((go) => (answer = go));
  await page.route('https://api.anthropic.com/**', async (route) => {
    calls++;
    await held;
    await route.fulfill({ json: CLAUDE_OK, headers: CORS });
  });
  await page.goto('#/connections');
  await page.getByRole('button', { name: 'Choose how to connect' }).click();
  await dialog(page).getByRole('button', { name: /^An API key/ }).click();
  const field = dialog(page).getByLabel('Anthropic API key');
  await field.fill('   ');
  await field.press('Enter');
  await page.waitForTimeout(500);
  await expect(dialog(page).getByText('Testing…')).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem('synapse.connections') ?? '')).not.toContain('anthropic');
  await field.fill('sk-ant-first');
  await dialog(page).getByRole('button', { name: 'Save and test' }).dblclick();
  await expect(dialog(page).getByText('Testing…')).toBeVisible();
  await field.fill('sk-ant-second');
  await field.press('Enter');
  await page.waitForTimeout(1000);
  console.log(`verify-405 [key] requests while the first test runs: ${calls}`);
  expect(calls).toBe(1);
  answer();
  await expect(dialog(page).locator('.done')).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('synapse.connections') ?? '')).toContain('sk-ant-first');
});

test('verify-405 local way: Enter in the address while a test runs starts no second test', async ({ page }) => {
  await noCompanion(page);
  let answer = () => {};
  const held = new Promise<void>((go) => (answer = go));
  const counter = { lists: 0 };
  await ollama(page, ['gpt-oss:20b', 'gemma4:12b', 'qwen3.6:27b'], held, counter);
  await page.goto('#/connections');
  await page.getByRole('button', { name: 'Choose how to connect' }).click();
  await dialog(page).getByRole('button', { name: /^Models on your computer/ }).click();
  const address = dialog(page).getByLabel('Model server address');
  await address.press('Enter');
  await expect(dialog(page).getByText('Testing…')).toBeVisible();
  await expect(dialog(page).getByRole('button', { name: 'Save and test' })).toBeDisabled();
  await address.press('Enter');
  await address.press('Enter');
  await page.waitForTimeout(1000);
  console.log(`verify-405 [local] model lists while the first test runs: ${counter.lists}`);
  expect(counter.lists).toBe(1);
  answer();
  await expect(dialog(page).locator('.done')).toBeVisible();
});

test('verify-405 the Knowsis App re-check on window focus: after the dialog closes, and after leaving the screen', async ({ page }) => {
  let health = 0;
  await page.route('http://127.0.0.1:8780/**', (route) => {
    if (new URL(route.request().url()).pathname === '/health') health++;
    return route.abort('connectionrefused');
  });
  await page.goto('#/connections');
  await page.getByRole('button', { name: 'Choose how to connect' }).click();
  await dialog(page).getByRole('button', { name: /^Sign in with ChatGPT/ }).click();
  await expect(dialog(page)).toContainText('The Knowsis App is not running');
  await page.waitForTimeout(500);
  const picked = health;
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect.poll(() => health).toBe(picked + 1);
  await dialog(page).getByRole('button', { name: 'Close' }).click();
  await expect(dialog(page)).toBeHidden();
  const closed = health;
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await page.waitForTimeout(1500);
  console.log(`verify-405 [focus] checks from two focus events after the dialog closed: ${health - closed}`);
  await page.goto('#/');
  await expect(page.locator('.hero .status')).toBeVisible();
  await page.waitForTimeout(500);
  const home = health;
  for (let i = 0; i < 3; i++) await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await page.waitForTimeout(1500);
  console.log(`verify-405 [focus] checks from three focus events on Home: ${health - home}`);
  expect(health).toBe(home);
});

test('verify-405 history and storage: Home’s link adds one entry, Back returns Home, and the dialog stores nothing', async ({ page }) => {
  await noCompanion(page);
  await page.goto('#/');
  await expect(page.locator('.hero .status').getByRole('link', { name: 'Connect an AI' })).toBeVisible();
  // The router keeps its scroll places in sessionStorage; that key is the router's, not the dialog's.
  const kept = () => page.evaluate(() => JSON.stringify([localStorage, sessionStorage].map((store) => Object.fromEntries(Object.keys(store).filter((k) => k !== 'vue-router:scroll').sort().map((k) => [k, store.getItem(k)])))));
  const before = await kept();
  const length = await page.evaluate(() => history.length);
  await page.locator('.hero .status').getByRole('link', { name: 'Connect an AI' }).click();
  await expect(dialog(page)).toBeVisible();
  await expect(page).toHaveURL(/#\/connections$/);
  expect(await page.evaluate(() => history.length)).toBe(length + 1);
  await dialog(page).getByRole('button', { name: /^Sign in with ChatGPT/ }).click();
  await dialog(page).getByRole('button', { name: 'Back' }).click();
  await dialog(page).getByRole('button', { name: 'Not now' }).click();
  await expect(dialog(page)).toBeHidden();
  const after = await kept();
  console.log(`verify-405 [storage] before: ${before}`);
  console.log(`verify-405 [storage] after: ${after}`);
  expect(after).toBe(before);
  await page.goBack();
  await expect(page).toHaveURL(/#\/$/);
  await expect(page.locator('.hero .status').getByRole('link', { name: 'Connect an AI' })).toBeVisible();
});

test('verify-405 with a Connection: the sidebar link on AI connections adds no entry and asks nothing; the button still opens the question', async ({ page }) => {
  await noCompanion(page);
  await page.addInitScript(() => localStorage.getItem('synapse.connections') ?? localStorage.setItem('synapse.connections', JSON.stringify({ anthropic: { apiKey: 'sk-ant-e2e' } })));
  await page.goto('#/connections');
  await expect(page.getByRole('heading', { name: 'AI connections' })).toBeVisible();
  const length = await page.evaluate(() => history.length);
  await openMenu(page);
  await page.getByRole('complementary', { name: 'Knowsis' }).getByRole('link', { name: 'AI connections' }).click();
  await page.waitForTimeout(500);
  await expect(dialog(page)).toBeHidden();
  expect(await page.evaluate(() => history.length)).toBe(length);
  await page.getByRole('button', { name: 'Choose how to connect' }).click();
  await expect(dialog(page)).toBeVisible();
  await expect(dialog(page).getByRole('button', { name: /^Sign in with ChatGPT/ })).toBeFocused();
});

test('verify-405 a model server address that is not Ollama’s: the local step still says the address filled in is Ollama’s', async ({ page }) => {
  await noCompanion(page);
  await page.addInitScript(() => localStorage.getItem('synapse.connections') ?? localStorage.setItem('synapse.connections', JSON.stringify({ local: { baseURL: 'http://localhost:1234/v1' } })));
  await page.goto('#/connections');
  await page.getByRole('button', { name: 'Choose how to connect' }).click();
  await dialog(page).getByRole('button', { name: /^Models on your computer/ }).click();
  await expect(dialog(page).getByLabel('Model server address')).toHaveValue('http://localhost:1234/v1');
  await expect(dialog(page)).toContainText('The address filled in is Ollama’s. LM Studio uses a different one, so paste LM Studio’s own address instead.');
  await dialog(page).getByRole('button', { name: 'Close' }).click();
  // Forgotten, with nothing else connected: the sidebar's link asks the question, and the step says the same.
  await page.locator('.row', { has: page.locator('#local-url') }).getByRole('button', { name: 'Forget' }).click();
  await openMenu(page);
  await page.getByRole('complementary', { name: 'Knowsis' }).getByRole('link', { name: 'AI connections' }).click();
  await expect(dialog(page)).toBeVisible();
  await dialog(page).getByRole('button', { name: /^Models on your computer/ }).click();
  await expect(dialog(page).getByLabel('Model server address')).toHaveValue('http://localhost:1234/v1');
  await expect(dialog(page)).toContainText('The address filled in is Ollama’s.');
});

test('verify-405 judge mode answered late: the question waits and is not asked', async ({ page }) => {
  await noCompanion(page);
  await page.route('**/api/session', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 2500));
    await route.fulfill({ json: { role: 'judge' } });
  });
  await page.goto('#/connections?connect');
  await expect(page.locator('#judge-h')).toBeVisible();
  await expect(page).toHaveURL(/#\/connections$/);
  await page.waitForTimeout(500);
  await expect(dialog(page)).toBeHidden();
});

test('verify-405 a judge signed out, answered late: the question opens once the site has answered', async ({ page }) => {
  await noCompanion(page);
  await page.route('**/api/session', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 2500));
    await route.fulfill({ status: 401, json: { error: 'No session' } });
  });
  await page.goto('#/connections?connect');
  await expect(dialog(page)).toBeVisible();
  await expect(page).toHaveURL(/#\/connections$/);
  await expect(dialog(page).getByRole('button', { name: /^Sign in with ChatGPT/ })).toBeFocused();
});
