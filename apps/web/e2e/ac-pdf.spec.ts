import { expect, type Page } from '@playwright/test';
import { letters, printed as printedPdf, squash } from './deck/pdf.ts';
import { realFonts, test } from './fixtures.ts';

test.setTimeout(120_000);
// The page counts below hold for the deck's own faces: with the machine's fonts the long deck prints one page fewer on Linux.
test.use(realFonts);

const printed = (page: Page, deck: 'fixture' | 'long') => printedPdf(page, 'ac-pdf', deck);

/** Every page number the PDF prints, with what it points at: a concept (k), a quiz (z), or a section's start (s), answer key (a), blanks (b) or Thai part (x). */
const printedReferences = (page: Page) =>
  page.evaluate(() => {
    const number = (el: Element | null | undefined, re: RegExp) => Number(re.exec(el?.textContent ?? '')?.[1]);
    const section = (concept: string) => concept.split('-C')[0]!;
    const out: Array<{ what: string; id: string; page: number }> = [];
    for (const row of document.querySelectorAll('table.toc tbody tr')) {
      const id = row.querySelector('.tid')!.textContent!;
      const [, starts, , answers, blanks, thai] = [...row.querySelectorAll('td')].map((td) => number(td, /p\. (\d+)/));
      out.push({ what: 's', id, page: starts! }, { what: 'a', id, page: answers! }, { what: 'b', id, page: blanks! }, { what: 'x', id, page: thai! });
    }
    for (const c of document.querySelectorAll<HTMLElement>('.cpage')) {
      const foot = c.querySelector('.cfoot');
      out.push({ what: 'x', id: section(c.dataset.id!), page: number(foot, /concept: p\. (\d+)/) });
      if (/answers p\./.test(foot!.textContent!)) out.push({ what: 'b', id: section(c.dataset.id!), page: number(foot, /answers p\. (\d+)/) });
    }
    for (const q of document.querySelectorAll<HTMLElement>('.quiz')) out.push({ what: 'a', id: section(q.dataset.for!), page: number(q.querySelector('.quizh .muted'), /answers p\. (\d+)/) });
    for (const c of document.querySelectorAll('.akc')) out.push({ what: 'z', id: c.querySelector('b')!.textContent!, page: number(c.querySelector('.muted'), /quiz p\. (\d+)/) });
    for (const h of document.querySelectorAll('.aksec .akhead')) out.push({ what: 's', id: /Section (\S+)/.exec(h.querySelector('.id')!.textContent!)![1]!, page: number(h.querySelector('.muted'), /starts p\. (\d+)/) });
    for (const h of document.querySelectorAll('.bkh, .xch')) out.push({ what: 'k', id: h.querySelector('b')!.textContent!, page: number(h.querySelector('.muted'), /p\. (\d+)/) });
    return out;
  });

for (const deck of ['fixture', 'long'] as const) {
  test(`the ${deck} deck prints one A4 page per .pg, and every page number points at its part`, async ({ page }) => {
    const { text, where, pages } = await printed(page, deck);
    expect(text.length).toBe(pages);
    // Chrome's own footer counts the same pages the content is packed into.
    text.forEach((t, i) => expect(squash(t)).toContain(`${i + 1}/${pages}`));

    const concepts = await page.locator('.cpage').evaluateAll((els) => els.map((el) => (el as HTMLElement).dataset.id!));
    const firstOf = (section: string) => concepts.find((id) => id.split('-C')[0] === section)!;
    const really = (what: string, id: string) =>
      what === 'k' ? where(`${id}Concept`)
        : what === 'z' ? where(`Quiz · ${id} ·`)
          : what === 's' ? where(`${firstOf(id)}Concept`)
            : where(`${{ a: 'Answer key', b: 'Concept blanks', x: 'Thai explanations' }[what]!} · Section ${id}`);
    const references = await printedReferences(page);
    expect(references.length).toBeGreaterThan(concepts.length * 3);
    for (const { what, id, page: printedPage } of references) expect(printedPage, `${what} ${id}`).toBe(really(what, id));

    // The table on the cover is in the PDF with the same numbers.
    const all = squash(text.join(''));
    for (const row of await page.locator('table.toc tbody tr').allTextContents()) expect(all).toContain(squash(row));
  });
}

test('a concept page shows numbered empty boxes and none of its answers; the answers are at the back', async ({ page }) => {
  const { text, where } = await printed(page, 'fixture');
  expect(await page.locator('.cpage .czb i').allTextContents()).toEqual(['1', '2', '3']);
  const front = squash(text[where('R-C1Concept') - 1]!);
  expect(front).toContain('wallstretch');
  expect(front).toContain('Carotidsinus=·carotidbody=chemoreceptor');
  expect(front).toContain('Quiz·R-C1');
  for (const answer of ['CNIX', 'NTS', 'มาจาก', 'vasculartone']) expect(front, answer).not.toContain(answer);

  expect(await page.locator('.bka').allTextContents()).toEqual(['1CN IX', '2NTS', '3baroreceptor']);
  const blanks = squash(text[where('Concept blanks · Section R') - 1]!);
  for (const answer of ['CNIX', 'NTS', 'baroreceptor']) expect(blanks, answer).toContain(answer);
  const key = text[where('Answer key · Section R') - 1]!;
  expect(letters(key)).toContain(letters('Carotid sinus nerve มาจาก CN IX'));
  expect(squash(key)).toContain('vasculartone');
});

test('the long deck flows its quiz and back matter over several pages, each carrying its header', async ({ page }) => {
  const { text, where, pages } = await printed(page, 'long');
  expect(pages).toBe(39);
  const onPage = (inner: string) => page.locator('.pg', { has: page.locator(inner) });
  // 30 questions do not fit under their concept: they start a page of their own and run on for three pages.
  expect(await onPage('.quiz[data-for="R-C1"]').count()).toBe(3);
  expect(await onPage('.cpage[data-id="R-C1"], .quiz[data-for="R-C1"]').count()).toBe(4);
  expect(await onPage('.cpage[data-id="R-C1"]').locator('.quiz').count()).toBe(0);
  expect(await page.locator('.quiz[data-for="R-C1"] .pq').count()).toBe(30);
  expect(await page.locator('.quiz[data-for="R-C1"] .quizh .muted', { hasText: 'continued' }).count()).toBe(2);
  // A card that had to shrink gives its quiz the next page; a short quiz sits under its card.
  expect(Number(await page.locator('.cpage[data-id="U-C1"]').getAttribute('data-zoom'))).toBeLessThan(1);
  expect(await onPage('.cpage[data-id="U-C1"]').locator('.quiz').count()).toBe(0);
  expect(await onPage('.cpage[data-id="T-C1"]').locator('.quiz[data-for="T-C1"]').count()).toBe(1);
  expect(await onPage('.cpage[data-id="P1-C1"]').locator('.quiz[data-for="P1-C1"]').count()).toBe(1);
  // The answer key runs over several pages with its header on each, and no page ends on a heading or an empty list.
  expect(await onPage('.aksec .akhead .id:text-is("Answer key · Section R")').count()).toBeGreaterThanOrEqual(3);
  for (const part of ['.acols', '.bkcols', '.xcols']) {
    expect(await page.locator(`${part}:not(:has(> *))`).count(), `${part} is never empty`).toBe(0);
    expect(await page.locator(`${part} > .akc:last-child`).count(), `${part} does not end on a heading`).toBe(0);
  }
  // Thai survives printing, whatever the font does to its marks.
  expect(letters(text[where('Thai explanations · Section R') - 1]!)).toContain(letters('แรงดันเลือดที่สูงขึ้นกระตุ้น baroreceptor ที่ carotid sinus'));
});
