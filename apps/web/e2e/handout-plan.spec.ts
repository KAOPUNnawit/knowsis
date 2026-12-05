import { expect, test } from '@playwright/test';
import { CORS, DECK, claudeJson, connect, deckPdf, geminiJson } from './fixtures.ts';

const PLAN = {
  lecture: { title: 'Heme metabolism', course: 'Hematology · Year 2', lecturer: null, date: null },
  topics: [
    { title: 'Heme structure and roles', from: 2, to: 3 },
    { title: 'Synthesis and its rate-limiting step', from: 4, to: 5 },
    { title: 'Porphyrias and lead poisoning', from: 6, to: 7 },
  ],
  skipped: [{ page: 1, reason: 'Title page' }, { page: 8, reason: 'References' }],
};

test('plans topics from a lecture PDF, keeps hidden-slide gaps and resumes after a reload', async ({ page, browser }) => {
  const pdf = await deckPdf(browser);
  await connect(page);
  let visionCalls = 0;
  await page.route('https://generativelanguage.googleapis.com/**', async (route) => {
    visionCalls++;
    const body = route.request().postDataJSON() as { contents: Array<{ parts: Array<{ text?: string }> }> };
    const asked = body.contents.flatMap((c) => c.parts).flatMap((p) => [...(p.text ?? '').matchAll(/^PDF page (\d+):$/gm)].map((m) => Number(m[1])));
    await route.fulfill({ json: geminiJson({ pages: asked.map((n) => ({ page: n, printed: DECK[n - 1]!.printed })) }), headers: CORS });
  });
  // The planner's provider is down at first, so the Job stops after Stage 0.
  await page.route('https://api.anthropic.com/**', (route) =>
    route.fulfill({ status: 500, json: { type: 'error', error: { type: 'api_error', message: 'Internal error' } }, headers: CORS }),
  );

  await page.goto('#/handout');
  await page.getByLabel('Subject block').selectOption('cvs');
  await page.getByLabel('Lecture PDF', { exact: true }).setInputFiles({ name: 'heme_metabolism_2026.pdf', mimeType: 'application/pdf', buffer: pdf });
  await page.getByRole('button', { name: 'Start the handout' }).click();

  // The gateway retries a server error twice with back-off before it gives up.
  await expect(page.getByRole('alert')).toContainText('Anthropic is busy or having problems', { timeout: 30_000 });
  await expect(page.getByText('8 pages · lecture handout')).toBeVisible();
  await expect(page.getByText(/PDF page 1 printed no readable number/)).toBeVisible();
  await expect(page.locator('.step.done')).toHaveCount(1);
  expect(visionCalls).toBe(1);

  await page.unroute('https://api.anthropic.com/**');
  await page.route('https://api.anthropic.com/**', (route) =>
    (route.request().postData() ?? '').includes('planning a follow-along lecture handout')
      ? route.fulfill({ json: claudeJson(PLAN), headers: CORS })
      : route.fulfill({ status: 400, json: { type: 'error', error: { type: 'invalid_request_error', message: 'Your credit balance is too low to access the Anthropic API.' } }, headers: CORS }),
  );
  await page.reload();
  await page.getByRole('button', { name: 'Continue: Topic plan' }).click();

  const rows = page.locator('table tbody tr');
  await expect(rows).toHaveCount(3);
  await expect(rows.nth(0)).toContainText('Heme structure and roles');
  await expect(rows.nth(0)).toContainText('s2–3');
  await expect(rows.nth(1)).toContainText('s4–6');
  await expect(rows.nth(2)).toContainText('s7–8');
  await expect(page.getByText('Skipped:')).toContainText('s1 (Title page); s9 (References)');
  // Plan done, then the past-paper Stage (no papers given), then the writer stops on the credit error.
  await expect(page.locator('.step.done')).toHaveCount(3);
  await expect(page.getByText('Every page sits in exactly one topic or the skip list')).toBeVisible();
  await expect(page.getByRole('alert')).toContainText('Anthropic says this account has no credit left');
  expect(visionCalls).toBe(1);
});
