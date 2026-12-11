import { type Page, expect } from '@playwright/test';
import { test } from './fixtures.ts';

/** Every address a page asks for that is not the Studio's own. */
function outside(page: Page): string[] {
  const asked: string[] = [];
  page.on('request', (request) => {
    const { protocol, hostname } = new URL(request.url());
    if (protocol.startsWith('http') && hostname !== 'localhost' && hostname !== '127.0.0.1') asked.push(request.url());
  });
  return asked;
}

// Every weight of each family the design system draws with, and a character of the script that family is there for.
const FACES = [
  ...[500, 600].map((weight) => ['Bai Jamjuree', weight, 'A'] as const),
  ...[400, 500, 600, 700].map((weight) => ['IBM Plex Sans', weight, 'A'] as const),
  ...[400, 500, 600].map((weight) => ['IBM Plex Sans Thai', weight, 'ก'] as const),
  ...[500, 600].map((weight) => ['IBM Plex Mono', weight, 'A'] as const),
];

for (const address of ['#/', 'lecture-kit.html']) {
  test(`the fonts of ${address} come from the Studio’s own address, and it asks no other server`, async ({ page }) => {
    const asked = outside(page);
    await page.goto(address);
    for (const [family, weight, text] of FACES) {
      // A browser asked for a weight it has no face for takes the nearest one, so the face that came is asked its weight.
      const came = await page.evaluate(
        async ([family, weight, text]) => (await document.fonts.load(`${weight} 16px "${family}"`, text)).map((face) => `${face.weight} ${face.status}`),
        [family, weight, text] as const,
      );
      expect(came, `${family} ${weight}`).toContain(`${weight} loaded`);
    }
    expect(asked).toEqual([]);
  });
}
