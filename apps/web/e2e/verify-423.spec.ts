import { type Page, expect } from '@playwright/test';
import { CORS, connect, openMenu, test } from './fixtures.ts';

// Verification of #423 (do not merge). Every test is a tab that has not chosen to look around.
test.use({ lookedAround: false });

const QUESTION = 'How do you want to connect an AI?';
const WARNING = 'Knowsis cannot make new material without an AI';
const dialog = (page: Page) => page.getByRole('dialog', { name: QUESTION });
const warning = (page: Page) => page.getByRole('dialog', { name: WARNING });
const heading = (page: Page) => page.getByRole('heading', { level: 1 });
const side = (page: Page) => page.getByRole('complementary', { name: 'Knowsis' });
const noCompanion = (page: Page) => page.route('http://127.0.0.1:8780/**', (route) => route.abort('connectionrefused'));
const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));

/** A Companion; `slow` delays an answer by path, in ms. */
async function companion(page: Page, plan: { signedIn: boolean; email: string | null; planUsage: boolean }, slow: Record<string, number> = {}) {
  await page.route('http://127.0.0.1:8780/**', async (route) => {
    const path = new URL(route.request().url()).pathname;
    const call = `${route.request().method()} ${path}`;
    if (slow[path]) await sleep(slow[path]);
    const json = (body: unknown, status = 200) => route.fulfill({ status, json: body, headers: CORS }).catch(() => undefined);
    if (call === 'GET /health') return json({ ok: true, name: 'knowsis-companion', version: '0.1.0', runMode: 'Knowsis App' });
    if (call === 'GET /capabilities') return json({ gpus: [], auto: null, whisperCpp: [] });
    if (call === 'GET /chatgpt') return json(plan);
    if (call === 'GET /chatgpt/v1/models') return json({ models: [{ slug: 'gpt-6-luna' }] });
    return json({ detail: 'Not Found' }, 404);
  });
}

async function recordQuestions(page: Page): Promise<() => Promise<string[]>> {
  await page.addInitScript((question) => {
    if (window !== window.top) return;
    const opened: string[] = [];
    Object.assign(window, { 'questions opened': opened });
    new MutationObserver((records) => {
      for (const r of records) {
        const el = r.target as Element;
        if (r.oldValue === null && el.hasAttribute('open') && el.textContent?.includes(question)) opened.push(location.hash);
      }
    }).observe(document, { subtree: true, attributes: true, attributeFilter: ['open'], attributeOldValue: true });
  }, QUESTION);
  return () => page.evaluate(() => (window as unknown as Record<string, string[]>)['questions opened']!);
}

const settled = (page: Page) =>
  expect.poll(() => page.evaluate(async () => {
    const { judge } = await import(/* @vite-ignore */ '/knowsis/src/judge.ts');
    const { local } = await import(/* @vite-ignore */ '/knowsis/src/companion.ts');
    return judge.state !== 'checking' && local.checked;
  })).toBe(true);

// B: every screen but Home and For MDCU asks on arrival by a typed address.
for (const path of ['/library', '/lecture', '/tutoring', '/tutoring/review', '/handout', '/case', '/case/review', '/spot', '/spot/review', '/playground', '/misc', '/review', '/guide', '/connections', '/no-such-screen', '/library?job=nothing', '/lecture#part']) {
  test(`B asks on arrival at ${path}`, async ({ page }) => {
    await noCompanion(page);
    const asked = await recordQuestions(page);
    await page.goto(`#${path}`);
    await expect(heading(page)).toBeVisible();
    await expect(dialog(page)).toBeVisible();
    await expect(page.locator('dialog[open]')).toHaveCount(1);
    expect(await asked()).toHaveLength(1);
  });
}

// C: Home and For MDCU never ask, also with a query, capitals or a trailing slash.
for (const path of ['/', '', '/?x=1', '/mdcu?x=1', '/mdcu/', '/MDCU', '/gallery?x=1', '/gallery/']) {
  test(`C never asks at "${path}"`, async ({ page }) => {
    await noCompanion(page);
    const asked = await recordQuestions(page);
    await page.goto(`#${path}`);
    await expect(heading(page)).toBeVisible();
    await settled(page);
    await page.waitForTimeout(1000);
    expect(await asked()).toEqual([]);
  });
}

// D: signed in with ChatGPT through the Knowsis App: never asked, even when the plan's answer is slow.
for (const slow of [{}, { '/chatgpt': 3000 }, { '/capabilities': 4300 }]) {
  test(`D a ChatGPT plan user is never asked (slow: ${JSON.stringify(slow)})`, async ({ page }) => {
    await companion(page, { signedIn: true, email: 'student@example.com', planUsage: true }, slow);
    const asked = await recordQuestions(page);
    await page.goto('#/lecture');
    await expect(heading(page)).toBeVisible();
    await expect(side(page).getByText(/^Preset ·/)).toBeAttached({ timeout: 20_000 });
    await page.waitForTimeout(1000);
    await page.goto('#/handout');
    await expect(heading(page)).toBeVisible();
    await page.waitForTimeout(500);
    await page.reload();
    await expect(side(page).getByText(/^Preset ·/)).toBeAttached({ timeout: 20_000 });
    await page.waitForTimeout(1000);
    expect(await asked()).toEqual([]);
  });
}

// N: a key saved before: never asked.
test('N a person with a saved key is never asked', async ({ page }) => {
  await noCompanion(page);
  await connect(page);
  const asked = await recordQuestions(page);
  await page.goto('#/handout');
  await expect(heading(page)).toBeVisible();
  await settled(page);
  await page.waitForTimeout(1000);
  await page.goto('#/lecture');
  await page.waitForTimeout(1000);
  expect(await asked()).toEqual([]);
});

// E: the Knowsis App just started. Its first /capabilities answer took 4.3 s on a Windows laptop (measured with curl
// against `knowsis-companion serve`: health 0.25 s, capabilities 4.34 s, then 0.01 s once cached).
test('E0 control: a Companion that answers at once, the question is up within 2 s of the screen', async ({ page }) => {
  await companion(page, { signedIn: false, email: null, planUsage: false });
  await page.goto('#/tutoring');
  await expect(heading(page)).toHaveText('Deck builder');
  await expect(dialog(page)).toBeVisible({ timeout: 2000 });
});

test('E1 Knowsis App just started: the question is up within 2 s of the screen', async ({ page }) => {
  await companion(page, { signedIn: false, email: null, planUsage: false }, { '/capabilities': 4300 });
  await page.goto('#/tutoring');
  await expect(heading(page)).toHaveText('Deck builder');
  const shown = Date.now();
  try {
    await expect(dialog(page)).toBeVisible({ timeout: 2000 });
  } finally {
    await dialog(page).waitFor({ timeout: 15_000 }).catch(() => undefined);
    console.log(`E1: question opened ${Date.now() - shown} ms after the screen's heading showed`);
  }
});

test('E2 Knowsis App just started: what a person types on the screen meanwhile stays in its field', async ({ page }) => {
  await companion(page, { signedIn: false, email: null, planUsage: false }, { '/capabilities': 4300 });
  await page.goto('#/tutoring');
  await expect(heading(page)).toHaveText('Deck builder');
  await page.getByLabel('Course or block').click();
  await page.keyboard.type('Heme metabolism I', { delay: 300 });
  const value = await page.getByLabel('Course or block').inputValue();
  const inDialog = await dialog(page).locator('h3').textContent().catch(() => null);
  console.log(`E2: field holds ${JSON.stringify(value)}; the question shows way ${JSON.stringify(inDialog)}`);
  await expect(page.getByLabel('Course or block')).toHaveValue('Heme metabolism I');
});

// G: leaving the screen before the wait ends: no question over the next screen.
test('G leaving for Home or For MDCU before the wait ends asks nothing there', async ({ page }) => {
  await companion(page, { signedIn: false, email: null, planUsage: false }, { '/capabilities': 3000 });
  const asked = await recordQuestions(page);
  await page.goto('#/lecture');
  await expect(heading(page)).toBeVisible();
  await openMenu(page);
  await side(page).getByRole('link', { name: 'Home', exact: true }).click();
  await expect(heading(page)).toHaveText('What do you want to make today?');
  await page.waitForTimeout(5000);
  expect(await asked()).toEqual([]);
  await expect(page.locator('dialog[open]')).toHaveCount(0);
});

// I: Escape on a question that opened with no click on the page, then Escape on the warning.
test('I Escape twice on an arrival question with no earlier click: warning, then looking around', async ({ page }) => {
  await noCompanion(page);
  await page.goto('#/lecture');
  await expect(dialog(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(warning(page)).toBeVisible();
  await expect(warning(page).getByRole('button', { name: 'Connect an AI' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.locator('dialog[open]')).toHaveCount(0);
  expect(await page.evaluate(() => sessionStorage.getItem('knowsis.lookAround'))).toBe('true');
});

// F: the local way's Save and test with no model server on this computer (observation: these assertions pass when the
// person is never warned and never asked again).
test('F after Save and test finds no local model server, closing warns nothing and no screen or new tab asks again', async ({ page, context }) => {
  await noCompanion(page);
  await context.route('http://localhost:11434/**', (route) => route.abort('connectionrefused'));
  const asked = await recordQuestions(page);
  await page.goto('#/handout');
  await dialog(page).getByRole('button', { name: /^Models on your computer/ }).click();
  await dialog(page).getByRole('button', { name: 'Save and test' }).click();
  await expect(dialog(page).getByRole('button', { name: 'Save and test' })).toBeEnabled();
  await expect(dialog(page).locator('.done')).toHaveCount(0);
  console.log(`F: the question says ${JSON.stringify((await dialog(page).textContent())?.replace(/\s+/g, ' ').slice(0, 600))}`);
  await dialog(page).getByRole('button', { name: 'Close' }).click();
  await expect(page.locator('dialog[open]')).toHaveCount(0);
  expect(await page.evaluate(() => sessionStorage.getItem('knowsis.lookAround'))).toBeNull();
  await page.goto('#/lecture');
  await expect(heading(page)).toBeVisible();
  await page.waitForTimeout(2500);
  expect(await asked()).toEqual(['#/handout']);
  console.log(`F: the sidebar says ${JSON.stringify((await side(page).locator('.model').textContent())?.replace(/\s+/g, ' '))}`);
  const tab = await context.newPage();
  await noCompanion(tab);
  await tab.goto('#/library');
  await expect(heading(tab)).toHaveText('Library');
  await tab.waitForTimeout(2500);
  await expect(tab.locator('dialog[open]')).toHaveCount(0);
});
