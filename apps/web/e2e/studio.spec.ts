import { expect, test } from '@playwright/test';
import { CORS, claudeJson, connect, deckPdf, paperPdf } from './fixtures.ts';

test.setTimeout(90_000);

const PLAN = {
  sections: [
    { id: 'H', short: 'Heme', title: 'Heme metabolism', kind: 'Lecture', blurb: 'Synthesis and the porphyrias.', source: 'f1', from: 2, to: 7 },
    { id: 'L', short: 'Lab', title: 'Heme lab sheet', kind: 'Lab', blurb: 'The lab sheet.', source: 'f2', from: 1, to: 1 },
  ],
};
const CARDS: Record<string, unknown> = {
  H: { cards: [{ title: 'The first step', lines: ['> {{ALA synthase}} → ALA → {{porphobilinogen}}', '- needs vitamin {{B6}}'], figures: [{ page: 4, caption: 'Slide on the first step' }] }] },
  L: { cards: [{ title: 'Reading the sheet', lines: ['> sample → {{spectrum}} → {{Soret}} band', '- compare with the {{blank}} tube'], figures: [{ page: 1, caption: 'The lab sheet' }] }] },
};

test('builds a deck from two files: section plan, concept cards, then the decks open from the Studio', async ({ page, browser }) => {
  await connect(page);
  await page.route('https://api.anthropic.com/**', async (route) => {
    const raw = route.request().postData() ?? '';
    const reply = raw.includes('You plan a question-first peer-tutoring deck') ? PLAN : CARDS[/Section ([A-Z]), /.exec(raw)?.[1] ?? 'H'];
    await route.fulfill({ json: claudeJson(reply), headers: CORS });
  });

  await page.goto('#/tutoring');
  await page.getByLabel('Course or block').fill('Heme I');
  await page.getByLabel('Lecture handouts and lab manuals (PDF)').setInputFiles([
    { name: 'Heme metabolism.pdf', mimeType: 'application/pdf', buffer: await deckPdf(browser) },
    { name: 'Heme lab.pdf', mimeType: 'application/pdf', buffer: await paperPdf(browser, 'Heme lab', [{ n: 1, stem: 'Read the spectrum.', options: ['A', 'B'] }]) },
  ]);
  await page.getByRole('button', { name: 'Build the deck' }).click();

  const rows = page.locator('table tbody tr');
  await expect(rows).toHaveCount(2, { timeout: 60_000 });
  await expect(rows.nth(0)).toContainText('Heme metabolism.pdf, p. 2–7');
  await expect(rows.nth(1)).toContainText('Lab');
  await expect(page.locator('.step.done')).toHaveCount(2, { timeout: 60_000 });
  await expect(page.locator('.step.done').nth(1)).toContainText('2 cards');
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);

  const opened = page.waitForEvent('popup');
  await page.getByRole('button', { name: 'Preview student deck' }).click();
  const deck = await opened;
  await expect(deck.locator('.secard h2')).toHaveText('Heme I');
  await deck.keyboard.press('ArrowRight');
  await deck.keyboard.press('ArrowRight');
  await expect(deck.locator('#pos')).toContainText('H-C1');
  await expect(deck.locator('#stage .cz')).toHaveCount(3);
  await expect(deck.locator('#stage figure.scan img')).toHaveAttribute('src', /^blob:/);
  await expect(deck.locator('#stage figure.scan figcaption')).toContainText('Heme metabolism.pdf, p.4');
});
