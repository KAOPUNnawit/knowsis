import { readFileSync } from 'node:fs';
import { type Page, expect, test } from '@playwright/test';
import { CORS, connect, geminiJson } from './fixtures.ts';

const SAMPLES = [
  { label: 'Biology', file: 'cellular-respiration.pdf', title: 'Sample · Cellular respiration', pages: 11 },
  { label: 'Medicine', file: 'cardiac-cycle.pdf', title: 'Sample · The cardiac cycle', pages: 10 },
  { label: 'Physics', file: 'laws-of-motion.pdf', title: 'Sample · Forces and the laws of motion', pages: 10 },
];
const base64 = (file: string) => readFileSync(new URL(`../public/samples/${file}`, import.meta.url)).toString('base64');

/** Slide numbers are read from the page images; the planner's provider is out of credit, so each run stops after sending the PDF to the planner. */
async function mockModels(page: Page): Promise<string[]> {
  await connect(page);
  await page.route('https://generativelanguage.googleapis.com/**', async (route) => {
    const body = route.request().postDataJSON() as { contents: Array<{ parts: Array<{ text?: string }> }> };
    const asked = body.contents.flatMap((c) => c.parts).flatMap((p) => [...(p.text ?? '').matchAll(/^PDF page (\d+):$/gm)].map((m) => Number(m[1])));
    await route.fulfill({ json: geminiJson({ pages: asked.map((n) => ({ page: n, printed: n === 1 ? null : String(n) })) }), headers: CORS });
  });
  const planner: string[] = [];
  await page.route('https://api.anthropic.com/**', async (route) => {
    planner.push(route.request().postData() ?? '');
    await route.fulfill({ status: 400, json: { type: 'error', error: { type: 'invalid_request_error', message: 'Your credit balance is too low to access the Anthropic API.' } }, headers: CORS });
  });
  return planner;
}

test('each sample starts a handout with its PDF', async ({ page }) => {
  const planner = await mockModels(page);
  await page.goto('#/handout');
  for (const [i, sample] of SAMPLES.entries()) {
    if (i) await page.getByRole('button', { name: 'New handout' }).click();
    const before = planner.length;
    await page.getByRole('button', { name: sample.label, exact: true }).click();
    await expect(page.locator('.row', { hasText: sample.file })).toContainText(`${sample.pages} pages · lecture handout`, { timeout: 30_000 });
    await expect(page.getByRole('alert')).toContainText('Anthropic says this account has no credit left');
    expect(planner.slice(before).some((body) => body.includes(base64(sample.file)))).toBe(true);
  }
});

test('each sample starts a deck with its PDF, named after the sample', async ({ page }) => {
  const planner = await mockModels(page);
  await page.goto('#/tutoring');
  for (const [i, sample] of SAMPLES.entries()) {
    if (i) await page.getByRole('button', { name: 'New deck' }).click();
    const before = planner.length;
    await page.getByRole('button', { name: sample.label, exact: true }).click();
    await expect(page.locator('.row', { hasText: sample.file })).toContainText(`${sample.pages} pages`, { timeout: 30_000 });
    await expect(page.locator('.section-h', { hasText: 'Files' })).toContainText(sample.title);
    await expect(page.getByRole('alert')).toContainText('Anthropic says this account has no credit left');
    expect(planner.slice(before).some((body) => body.includes(base64(sample.file)))).toBe(true);
  }
});
