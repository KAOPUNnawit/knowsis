import { type Page, expect, test } from '@playwright/test';
import { CORS, connect } from './fixtures.ts';

// Scratch checks for #409 (do not merge). Soft assertions state what should hold; each one that fails is a finding.

async function holdModels(page: Page) {
  const held: Array<() => void> = [];
  const models = { asked: 0, release: () => held.shift()?.() };
  await page.context().route(/^https:\/\/(api\.anthropic\.com|generativelanguage\.googleapis\.com)\//, async (route) => {
    models.asked += 1;
    await new Promise<void>((answer) => held.push(answer));
    await route.fulfill({ status: 400, json: { type: 'error', error: { type: 'invalid_request_error', message: 'No.' } }, headers: CORS }).catch(() => undefined);
  });
  return models;
}
const go = (page: Page, hash: string) => page.evaluate((to) => (location.hash = to), hash);

/** As lecture.spec.ts seeds it: a finished lecture and two handouts to check it against. */
async function seedHandoutCheck(page: Page) {
  await page.goto('#/library');
  await expect(page.getByRole('heading', { name: 'Library' })).toBeVisible();
  await page.evaluate(async () => {
    const { putFile, saveJob, saveLecture } = await import(/* @vite-ignore */ '/knowsis/src/jobs.ts');
    const at = '2026-12-07T10:00:00.000Z';
    const pages = ['ECG: QT interval', 'Ca raises the threshold potential'].map((text, i) => ({ page: i + 1, text, landscape: true }));
    const segments = [{ start: 905, end: 910, text: 'hypercalcemia ก็จะ block excitability เหมือน hyperkalemia' }, { start: 1200, end: 1205, text: 'hypocalcemia ทำให้ QT ยาวขึ้น' }];
    await saveJob({ id: 'h-cvs', kind: 'handout', title: 'CVS handout', createdAt: at, source: { id: 'src-cvs', name: 'cvs.pdf', pageCount: 2, pages }, papers: [], done: [] } as never);
    for (const p of [1, 2]) await putFile(`full:h-cvs:${p}`, new Uint8Array([255, 216, 255, 217]));
    await saveJob({ id: 'h-new', kind: 'handout', title: 'Renal handout', createdAt: '2026-12-07T11:00:00.000Z', source: { id: 'src-new', name: 'renal.pdf', pageCount: 1, pages: [pages[0]!] }, papers: [], done: [] } as never);
    await saveLecture({
      id: 'l-check', kind: 'lecture', createdAt: at, source: 'file', url: 'session.mp4', title: 'CVS EP.1', durationSec: 1500, done: ['transcribe', 'analyze'], windowsDone: 0, segments,
      analysis: { title: 'CVS EP.1', overview: 'ติว CVS', topics: [], youtube: { intro: 'ติว CVS', chapters: [{ time: '00:00:00', title: 'Intro' }], hashtags: [] }, issues: [], summary: [], quiz: [], glossary: [] },
      lecture: {
        version: 1, source: { title: 'CVS EP.1', durationSec: 1500, language: 'th' }, chapters: [], summary: { overview: '', bullets: [] }, quiz: [], flags: [], provenance: { models: {}, createdAt: at }, segments,
      },
      reviews: [], log: [],
    } as never);
  });
}

test('verify 409: Stop on the check against a handout leaves the finished lecture as it was', async ({ page }) => {
  const models = await holdModels(page);
  await connect(page);
  await seedHandoutCheck(page);
  await go(page, '#/');
  await expect(page.getByRole('link', { name: 'Open CVS EP.1' })).toBeVisible();

  await go(page, '#/lecture?job=l-check');
  await page.getByRole('button', { name: /^Flags/ }).click();
  await page.getByLabel('Handout to check against').selectOption('h-cvs');
  await page.getByRole('button', { name: 'Check against this handout' }).click();
  await expect.poll(() => models.asked).toBe(1);
  const stop = page.getByRole('button', { name: 'Stop CVS EP.1' });
  await expect(stop).toBeVisible();
  await stop.click();
  await expect(stop).toHaveCount(0);
  models.release();
  await expect(page.getByRole('button', { name: 'Check against this handout' })).toBeEnabled();
  // The keyboard is not dropped on the page when the buttons go.
  expect.soft(await page.evaluate(() => document.activeElement?.tagName), 'focus after Stop on the check').not.toBe('BODY');

  const stopped = await page.evaluate(async () => {
    const { listLectures } = await import(/* @vite-ignore */ '/knowsis/src/jobs.ts');
    const job = (await listLectures()).find((j: { id: string }) => j.id === 'l-check');
    return { done: job?.done, stopped: job?.stopped };
  });
  expect.soft(stopped, 'the finished lecture as stored after Stop on its check').toEqual({ done: ['transcribe', 'analyze'], stopped: undefined });

  await go(page, '#/');
  await expect(page.getByRole('link', { name: 'Open CVS handout' })).toBeVisible();
  await expect.soft(page.getByRole('link', { name: 'Open CVS EP.1' }), "Home's Continue rows still offer the finished lecture").toBeVisible({ timeout: 5000 });

  await go(page, '#/library');
  const row = page.locator('.row').filter({ has: page.getByText('CVS EP.1', { exact: true }) });
  await expect(row).toContainText('Lecture');
  await expect.soft(row, 'the Library row of a finished lecture').not.toContainText('Stopped by you', { timeout: 5000 });
});

test('verify 409: a Stop pressed while a Pause is ending', async ({ page }) => {
  const models = await holdModels(page);
  await connect(page);
  const source = { id: 'f1', name: 'Heme.pdf', pageCount: 1, pages: [{ page: 1, text: 'Heme', landscape: true }] };
  await page.goto('#/library');
  await expect(page.getByRole('heading', { name: 'Library' })).toBeVisible();
  await page.evaluate(async (src) => {
    const store = await import(/* @vite-ignore */ '/knowsis/src/jobs.ts');
    const image = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);
    for (const key of ['pdf:x-1:f1', 'view:x-1:f1:1', 'full:x-1:f1:1']) await store.putFile(key, image);
    await store.saveDeck({ id: 'x-1', kind: 'deck', createdAt: '2026-12-11T10:00:00.000Z', reviews: [], log: [], course: 'CVS I', brand: 'Peer support', sources: [src], papers: [], done: [] });
  }, source);
  await go(page, '#/tutoring?job=x-1');
  await page.getByRole('button', { name: /^Continue/ }).click();
  await expect.poll(() => models.asked).toBe(1);
  // Pause, then Stop before the run has ended (here both in one task, as when the halt waits on work that is no model call).
  await page.evaluate(() => {
    document.querySelector<HTMLButtonElement>('button[aria-label="Pause CVS I"]')!.click();
    document.querySelector<HTMLButtonElement>('button[aria-label="Stop CVS I"]')!.click();
  });
  models.release();
  const said = page.getByRole('status').filter({ hasText: /^(Paused|Stopped)/ });
  await expect(said).toHaveCount(1);
  const words = await said.innerText();
  const button = await page.getByRole('button', { name: /^(Continue|Start again)/ }).innerText();
  // What the status line says and what the screen offers agree.
  expect.soft({ words, button }, 'status line and button after Pause then Stop').toEqual(
    words.startsWith('Stopped') ? { words, button: expect.stringMatching(/^Start again/) } : { words, button: expect.stringMatching(/^Continue/) },
  );
});
