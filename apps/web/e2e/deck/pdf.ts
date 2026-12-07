import { expect, type Page } from '@playwright/test';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';

// A deck's PDF as Chrome prints it, read back with pdfjs.
export const squash = (s: string) => s.replace(/\s+/g, '');
// A PDF printed on Linux reads back Thai tone marks as a Thai font's private-use glyphs (U+F70A to U+F70E) and can drop
// vowel marks; on macOS a vowel with its tone mark reads back as U+0000. Compare the letters with every mark removed.
export const letters = (s: string) => squash(s).replace(/[\u0000\u0E31\u0E34-\u0E3A\u0E47-\u0E4E\uF700-\uF71F]/g, '');

/** Opens a deck PDF's page from fixture.html, waits until it has laid itself out whole, prints it and reads each page's text. */
export async function printed(page: Page, view: 'ac-pdf' | 'tutor-pdf', deck: 'fixture' | 'long' | 'label' | 'flow') {
  await page.goto(`e2e/deck/fixture.html?view=${view}${deck === 'fixture' ? '' : `&deck=${deck}`}`);
  await expect(page.locator('html')).toHaveAttribute('data-fitted', '1', { timeout: 60_000 });
  expect(await page.locator('[data-overflow]').count()).toBe(0);
  expect(await page.locator('[data-tclip]').count()).toBe(0);
  expect(await page.locator('html[data-unsettled]').count()).toBe(0);
  const pdf = await getDocument({ data: new Uint8Array(await page.pdf({ preferCSSPageSize: true, printBackground: true })) }).promise;
  const text: string[] = [];
  for (let n = 1; n <= pdf.numPages; n++) text.push(((await (await pdf.getPage(n)).getTextContent()).items).map((i) => ('str' in i ? i.str : '')).join(''));
  // The first page whose text holds a phrase: where a part of the deck really is. 0 when it is nowhere.
  const where = (phrase: string) => text.findIndex((t) => squash(t).includes(squash(phrase))) + 1;
  return { text, where, pages: await page.locator('.pg').count() };
}
