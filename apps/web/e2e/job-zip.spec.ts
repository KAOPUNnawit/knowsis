import { readFileSync } from 'node:fs';
import { type Browser, type BrowserContextOptions, type Page, expect } from '@playwright/test';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { CORS, DECK, anthropicRouter, claudeJson, connect, deckPdf, geminiRouter, lookAround, paperPdf, test } from './fixtures.ts';

test.setTimeout(120_000);

// A 1x1 PNG, the past-paper photo the Job stores under paper:<job>:<file>:1.
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==', 'base64');

/** A second browser profile with the same screen as the test's project, so nothing it stores comes from the first. */
async function freshPage(browser: Browser, options: BrowserContextOptions): Promise<Page> {
  const context = await browser.newContext(options);
  // Its tab, too, has chosen to look around without an AI, so the Library opens with no question over it (#411).
  await lookAround(context);
  return context.newPage();
}

/** Clicks a Job's Export ZIP on the Library, and returns the ZIP's file and its entries. */
async function exportZip(page: Page, name: string): Promise<{ path: string; entries: Record<string, Uint8Array> }> {
  await page.goto('#/library');
  const saved = page.waitForEvent('download');
  await page.getByRole('button', { name: `Export ZIP of ${name}` }).click();
  const path = test.info().outputPath(`${name.replace(/\W+/g, '-')}-${Date.now()}.knowsis.zip`);
  await (await saved).saveAs(path);
  return { path, entries: unzipSync(readFileSync(path)) };
}

/** Saves a lecture Job the way the Lecture screen does, with one flag the tutor has pinned or not. */
async function seedLecture(page: Page, lecture: { id: string; title: string; createdAt: string; pinned: boolean }) {
  await page.evaluate(async ({ id, title, createdAt, pinned }) => {
    const { saveLecture } = await import(/* @vite-ignore */ '/knowsis/src/jobs.ts');
    await saveLecture({
      id, kind: 'lecture', createdAt, source: 'file', url: `${title}.mp4`, title, durationSec: 1500,
      done: ['transcribe', 'analyze'], windowsDone: 0, segments: [{ start: 0, end: 5, text: 'hello' }],
      lecture: {
        version: 1, source: { title, durationSec: 1500, language: 'th' },
        segments: [{ start: 905, end: 910, text: 'hypercalcemia ก็จะ block excitability' }], chapters: [{ start: 0, title: 'Intro' }],
        summary: { overview: 'Excitability', bullets: [{ text: 'Ca raises the threshold', start: 905 }] }, quiz: [],
        flags: [{ id: 'lf-1', origin: 'lecture-check', severity: 'medium', kind: 'factual_error', message: 'Ca does not act like K.', locator: { kind: 'time', sourceId: 'lecture', start: 905, end: 910 } }],
        provenance: { models: {}, createdAt },
      },
      reviews: pinned ? [{ flagId: 'lf-1', decision: 'approve', reviewer: 'Tutor Ploy', at: createdAt }] : [], log: [],
    } as never);
  }, lecture);
}

const sameBytes = (a: Record<string, Uint8Array>, b: Record<string, Uint8Array>) => {
  expect(Object.keys(b).sort()).toEqual(Object.keys(a).sort());
  for (const name of Object.keys(a)) expect(Buffer.from(b[name]!).equals(Buffer.from(a[name]!)), name).toBe(true);
};

const noOverflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

test('a handout Job exported as a ZIP opens in a fresh browser at the same Stage, with the same flags, reviews and files', async ({ page, browser, baseURL, viewport, isMobile, hasTouch, userAgent, deviceScaleFactor }) => {
  await connect(page);
  await page.route('https://generativelanguage.googleapis.com/**', geminiRouter(DECK));
  await page.route('https://api.anthropic.com/**', anthropicRouter({
    2: 'Lead inhibits [[⟨ALA synthase⟩]] (contradict).',
    3: 'Barbiturates induce [[ALAS2]] in the liver (unsupported-claim).',
  }));
  await page.route('https://api.anthropic.com/**', (route) =>
    route.request().postData()?.includes('You read one past-paper (AC) file') ? route.fulfill({ json: claudeJson({ items: [] }), headers: CORS }) : route.fallback());

  // The first browser builds a handout with a past-paper photo and reviews both flags.
  await page.goto('#/handout');
  await page.getByLabel('Lecture PDF', { exact: true }).setInputFiles({ name: 'heme_metabolism_2026.pdf', mimeType: 'application/pdf', buffer: await deckPdf(browser) });
  await page.getByLabel('Choose files', { exact: true }).setInputFiles([{ name: 'AC72 key.png', mimeType: 'image/png', buffer: PNG }]);
  await page.getByRole('button', { name: 'Start the handout' }).click();
  await page.getByRole('link', { name: 'Review 2 flags' }).click({ timeout: 60_000 });
  await page.getByLabel('Your name, for the review log').fill('Tutor Ploy');
  await page.locator('body').click({ position: { x: 5, y: 5 } });
  await page.keyboard.press('e');
  await page.getByLabel('Your wording').fill('Lead inhibits [[⟨ALA dehydratase⟩]] and ⟨ferrochelatase⟩.');
  await page.getByRole('button', { name: 'Save edit' }).click();
  const flags = page.locator('.flag');
  await expect(flags.filter({ hasText: 'Unsupported' })).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('r');
  await expect(flags.filter({ hasText: 'Rejected' })).toHaveCount(1);
  await expect(flags.filter({ hasText: 'Edited' })).toHaveCount(1);
  const flagsBefore = await flags.allTextContents();
  const id = new URL(page.url().replace('#', '')).searchParams.get('job')!;

  await page.goto(`#/handout?job=${id}`);
  const stepsBefore = (await page.locator('ol.steps').textContent())!;
  const topicsBefore = (await page.locator('table tbody').textContent())!;
  await page.goto('#/library');
  const row = page.locator('.row', { hasText: 'heme metabolism 2026' });
  const summary = (await row.locator('.meta').textContent())!;
  expect(summary).toBe('Handout · 7 of 8 Stages done · 2 of 2 flags reviewed');

  const { path, entries: zip } = await exportZip(page, 'heme metabolism 2026');
  expect(Object.keys(zip).sort()).toEqual([
    'job.json',
    `files/pdf/${id}`,
    ...Array.from({ length: 8 }, (_, i) => [`files/full/${id}/${i + 1}`, `files/view/${id}/${i + 1}`]).flat(),
    `files/paper/${id}/p1/1`,
  ].sort());
  expect(Buffer.from(zip[`files/paper/${id}/p1/1`]!).equals(PNG)).toBe(true);
  expect(Buffer.from(zip[`files/pdf/${id}`]!.subarray(0, 5)).toString()).toBe('%PDF-');
  const saved = JSON.parse(strFromU8(zip['job.json']!)) as { format: string; version: number; job: { kind: string; reviews: Array<{ decision: string }> } };
  expect([saved.format, saved.version, saved.job.kind]).toEqual(['synapse-job', 1, 'handout']);
  expect(saved.job.reviews.map((r) => r.decision)).toEqual(['edit', 'reject']);

  // A fresh browser refuses what is not a Knowsis ZIP or lacks a file, and stores nothing.
  const other = await freshPage(browser, { baseURL, viewport, isMobile, hasTouch, userAgent, deviceScaleFactor });
  await other.goto('#/library');
  await expect(other.getByText('No Jobs in this browser yet.')).toBeVisible();
  const choose = (data: Uint8Array | string) =>
    other.getByLabel('Import ZIP').setInputFiles(typeof data === 'string' ? data : { name: 'x.zip', mimeType: 'application/zip', buffer: Buffer.from(data) });
  await choose(zipSync({ 'notes.txt': strToU8('hi') }));
  await expect(other.getByRole('alert')).toHaveText('This file is not a ZIP that Knowsis exported. Choose a file made by Export ZIP. Nothing was imported.');
  const { [`files/view/${id}/2`]: _gone, ...lacking } = zip;
  await choose(zipSync(lacking, { level: 0 }));
  await expect(other.getByRole('alert')).toHaveText(`This ZIP is missing 1 of the 18 files its Job needs, such as files/view/${id}/2. Nothing was imported.`);
  await expect(other.getByText('No Jobs in this browser yet.')).toBeVisible();

  // The real ZIP imports; a second import asks before replacing, and declining changes nothing.
  await choose(path);
  await expect(other.getByRole('status')).toHaveText('Imported the handout "heme metabolism 2026".');
  await expect(other.locator('.row', { hasText: 'heme metabolism 2026' }).locator('.meta')).toHaveText(summary);
  const asked: string[] = [];
  other.once('dialog', (dialog) => { asked.push(dialog.message()); void dialog.dismiss(); });
  await choose(path);
  await expect(other.getByRole('status')).toHaveText('Nothing was imported.');
  expect(asked).toEqual(['This browser already has the handout "heme metabolism 2026". Replace it with the one in the ZIP? Its Stage, flags and reviews are replaced too.']);
  other.once('dialog', (dialog) => void dialog.accept());
  await choose(path);
  await expect(other.getByRole('status')).toHaveText('Imported the handout "heme metabolism 2026".');
  await expect(other.locator('.row')).toHaveCount(1);
  expect(await noOverflow(other)).toBeLessThanOrEqual(0);

  // It opens at the same Stage, with the same flags and reviews, the edited page and the lecture's page images.
  await other.getByRole('link', { name: 'Open' }).click();
  await expect(other.locator('ol.steps')).toHaveText(stepsBefore);
  await expect(other.locator('table tbody')).toHaveText(topicsBefore);
  await other.goto(`#/review?job=${id}`);
  await expect(other.locator('.flag')).toHaveText(flagsBefore);
  await expect(other.getByAltText('Lecture page 4')).toBeVisible();
  await expect(other.frameLocator('iframe.preview').locator('section.page').nth(2)).toContainText('Lead inhibits ⟨ALA dehydratase⟩ and ⟨ferrochelatase⟩.');
  expect(await noOverflow(other)).toBeLessThanOrEqual(0);

  // Exporting it again gives the same job.json and the same file bytes.
  sameBytes(zip, (await exportZip(other, 'heme metabolism 2026')).entries);
});

test('a deck and a lecture Job make the same trip, files and all', async ({ page, browser, baseURL, viewport, isMobile, hasTouch, userAgent, deviceScaleFactor }) => {
  await connect(page);
  // Only the section plan is answered, so the deck stops after its first Stage with its files stored.
  await page.route('https://api.anthropic.com/**', (route) =>
    (route.request().postData() ?? '').includes('You plan a question-first peer-tutoring deck')
      ? route.fulfill({ json: claudeJson({ sections: [{ id: 'H', short: 'Heme', title: 'Heme metabolism', kind: 'Lecture', blurb: 'Synthesis and the porphyrias.', source: 'f1', from: 2, to: 7 }] }), headers: CORS })
      : route.abort());
  await page.goto('#/tutoring');
  await page.getByLabel('Course or block').fill('Heme I');
  await page.getByLabel('Lecture handouts and lab manuals (PDF)').setInputFiles([
    { name: 'Heme metabolism.pdf', mimeType: 'application/pdf', buffer: await deckPdf(browser) },
    { name: 'Heme lab.pdf', mimeType: 'application/pdf', buffer: await paperPdf(browser, 'Heme lab', [{ n: 1, stem: 'Read the spectrum.', options: ['A', 'B'] }]) },
  ]);
  await page.getByRole('button', { name: 'Build the deck' }).click();
  await expect(page.locator('.step.done')).toHaveCount(1, { timeout: 60_000 });
  // The next Stage has failed, so no step still shows its progress.
  await expect(page.locator('.now')).toHaveCount(0);
  const stepsBefore = (await page.locator('ol.steps').textContent())!;

  await seedLecture(page, { id: 'l-e2e', title: 'CVS EP.1 Physiology', createdAt: '2026-12-05T10:00:00.000Z', pinned: true });

  await page.goto('#/library');
  const rows = page.locator('.row');
  await expect(rows).toHaveCount(2);
  const deckRow = rows.filter({ hasText: 'Heme I' }).locator('.meta');
  await expect(deckRow).toHaveText('Deck · 1 of 6 Stages done');
  const { entries: deckZip } = await exportZip(page, 'Heme I');
  const { entries: lectureZip } = await exportZip(page, 'CVS EP.1 Physiology');
  expect(Object.keys(lectureZip)).toEqual(['job.json']);
  expect(Object.keys(deckZip).filter((n) => n.startsWith('files/pdf/'))).toHaveLength(2);
  expect(Object.keys(deckZip).filter((n) => n.startsWith('files/full/'))).toHaveLength(9);

  // The fresh browser already has a newer lecture, so opening the imported one must not fall back to the newest.
  const other = await freshPage(browser, { baseURL, viewport, isMobile, hasTouch, userAgent, deviceScaleFactor });
  await other.goto('#/library');
  await seedLecture(other, { id: 'l-newer', title: 'Newer lecture', createdAt: '2026-12-06T10:00:00.000Z', pinned: false });
  for (const [name, zip] of [['deck', deckZip], ['lecture', lectureZip]] as const) {
    await other.getByLabel('Import ZIP').setInputFiles({ name: `${name}.zip`, mimeType: 'application/zip', buffer: Buffer.from(zipSync(zip, { level: 0 })) });
    await expect(other.getByRole('status')).toContainText('Imported the');
  }
  await expect(other.locator('.row')).toHaveCount(3);
  await expect(other.locator('.row', { hasText: 'Heme I' }).locator('.meta')).toHaveText('Deck · 1 of 6 Stages done');
  await expect(other.locator('.row', { hasText: 'CVS EP.1' }).locator('.meta')).toHaveText('Lecture · 2 of 2 Stages done');
  sameBytes(deckZip, (await exportZip(other, 'Heme I')).entries);
  sameBytes(lectureZip, (await exportZip(other, 'CVS EP.1 Physiology')).entries);

  await other.goto('#/library');
  await other.locator('.row', { hasText: 'Heme I' }).getByRole('link', { name: 'Open' }).click();
  await expect(other.locator('ol.steps')).toHaveText(stepsBefore);
  await other.goto('#/library');
  await other.locator('.row', { hasText: 'CVS EP.1' }).getByRole('link', { name: 'Open' }).click();
  await expect(other.getByRole('heading', { name: 'CVS EP.1 Physiology' })).toBeVisible();
  await other.getByRole('button', { name: 'Flags 1' }).click();
  await expect(other.getByText('Pinned')).toBeVisible();
  expect(await noOverflow(other)).toBeLessThanOrEqual(0);
});
