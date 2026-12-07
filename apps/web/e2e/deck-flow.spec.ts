import { expect, test } from '@playwright/test';
import { printed, squash } from './deck/pdf.ts';

test.setTimeout(120_000);

test('steps through an interactive flowchart in student and tutor decks without moving the deck on Space/Enter', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });

  await page.goto('e2e/deck/fixture.html?view=student&deck=flow#R-C1');
  await expect(page.locator('#pos')).toContainText('R-C1');
  const flow = page.locator('#stage .flowx[data-flow="audiogram"]');
  await expect(flow).toBeVisible();
  await expect(flow.locator('.fx-head b')).toHaveText('Reading a pure-tone audiogram');
  await expect(flow.locator('.fx-head span')).toHaveText('Sound slides, p.84');
  await expect(flow.locator('svg.fx-svg .fx-node')).toHaveCount(5);

  // Walk through a preset case step by step to its expected outcome.
  await flow.locator('button[data-a="case"]', { hasText: 'Sensorineural (p.87)' }).click();
  await expect(flow.locator('.fx-pos')).toHaveText('Step 1 of 3');
  await expect(flow.locator('.fx-vignette')).toContainText('BC average 42 dB HL, AC average 43 dB HL.');
  await expect(flow.locator('.fx-node.on')).toHaveCount(1);
  await expect(flow.locator('.fx-node.cur')).toHaveAttribute('data-n', 'q1');

  await flow.locator('button[data-a="next"]').click();
  await expect(flow.locator('.fx-pos')).toHaveText('Step 2 of 3');
  await expect(flow.locator('.fx-node.cur')).toHaveAttribute('data-n', 'q2');
  await expect(flow.locator('.fx-edge.on')).toHaveCount(1);

  await flow.locator('button[data-a="next"]').click();
  await expect(flow.locator('.fx-pos')).toHaveText('Step 3 of 3');
  await expect(flow.locator('.fx-node.done')).toHaveAttribute('data-n', 'snhl');
  await expect(flow.locator('.fx-edge.on')).toHaveCount(2);
  await expect(flow.locator('.fx-dx')).toContainText('Sensorineural hearing loss');

  // Space and Enter on a flowchart box inspect it without advancing the deck card.
  const startBox = flow.locator('.fx-node[data-n="q1"]');
  await startBox.focus();
  await page.keyboard.press(' ');
  await expect(page.locator('#pos')).toContainText('R-C1');
  await expect(flow.locator('.fx-explain')).toContainText('BC tests the cochlea and CN VIII.');
  await page.keyboard.press('Enter');
  await expect(page.locator('#pos')).toContainText('R-C1');

  await flow.locator('button[data-a="reset"]').click();
  await expect(flow.locator('.fx-ctl')).toHaveCount(0);
  await expect(flow.locator('.fx-idle')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);

  // Tutor deck also mounts the interactive flowchart.
  await page.goto('e2e/deck/fixture.html?view=tutor&deck=flow#R-C1');
  await expect(page.locator('#stage .flowx[data-flow="audiogram"] .fx-node')).toHaveCount(5);
  await page.locator('#stage .flowx button[data-a="case"]', { hasText: 'Mixed (p.89)' }).click();
  await page.locator('#stage .flowx button[data-a="next"]').click();
  await page.locator('#stage .flowx button[data-a="next"]').click();
  await expect(page.locator('#stage .flowx .fx-dx')).toContainText('Mixed hearing loss');
  expect(errors).toEqual([]);
});

for (const kind of ['ac-pdf', 'tutor-pdf'] as const) {
  test(`prints a static control-free flowchart in ${kind} with zero overflow`, async ({ page }) => {
    const { text, where } = await printed(page, kind, 'flow');
    const flow = page.locator('.cpage[data-id="R-C1"] .flowx.fx-print');
    await expect(flow).toHaveCount(1);
    await expect(flow.locator('svg.fx-svg .fx-node')).toHaveCount(5);
    // Static PDF copy has zero interactive controls or focusable buttons.
    await expect(flow.locator('button, .fx-cases, .fx-ctl, [tabindex], [role="button"]')).toHaveCount(0);

    const conceptText = squash(text[where('R-C1Concept') - 1]!);
    for (const phrase of ['Readingapure-toneaudiogram', 'Boneconductionnormal?', 'BC≤25dBHL', 'Sensorineuralhearingloss']) {
      expect(conceptText, phrase).toContain(phrase);
    }
    for (const control of ['Nextstep', 'Sensorineural(p.87)', 'Mixed(p.89)']) {
      expect(conceptText, control).not.toContain(control);
    }
  });
}

test('neutralizes hostile XSS payloads in every flowchart field in both live deck and printed PDF', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });

  await page.goto('e2e/deck/fixture.html?view=student&deck=flow-xss#R-C1');
  const flow = page.locator('#stage .flowx[data-flow="audiogram"]');
  await expect(flow).toBeVisible();
  await flow.locator('button[data-a="case"]').click();
  await flow.locator('button[data-a="next"]').click();
  await flow.locator('.fx-node[data-n="q1"]').click();
  expect(await flow.locator('img').count()).toBe(0);
  expect(await page.evaluate(() => (window as unknown as { pwned?: unknown }).pwned)).toBeUndefined();
  await expect(flow.locator('.fx-dx')).toContainText('<img src=x onerror="window.pwned=1">');

  await page.goto('e2e/deck/fixture.html?view=ac-pdf&deck=flow-xss');
  await expect(page.locator('html')).toHaveAttribute('data-fitted', '1', { timeout: 60_000 });
  expect(await page.locator('.flowx img').count()).toBe(0);
  expect(await page.evaluate(() => (window as unknown as { pwned?: unknown }).pwned)).toBeUndefined();
  expect(errors).toEqual([]);
});
