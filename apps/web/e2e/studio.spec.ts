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
  await expect(page.locator('.step.done')).toHaveCount(4, { timeout: 60_000 });
  await expect(page.locator('.step.done').nth(1)).toContainText('2 cards');
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);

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

test('reads a past paper into the deck: the item sits after the card it tests, with its year and answer', async ({ page, browser }) => {
  const STEM = 'Which enzyme is rate limiting in heme synthesis?';
  const OPTS = ['ALA synthase', 'ALA dehydratase', 'Ferrochelatase'];
  await connect(page);
  await page.route('https://api.anthropic.com/**', async (route) => {
    const raw = route.request().postData() ?? '';
    const reply = raw.includes('You plan a question-first peer-tutoring deck')
      ? { sections: [PLAN.sections[0]] }
      : raw.includes('You read one past-paper (AC) file')
        ? { items: [{ number: '1', stem: STEM, options: OPTS, topic: 1, answer: null, gloss: null }] }
        : raw.includes('You answer the past-paper (AC) items')
          ? { answers: [{ id: 'ac-1', answer: 'A', explanation: 'The lecture names ALA synthase as the rate-limiting step.', basis: 'handout', recallNote: null, core: true }] }
          : CARDS.H;
    await route.fulfill({ json: claudeJson(reply), headers: CORS });
  });

  await page.goto('#/tutoring');
  await page.getByLabel('Course or block').fill('Heme I');
  await page.getByLabel('Lecture handouts and lab manuals (PDF)').setInputFiles({ name: 'Heme metabolism.pdf', mimeType: 'application/pdf', buffer: await deckPdf(browser) });
  await page.locator('input[aria-describedby="deck-papers-l"][multiple]').setInputFiles({
    name: 'AC70_Heme_metabolism_and_the_porphyrias_MCQ_recalled_by_MDCU70_final_version.pdf', mimeType: 'application/pdf', buffer: await paperPdf(browser, 'AC70 Heme', [{ n: 1, stem: STEM, options: OPTS }]),
  });
  await page.getByRole('button', { name: 'Build the deck' }).click();

  await expect(page.locator('.step.done')).toHaveCount(4, { timeout: 60_000 });
  await expect(page.locator('table tbody tr').first().locator('td').last()).toHaveText('1');
  await expect(page.getByText('AC70 · paper · 1 item kept')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);

  const opened = page.waitForEvent('popup');
  await page.getByRole('button', { name: 'Preview student deck' }).click();
  const deck = await opened;
  await expect(deck.locator('.secard h2')).toHaveText('Heme I');
  for (let i = 0; i < 3; i++) await deck.keyboard.press('ArrowRight');
  await expect(deck.locator('#pos')).toContainText('H1');
  await expect(deck.locator('#stage')).toContainText(STEM);
  await expect(deck.locator('#stage')).toContainText('AC70');
  await deck.locator('#stage .opt', { hasText: 'ALA synthase' }).click();
  await expect(deck.locator('#stage .opt.isans')).toContainText('ALA synthase');
});

test('shows keyboard focus on a file picker, whose input is visually hidden', async ({ page }) => {
  await connect(page);
  await page.goto('#/tutoring');
  await page.getByLabel('Course or block').focus();
  const onPicker = () => page.evaluate(() => Boolean(document.activeElement?.matches('label.btn > input[type="file"]')));
  for (let i = 0; i < 10 && !(await onPicker()); i++) await page.keyboard.press('Tab');
  expect(await onPicker()).toBe(true);
  expect(await page.evaluate(() => getComputedStyle(document.activeElement!.parentElement!).outlineStyle)).toBe('solid');
});
