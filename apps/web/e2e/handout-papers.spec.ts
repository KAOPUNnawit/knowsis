import { expect } from '@playwright/test';
import { CORS, DECK, claudeJson, connect, deckPdf, geminiRouter, paperPdf, spotKeyPdf, test } from './fixtures.ts';

const PLAN = {
  lecture: { title: 'Heme metabolism', course: 'Hematology · Year 2', lecturer: null, date: null },
  topics: [
    { title: 'Heme structure and roles', from: 2, to: 3 },
    { title: 'Synthesis and its rate-limiting step', from: 4, to: 5 },
    { title: 'Porphyrias and lead poisoning', from: 6, to: 7 },
  ],
  skipped: [{ page: 1, reason: 'Title page' }, { page: 8, reason: 'References' }],
};
const AIP = { stem: 'Which enzyme is deficient in acute intermittent porphyria?', options: ['ALA synthase', 'ALA dehydratase', 'Porphobilinogen deaminase', 'Uroporphyrinogen decarboxylase', 'Ferrochelatase'] };
const page = (n: number, acKey: unknown[] = []) => ({
  sections: [{ heading: `Part ${n}`, bullets: [{ text: `Point ${n} with [[term ${n}]] and [[cue ${n}]].`, contrast: null, pages: [PLAN.topics[n - 1]!.from] }] }],
  mnemonic: null, lookalike: null, usmle: null, diagram: null,
  checks: acKey.length ? [] : [{ stem: `Check ${n}?`, options: null, answer: `Answer ${n}`, explanation: 'From the slide.', pages: [PLAN.topics[n - 1]!.from] }],
  acKey,
});

test('reads past papers, merges a repeat across years and puts it on its page', async ({ page: tab, browser }) => {
  await connect(tab);
  await tab.route('https://generativelanguage.googleapis.com/**', geminiRouter(DECK));
  await tab.route('https://api.anthropic.com/**', async (route) => {
    const raw = route.request().postData() ?? '';
    let reply: unknown;
    if (raw.includes('planning a follow-along lecture handout')) reply = PLAN;
    else if (raw.includes('You place the stations')) reply = { stations: [{ station: 1, topic: 2 }, { station: 4, topic: null }, { station: 5, topic: null }] };
    else if (raw.includes('You read one past-paper (AC) file')) {
      const number = raw.includes('mdcu72') ? '7' : '15';
      const miscopied = { number: '9', stem: 'A stem the paper does not have?', options: ['One', 'Two'], topic: 3, answer: null, gloss: null };
      reply = { items: [{ number, ...AIP, topic: 3, answer: null, gloss: null }, ...(number === '7' ? [miscopied] : [])] };
    } else if (raw.includes('writing the Summary pages')) {
      reply = { pages: [{ title: 'Summary', sections: page(1).sections, quiz: [
        { stem: 'Quiz: One?', options: null, answer: 'One', explanation: 'Slide.', pages: [2] },
        { stem: 'Think: Two?', options: null, answer: 'Two', explanation: 'Slide.', pages: [3] },
      ] }] };
    } else if (raw.includes('Netflix-based learning')) reply = { hooks: [] };
    else {
      const n = Number(/Write the page for topic (\d+)/.exec(raw)?.[1] ?? 1);
      reply = n === 3
        ? page(3, [{ id: 'ac-1', answer: 'C', explanation: 'Precursors pile up behind the porphobilinogen deaminase block.', basis: 'handout', recallNote: null }])
        : page(n);
    }
    await route.fulfill({ json: claudeJson(reply), headers: CORS });
  });

  await tab.goto('#/handout');
  await tab.getByLabel('Lecture PDF', { exact: true }).setInputFiles({ name: 'heme_metabolism_2026.pdf', mimeType: 'application/pdf', buffer: await deckPdf(browser) });
  await tab.getByLabel('Choose files', { exact: true }).setInputFiles([
    { name: 'AC_Heme_metabolism_MCQs_recalled_by_the_mdcu72_class_final_version.pdf', mimeType: 'application/pdf', buffer: await paperPdf(browser, 'AC Heme MCQs MDCU72', [{ n: 7, ...AIP }]) },
    { name: 'Heme-MCQ md70.pdf', mimeType: 'application/pdf', buffer: await paperPdf(browser, 'Heme MCQ MDCU70', [{ n: 15, ...AIP }]) },
    { name: 'AC79 spot test key.pdf', mimeType: 'application/pdf', buffer: await spotKeyPdf(browser) },
    { name: 'Hematology recall.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', buffer: Buffer.from('PK') },
  ]);
  await expect(tab.getByText('4 files chosen')).toBeVisible();
  await tab.getByRole('button', { name: 'Start the handout' }).click();

  await expect(tab.getByRole('button', { name: 'Preview pages' })).toBeVisible({ timeout: 60_000 });
  const report = tab.getByRole('region', { name: 'Past papers' });
  await expect(report.locator('.row', { hasText: 'AC_Heme_metabolism_MCQs_recalled_by_the_mdcu72_class_final_version.pdf' })).toContainText('AC72 · past paper · 1 item on this lecture');
  await expect(report.locator('.row', { hasText: 'Heme-MCQ md70.pdf' })).toContainText('AC70');
  await expect(report.locator('.row', { hasText: 'Hematology recall.docx' })).toContainText('Skipped');
  await expect(report.getByText(/final_version\.pdf item 9 \(/)).toBeVisible();
  expect(await tab.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  await expect(tab.getByText('1 item kept, 1 merged across years')).toBeVisible();
  await expect(tab.locator('table tbody tr').nth(2).locator('td').nth(3)).toHaveText('1');

  await tab.getByRole('button', { name: 'Preview pages' }).click();
  const topic3 = tab.frameLocator('iframe.preview').locator('section.page').nth(3);
  await expect(topic3).toContainText('AC70 · AC72');
  await expect(topic3.locator('.key')).toContainText('1. C Precursors pile up');

  // The key's unreadable pages are named, so a person can look at them.
  for (const n of [3, 4]) await expect(report.getByText(`AC79 spot test key.pdf item on page ${n} (The page could not be read`)).toBeVisible();

  // The spot station is on the page of the topic that teaches it, after its own item, with the key's picture and answers.
  const topic2 = tab.frameLocator('iframe.preview').locator('section.page').nth(2);
  await expect(topic2.locator('.spotq')).toHaveCount(2);
  await expect(topic2.locator('.spotq').first()).toContainText('Identify structure A AC79 · Spot 1');
  await expect(topic2.locator('.key')).toContainText('2. B Second placeholder');
  await expect(topic2.locator('.key')).toContainText('3. A Third placeholder');
  await expect.poll(() => topic2.getByAltText('Spot 1').evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(500);
});
