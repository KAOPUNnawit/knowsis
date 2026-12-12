import { readFileSync } from 'node:fs';
import { expect } from '@playwright/test';
import { openMenu, test } from './fixtures.ts';

type Example = { id: string; kind: string; title: string; url: string; term: string; course: string };
const DATA = JSON.parse(readFileSync(new URL('../../../data/gallery.json', import.meta.url), 'utf8')) as { examples: Example[] };
// What the screen holds, worked out here from the data file: cases, games and flashcards, by term, then by course.
const MISC = DATA.examples.filter((e) => ['case', 'game', 'flashcard'].includes(e.kind));
const terms = [...new Set(MISC.map((e) => e.term))].sort();
const courses = (term: string) => [...new Set(MISC.filter((e) => e.term === term).map((e) => e.course))].sort();
const label = (term: string) => `Year ${term[1]} · Semester ${term[3]}`;

test('Examples lists the cases, games and flashcards under their year and semester, then their subject', async ({ page }) => {
  expect(terms.length).toBeGreaterThan(1);
  await page.goto('#/misc');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Examples');
  await expect(page.getByRole('heading', { level: 2 })).toHaveText(terms.map(label));
  await expect(page.getByRole('heading', { level: 3 })).toHaveText(terms.flatMap(courses));
  for (const term of terms) {
    const section = page.getByRole('region', { name: label(term) });
    for (const course of courses(term)) {
      const group = section.getByRole('group', { name: course });
      const mine = MISC.filter((e) => e.term === term && e.course === course);
      await expect(group.locator('a.shot')).toHaveCount(mine.length);
      for (const e of mine) await expect(group.locator(`a.shot[href="${e.url}"]`)).toHaveAttribute('target', '_blank');
    }
  }
  await expect(page.locator('a.shot')).toHaveCount(MISC.length);
  // The flashcards are their own kind, and no handout or deck is here.
  const cards = page.locator('a.shot', { hasText: 'NS I recap flashcards' });
  await expect(cards.locator('.tag')).toHaveText('Flashcards');
  await expect(page.locator('a.shot .tag')).not.toContainText(['Handout']);
  await expect(page.locator('a.shot .tag')).not.toContainText(['Deck']);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
});

test('the menu opens Examples', async ({ page }) => {
  await page.goto('#/');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await openMenu(page);
  await page.getByRole('navigation', { name: 'Main' }).getByText('Miscellaneous', { exact: true }).click();
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Examples' }).click();
  await expect(page).toHaveURL(/#\/misc$/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Examples');
});
