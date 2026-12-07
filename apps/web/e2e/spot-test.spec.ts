import { expect, test } from '@playwright/test';

// A stand-in for Mermaid. The link from the first box to the third runs behind the second, which would say that the second
// branches into the third. It goes round only when drawn with the curve "linear", and in one map never.
const MERMAID = `window.mermaid = {
  initialize(config) { this.curve = config.flowchart.curve; },
  async render(id, source) {
    const box = (n, x) => '<g class="node" id="flowchart-n' + n + '-0"><rect x="' + x + '" y="30" width="60" height="40" fill="#ccc"/></g>';
    const round = this.curve === 'linear' && !source.includes('Never');
    return { svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 100">' + box(0, 0) + box(1, 120) + box(2, 240) + '<path class="flowchart-link" id="L_n0_n2_0" fill="none" stroke="#000" d="' + (round ? 'M60 50V95H240V50' : 'M60 50H240') + '"/></svg>' };
  },
};`;

test('a map is shown only when no line runs behind a box, and a page that A4 cannot hold is marked', async ({ page }) => {
  await page.route('https://cdnjs.cloudflare.com/**', (route) => route.fulfill({ contentType: 'text/javascript', body: MERMAID }));
  await page.route('https://fonts.g*/**', (route) => route.abort());
  await page.goto('e2e/spot/fixture.html');
  await expect(page.locator('html[data-fitted]')).toBeAttached();

  await expect(page.locator('.board.map')).toHaveCount(1);
  await expect(page.locator('.board.map h3')).toContainText('Drawn the second way');
  await expect(page.locator('.board.map path')).toHaveAttribute('d', 'M60 50V95H240V50');
  // The cover, the specification, then two pages a station: only the one with the long table does not fit.
  expect(await page.locator('.page').evaluateAll((pages) => pages.flatMap((p, i) => (p.hasAttribute('data-overflow') ? [i + 1] : [])))).toEqual([8]);
});

test('a map is left out when Mermaid cannot be loaded', async ({ page }) => {
  await page.route('https://cdnjs.cloudflare.com/**', (route) => route.abort());
  await page.route('https://fonts.g*/**', (route) => route.abort());
  await page.goto('e2e/spot/fixture.html');
  await expect(page.locator('html[data-fitted]')).toBeAttached();
  await expect(page.locator('.board.map')).toHaveCount(0);
  await expect(page.locator('.page')).toHaveCount(8);
});
