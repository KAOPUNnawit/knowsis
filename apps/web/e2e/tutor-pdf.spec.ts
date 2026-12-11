import { type Page, expect } from '@playwright/test';
import { LONG_LABEL } from '../../../packages/engines/src/deck/deck.fixture.ts';
import { letters, printed, squash } from './deck/pdf.ts';
import { test } from './fixtures.ts';

test.setTimeout(120_000);

test('the Tutor PDF prints every blank, answer, SAY line and note in place, with Thai intact', async ({ page }) => {
  const { text, where, pages } = await printed(page, 'tutor-pdf', 'fixture');
  // Cover, section page, concept with its quiz, Thai part; Chrome's own footer counts the same pages.
  expect(pages).toBe(4);
  expect(text).toHaveLength(pages);
  text.forEach((t, i) => {
    expect(squash(t)).toContain(`${i + 1}/${pages}`);
    expect(squash(t)).toContain('CVSI:Regulationofbloodpressure·Tutorguide');
  });

  // The cover: the Tutor chip, the three counts, a QR block for the tutor deck and one for this PDF, the plan and the contents.
  // The plan's and the contents' column labels print in capitals, whatever case they are written in.
  const cover = squash(text[0]!).toLowerCase();
  for (const phrase of ['Tutorguide·allanswersrevealed', 'CVSI:Regulationofbloodpressure·Tutor', '1concepts', '4questions', '2core', 'Scantoopenthetutordeck', 'ScantodownloadTutorPDF', 'cvs1-tutor.pdf', 'Recordingplan', 'Video1', 'Thebaroreceptorreflex.', '10min']) expect(cover, phrase).toContain(phrase.toLowerCase());
  expect(await page.locator('.cover .qrlink img').count()).toBe(2);

  // The section's page: the Thai big picture, the opening SAY line, the exam trap and the 80% summary.
  const section = text[where('LectureSectionRShort-term') - 1]!;
  // The labels print in capitals, whatever case they are written in.
  for (const phrase of ['Section·SAY', 'Todaywefollowonereflex.', 'Understandit:the80%', 'Stretchdrivesthereflex.']) expect(squash(section).toLowerCase(), phrase).toContain(phrase.toLowerCase());
  expect(letters(section)).toContain(letters('ความดันขึ้น → baroreceptor ส่งสัญญาณ → ปรับกลับ'));
  expect(letters(section)).toContain(letters('carotid body ไม่ใช่ baroreceptor'));

  // The concept page: its blanks stand in the text, none as an empty box, and the answers are not kept for the back.
  expect(await page.locator('.czb').count()).toBe(0);
  expect(await page.locator('.cpage .czr').allTextContents()).toEqual(['CN IX', 'NTS', 'baroreceptor']);
  const concept = text[where('R-C1Concept') - 1]!;
  for (const phrase of ['CNIX', 'NTS', 'baroreceptor', 'Followthearrows.', 'BP->sinus->NTS->vagus', 'Allblanksrevealed·Thaiexplanationofthisconcept:p.4']) expect(squash(concept), phrase).toContain(phrase);
  expect(letters(concept)).toContain(letters('เปรียบเหมือน thermostat ของความดัน'));
  expect(letters(concept)).toContain(letters('BP ↑ → HR ↓'));

  // The quiz sits under it with every answer shown: the right option and the keyed answer, the Thai bullet and the SAY line.
  expect(where('Quiz·R-C1·')).toBe(where('R-C1Concept'));
  expect(await page.locator('.popt li.isans').allTextContents()).toEqual(['BGlossopharyngeal nerve']);
  expect(await page.locator('.ptf span.isans').allTextContents()).toEqual(['FFalse']);
  for (const phrase of ['Whichnerveisit?', 'Itisachemoreceptor.', 'Modelanswer', 'Thebaroreceptorreflexraisesheartrateandvasculartonewithinseconds.']) expect(squash(concept), phrase).toContain(phrase);
  expect(letters(concept)).toContain(letters('Carotid sinus nerve มาจาก CN IX'));
  // An item with no settled answer prints its marker, as in the deck, and highlights no option.
  expect(squash(concept)).toContain('Answeruncertain.Therecalledpapersdisagree.');

  // The answers are in place, so there is no answer key or blanks part at the back; the Thai part is.
  expect(where('Answer key')).toBe(0);
  expect(where('Concept blanks')).toBe(0);
  expect(where('Thai explanations · Section R')).toBe(4);
  expect(letters(text[3]!)).toContain(letters('Baroreflex BP ↑ → vagus ↑ → HR ↓'));
});

/** Every page number the Tutor PDF prints, with what it points at: a section's page (s), or a concept's page (k) or Thai part (x). */
const printedReferences = (page: Page) =>
  page.evaluate(() => {
    const number = (el: Element | null | undefined, re: RegExp) => Number(re.exec(el?.textContent ?? '')?.[1]);
    const out: Array<{ what: string; id: string; page: number }> = [];
    for (const row of document.querySelectorAll('table.toc tbody tr')) {
      const id = row.querySelector('.tid')!.textContent!;
      const [, starts, , thai] = [...row.querySelectorAll('td')].map((td) => number(td, /p\. (\d+)/));
      out.push({ what: 's', id, page: starts! }, { what: 'x', id, page: thai! });
    }
    for (const c of document.querySelectorAll<HTMLElement>('.cpage')) out.push({ what: 'x', id: c.dataset.id!.split('-C')[0]!, page: number(c.querySelector('.cfoot'), /concept: p\. (\d+)/) });
    for (const h of document.querySelectorAll('.xch')) out.push({ what: 'k', id: h.querySelector('b')!.textContent!, page: number(h.querySelector('.muted'), /p\. (\d+)/) });
    return out;
  });

test('the long Tutor PDF keeps every page whole, and every page number points at its part', async ({ page }) => {
  const { text, where, pages } = await printed(page, 'tutor-pdf', 'long');
  expect(pages).toBeGreaterThan(40);
  expect(text).toHaveLength(pages);
  text.forEach((t, i) => expect(squash(t)).toContain(`${i + 1}/${pages}`));

  // What a section's page starts with, read off the page itself: its kind and its id.
  const sectionStart = await page.locator('.tsecpage').evaluateAll((els) => Object.fromEntries(els.map((el) => [(el as HTMLElement).dataset.mark!.slice(2), `${el.querySelector('.chip')!.textContent}${el.querySelector('.id')!.textContent}`])));
  const references = await printedReferences(page);
  expect(references.length).toBeGreaterThan(Object.keys(sectionStart).length * 3);
  for (const { what, id, page: printedPage } of references) {
    const really = what === 'k' ? where(`${id}Concept`) : what === 's' ? where(sectionStart[id]!) : where(`Thai explanations · Section ${id}`);
    expect(printedPage, `${what} ${id}`).toBe(really);
  }

  // A section page too long for one page shrinks to fit and still ends on its last point.
  expect(Number(await page.locator('.tsecpage:has(.id:text-is("Section U"))').getAttribute('data-zoom'))).toBeLessThan(1);
  expect(squash(text[where(sectionStart.U!) - 1]!)).toContain('Point60:');
  expect(letters(text[where(sectionStart.U!) - 1]!)).toContain(letters('แรงดันเลือดที่สูงขึ้นกระตุ้น baroreceptor ที่ carotid sinus แล้วส่งสัญญาณผ่าน CN IX ไปยัง NTS'));
  // The card with five notes and a diagram shrinks too, and its notes print whole.
  expect(Number(await page.locator('.cpage[data-id="U-C1"]').getAttribute('data-zoom'))).toBeLessThan(1);
  expect(squash(text[where('U-C1Concept') - 1]!)).toContain('A->B|vC');
  // Thirty questions with their answers and SAY lines run over several pages, each carrying its header, and none is cut.
  const quizPages = await page.locator('.quiz[data-for="R-C1"]').count();
  expect(quizPages).toBeGreaterThanOrEqual(4);
  expect(await page.locator('.quiz[data-for="R-C1"] .quizh .muted', { hasText: 'continued' }).count()).toBe(quizPages - 1);
  expect(await page.locator('.quiz[data-for="R-C1"] .pq').count()).toBe(30);
  expect(squash(text.join(''))).toContain('AskR30.');
});

test('a 120-character recording-plan label prints whole on the cover and the section page, and nothing runs past the page edge', async ({ page }) => {
  expect(LONG_LABEL).toHaveLength(120);
  const { text } = await printed(page, 'tutor-pdf', 'label');
  // The plan's label wraps inside its cell, so the Covers and Length columns stay on the page.
  const cover = squash(text[0]!);
  for (const phrase of [LONG_LABEL, 'Thebaroreceptorreflex.', '10min']) expect(cover, phrase).toContain(squash(phrase));
  expect(squash(text[1]!)).toContain(squash(`${LONG_LABEL}·10 min`));
  const past = await page.locator('.pg').evaluateAll((pages) =>
    pages.flatMap((pg, i) => {
      const edge = pg.getBoundingClientRect().right;
      return [...pg.querySelectorAll('.tplan td, .tplan th, .tsecpage .chip')].filter((el) => el.getBoundingClientRect().right > edge + 1).map((el) => `page ${i + 1}: ${el.textContent!.slice(0, 30)}`);
    }),
  );
  expect(past).toEqual([]);
});
