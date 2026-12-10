import { type Page, expect, test } from '@playwright/test';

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
  ...[500, 600].map((weight) => [`${weight} 16px "Bai Jamjuree"`, 'A'] as const),
  ...[400, 500, 600, 700].map((weight) => [`${weight} 15px "IBM Plex Sans"`, 'A'] as const),
  ...[400, 500, 600].map((weight) => [`${weight} 15px "IBM Plex Sans Thai"`, 'ก'] as const),
  ...[500, 600].map((weight) => [`${weight} 12px "IBM Plex Mono"`, 'A'] as const),
];

for (const address of ['#/', 'lecture-kit.html']) {
  test(`the fonts of ${address} come from the Studio’s own address, and it asks no other server`, async ({ page }) => {
    const asked = outside(page);
    await page.goto(address);
    for (const [font, text] of FACES) {
      const loaded = await page.evaluate(async ([font, text]) => (await document.fonts.load(font, text)).map((face) => face.status), [font, text] as const);
      expect(loaded, font).toContain('loaded');
    }
    expect(asked).toEqual([]);
  });
}
