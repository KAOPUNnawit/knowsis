import { expect, type Page } from '@playwright/test';
import { test } from './fixtures.ts';

// A deck written with sub-points ('Head:\n- a\n- b'): each renders as its head and a nested list, in both decks and both PDFs.
const subs = (page: Page, list: string) => page.locator(`${list} > li > ul.sub > li`);

test('a sub-point renders as its head and a nested list in the student and tutor decks', async ({ page }) => {
  await page.goto('e2e/deck/fixture.html?deck=sub&view=student#R-C1');
  await expect(page.locator('#pos')).toContainText('R-C1');
  await expect(subs(page, '#stage ul.lt-pts')).toHaveText(['carotid sinus (CN IX)', 'aortic arch (CN X)']);
  await expect(page.locator('#stage td > ul.sub > li')).toHaveText(['stretch of the wall', 'signals via CN IX']);
  await expect(page.locator('#stage td').nth(1)).not.toContainText('- ');
  await expect(page.locator('#stage .lt-trap > ul.sub > li')).toHaveCount(2);
  await expect(subs(page, '#stage ul.thx-body')).toHaveCount(2);
  expect(await page.locator('#stage ul.lt-pts ul.sub').evaluate((el) => getComputedStyle(el).listStyleType)).toBe('circle');
  expect(await page.locator('#stage td > ul.sub').evaluate((el) => getComputedStyle(el).marginTop)).toBe('0px');

  await page.keyboard.press('ArrowRight');
  await expect(page.locator('#pos')).toContainText('R1');
  await page.locator('#stage .opt', { hasText: 'Glossopharyngeal nerve' }).click();
  await expect(subs(page, '#stage ul.ex-list')).toHaveText(['มาจาก CN IX', 'ส่งสัญญาณไป NTS']);

  await page.goto('e2e/deck/fixture.html?deck=sub&view=tutor#R-C1');
  await expect(subs(page, '#stage .tpoints ul')).toHaveText(['carotid sinus', 'aortic arch']);
  await page.goto('e2e/deck/fixture.html?deck=sub&view=tutor#sec-R');
  await expect(subs(page, '#stage .traps-box ul')).toHaveText(['sinus = baroreceptor', 'body = chemoreceptor']);
});

test('a sub-point renders as its head and a nested list in the AC-based learning and Tutor PDFs', async ({ page }) => {
  await page.goto('e2e/deck/fixture.html?deck=sub&view=ac-pdf');
  await expect(page.locator('html')).toHaveAttribute('data-fitted', '1', { timeout: 60_000 });
  await expect(page.locator('.cpage td > ul.sub > li')).toHaveCount(2);
  await expect(subs(page, '.ak ul')).toHaveText(['มาจาก CN IX', 'ส่งสัญญาณไป NTS']);
  await expect(subs(page, '.xkp')).toHaveCount(2);
  await expect(subs(page, '.xtx')).toHaveCount(2);

  await page.goto('e2e/deck/fixture.html?deck=sub&view=tutor-pdf');
  await expect(page.locator('html')).toHaveAttribute('data-fitted', '1', { timeout: 60_000 });
  await expect(subs(page, '.ttraps ul')).toHaveCount(2);
  await expect(subs(page, '.tpoints ul')).toHaveCount(2);
  await expect(subs(page, '.tqa ul')).toHaveCount(2);
});
