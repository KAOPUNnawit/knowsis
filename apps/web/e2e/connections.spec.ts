import { expect } from '@playwright/test';
import { test } from './fixtures.ts';

const KEY = 'sk-ant-e2e-test-Z9Y8';

test('adds an Anthropic key, tests it and keeps the key out of URLs and the console', async ({ page }) => {
  const printed: string[] = [];
  page.on('console', (message) => printed.push(message.text()));
  const keySentTo = new Set<string>();
  page.on('request', (request) => {
    expect(request.url()).not.toContain(KEY);
    if (Object.values(request.headers()).some((v) => v.includes(KEY))) keySentTo.add(new URL(request.url()).host);
  });
  await page.route('https://api.anthropic.com/**', (route) =>
    route.fulfill({
      json: {
        id: 'msg_1', type: 'message', role: 'assistant', model: 'claude-haiku-5-5',
        content: [{ type: 'text', text: 'OK' }], stop_reason: 'end_turn', stop_details: null,
        usage: { input_tokens: 9, output_tokens: 1 },
      },
      headers: { 'access-control-allow-origin': '*' },
    }),
  );

  await page.goto('#/connections');
  await expect(page.getByRole('heading', { name: 'AI connections' })).toBeVisible();
  const anthropic = page.locator('.row', { hasText: 'Anthropic' });
  await anthropic.getByRole('button', { name: 'Add key' }).click();
  await anthropic.getByLabel('Anthropic API key').fill(KEY);
  await anthropic.getByRole('button', { name: 'Save and test' }).click();

  await expect(anthropic.getByText('Connected')).toBeVisible();
  await expect(anthropic.getByText(/claude-haiku-5-5 answered in/)).toBeVisible();
  await expect(anthropic.getByText('····Z9Y8')).toBeVisible();
  expect([...keySentTo]).toEqual(['api.anthropic.com']);
  expect(printed.join('\n')).not.toContain(KEY);
  expect(page.url()).not.toContain(KEY);
});

test('shows the Roles of each Preset and warns when writer and verifier share a family', async ({ page }) => {
  await page.goto('#/connections');
  await page.getByRole('button', { name: 'Balanced' }).click();
  await expect(page.getByLabel('Writer model')).toHaveValue('anthropic|claude-sonnet-5-5');
  await expect(page.getByLabel('Verifier model')).toHaveValue('google|gemini-4-hydrogen');
  await expect(page.getByText('Other family')).toBeVisible();

  await page.getByLabel('Verifier model').selectOption('anthropic|claude-opus-5-5');
  await expect(page.getByText('Same family as the writer', { exact: true })).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: 'Checks use the same family as the writer' })).toBeVisible();

  await page.reload();
  await expect(page.getByLabel('Verifier model')).toHaveValue('anthropic|claude-opus-5-5');
  await page.getByRole('button', { name: 'Balanced' }).click();
  await expect(page.getByText('Other family')).toBeVisible();
});

test('says a local server is not running in plain language', async ({ page }) => {
  await page.route('http://localhost:11434/**', (route) => route.abort('connectionrefused'));
  await page.goto('#/connections');
  await page.getByRole('button', { name: 'Save and test' }).click();
  await expect(page.getByText(/No model server answered at that address/)).toBeVisible();
  // The card then says what this computer still needs: Ollama, the Fully local Preset's models and Ollama's settings.
  await expect(page.getByRole('link', { name: 'Download Ollama' })).toHaveAttribute('href', 'https://ollama.com/download');
  await expect(page.getByText('ollama pull gpt-oss:20b')).toBeVisible();
  await expect(page.getByText(/OLLAMA_CONTEXT_LENGTH/)).toBeVisible();
});

test('says a local server that refuses this page is running, and how to let the page in', async ({ page }) => {
  // Ollama answers 403 to a page whose address OLLAMA_ORIGINS does not name.
  await page.route('http://localhost:11434/**', (route) => route.fulfill({ status: 403 }));
  await page.goto('#/connections');
  await page.getByRole('button', { name: 'Save and test' }).click();
  await expect(page.getByText(/is running at that address, but it does not let this page talk to it/)).toBeVisible();
  await expect(page.getByText(new RegExp(`OLLAMA_ORIGINS.*${new URL(page.url()).origin}`))).toBeVisible();
  await expect(page.getByRole('link', { name: 'Download Ollama' })).toHaveCount(0);
  await expect(page.getByText(/ollama pull/)).toHaveCount(0);
  // The commands wrap inside the card, also at a phone's width.
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
});

test('fits the screen without sideways scrolling', async ({ page }) => {
  await page.goto('#/connections');
  await expect(page.getByRole('heading', { name: 'Providers' })).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});

test('names the specialty profile that new handouts are made with', async ({ page }) => {
  await page.goto('#/connections');
  await expect(page.getByRole('heading', { name: 'Specialty profile' })).toBeVisible();
  const picker = page.getByRole('combobox', { name: 'Specialty profile' });
  await expect(picker).toHaveValue('mdcu-medicine');
  await expect(picker.locator('option', { hasText: 'MDCU medicine' })).toHaveCount(1);
});

test('a stored profile whose file was removed shows MDCU medicine, the profile new handouts use', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('knowsis.profile', 'removed-profile'));
  await page.goto('#/connections');
  await expect(page.getByRole('combobox', { name: 'Specialty profile' })).toHaveValue('mdcu-medicine');
});
