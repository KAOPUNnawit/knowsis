import { expect, test } from '@playwright/test';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { CORS, LONG_DECK, claudeJson, connect, geminiJson, longDeckPdf } from './fixtures.ts';

test.setTimeout(180_000);

// Topics of two slides each: PDF pages 2–3, 4–5, … 38–39; the title page and references are skipped.
const TOPICS = Array.from({ length: 19 }, (_, i) => ({ title: `Secretion topic ${i + 1}`, from: 2 + 2 * i, to: 3 + 2 * i }));
const PLAN = {
  lecture: { title: 'Physiology of GI secretion', course: 'GI I · Year 2', lecturer: null, date: null },
  topics: TOPICS,
  skipped: [{ page: 1, reason: 'Title page' }, { page: 40, reason: 'References' }],
};
const pageFor = (n: number) => {
  const { from, to } = TOPICS[n - 1]!;
  return {
    sections: [
      { heading: `Mechanism ${n}`, bullets: [
        { text: `Gastrin from [[G cells]] → ↑ [[acid secretion]] (step ${n}).`, contrast: null, pages: [from] },
        { text: `[[Histamine]] acts on parietal [[H₂ receptors]].`, contrast: 'whereas somatostatin brakes acid release.', pages: [to] },
      ] },
      { heading: `Regulation ${n}`, bullets: [{ text: `Distension activates the [[vagus]] and the [[enteric nervous system]].`, contrast: null, pages: [from, to] }] },
    ],
    mnemonic: null, lookalike: null, usmle: null, diagram: null,
    checks: [{ stem: `Which cells release gastrin? (${n})`, options: ['G cells', 'I cells', 'S cells', 'D cells'], answer: 'A', explanation: 'Antral G cells release gastrin.', pages: [from] }],
    acKey: [],
  };
};
const SUMMARY = { pages: [{ title: 'Summary', sections: [{ heading: 'Acid', bullets: [{ text: '[[Gastrin]], [[histamine]] and ACh raise acid.', contrast: null, pages: [2, 39] }] }], quiz: [
  { stem: 'Quiz: Which cells release gastrin?', options: null, answer: 'G cells', explanation: 'In the antrum.', pages: [2] },
  { stem: 'Think: Why does a PPI lower acid more than an H₂ blocker?', options: null, answer: 'It blocks the final common step', explanation: 'The proton pump.', pages: [3] },
] }] };

test('turns a 40-slide lecture into A4 pages that print to PDF with Thai text intact', async ({ page, browser, context }) => {
  await connect(page);
  await page.route('https://generativelanguage.googleapis.com/**', async (route) => {
    const body = route.request().postDataJSON() as { contents: Array<{ parts: Array<{ text?: string }> }> };
    const asked = body.contents.flatMap((c) => c.parts).flatMap((p) => [...(p.text ?? '').matchAll(/^PDF page (\d+):$/gm)].map((m) => Number(m[1])));
    await route.fulfill({ json: geminiJson({ pages: asked.map((n) => ({ page: n, printed: LONG_DECK[n - 1]!.printed })) }), headers: CORS });
  });
  await page.route('https://api.anthropic.com/**', async (route) => {
    const raw = route.request().postData() ?? '';
    let reply: unknown;
    if (raw.includes('planning a follow-along lecture handout')) reply = PLAN;
    else if (raw.includes('writing the Summary pages')) reply = SUMMARY;
    else if (raw.includes('Netflix-based learning')) reply = { hooks: [] };
    else reply = pageFor(Number(/Write the page for topic (\d+)/.exec(raw)?.[1] ?? /topic (\d+)/.exec(raw)?.[1] ?? 1));
    await route.fulfill({ json: claudeJson(reply), headers: CORS });
  });

  await page.goto('#/handout');
  await page.getByLabel('Subject block').selectOption('gi');
  await page.getByLabel('Lecture PDF', { exact: true }).setInputFiles({ name: '13 GI Secretion.pdf', mimeType: 'application/pdf', buffer: await longDeckPdf(browser) });
  await page.getByRole('button', { name: 'Start the handout' }).click();
  await expect(page.getByRole('button', { name: 'Preview pages' })).toBeVisible({ timeout: 150_000 });
  await expect(page.getByText('Every page fits A4; diagrams and equations rendered')).toBeVisible();
  await expect(page.locator('table tbody tr')).toHaveCount(19);
  await expect(page.locator('table tbody .v-ok', { hasText: 'Written' })).toHaveCount(19);

  await page.getByRole('button', { name: 'Preview pages' }).click();
  const preview = page.frameLocator('iframe.preview');
  await expect(preview.locator('section.page')).toHaveCount(21);
  await expect(preview.locator('section.page').nth(1)).toContainText('Slides 2–3');

  // Print the same document the Print button prints, in a page of the app's own origin so its page images load.
  const url = await page.evaluate(() => URL.createObjectURL(new Blob([document.querySelector<HTMLIFrameElement>('iframe.preview')!.srcdoc], { type: 'text/html' })));
  const printPage = await context.newPage();
  await printPage.goto(url);
  await expect(printPage.locator('section.page[data-fit]')).toHaveCount(21, { timeout: 30_000 });
  expect(await printPage.locator('section.page[data-overflow]').count()).toBe(0);
  expect(await printPage.locator('figure.slide img').count()).toBe(38);
  const pdf = await printPage.pdf({ preferCSSPageSize: true, printBackground: true });

  const doc = await getDocument({ data: new Uint8Array(pdf) }).promise;
  expect(doc.numPages).toBe(21);
  const cover = await (await doc.getPage(1)).getTextContent();
  const text = cover.items.map((i) => ('str' in i ? i.str : '')).join('');
  // A PDF printed on Linux reads back Thai tone marks as a Thai font's private-use glyphs (U+F70A to U+F70E) and can drop
  // vowel marks ("วิธีใช้" reads "วธใช\uF70B"), so compare the letters with every mark removed.
  const letters = (s: string) => s.replace(/[\u0E31\u0E34-\u0E3A\u0E47-\u0E4E\uF700-\uF71F]/g, '');
  expect(letters(text)).toContain(letters('วิธีใช้: สไลด์อาจารย์ครบทุกหน้าที่มีเนื้อหา'));
  expect(text).toContain('Physiology of GI secretion');
});
