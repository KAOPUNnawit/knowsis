import { expect, test } from '@playwright/test';
import { spotKeyPdf } from './fixtures.ts';

test('reads a spot-test key’s questions and answers, and keeps each picture whole', async ({ page, browser }) => {
  const pdf = (await spotKeyPdf(browser)).toString('base64');

  await page.goto('#/library');
  const { stations, unread } = await page.evaluate(async (base64) => {
    const { readSpotPdf } = await import(/* @vite-ignore */ '/knowsis/src/spots.ts');
    const read = await readSpotPdf(Uint8Array.from(atob(base64), (c) => c.charCodeAt(0)));
    const stations = await Promise.all(read.stations.map(async ({ page: n, items, photo }: { page: number; items: unknown; photo: Blob }) => {
      const image = await createImageBitmap(photo);
      const canvas = new OffscreenCanvas(image.width, image.height);
      const context = canvas.getContext('2d')!;
      context.drawImage(image, 0, 0);
      const { data } = context.getImageData(0, 0, image.width, image.height);
      const count = { blue: 0, green: 0, purple: 0, red: 0, black: 0 };
      for (let i = 0; i < data.length; i += 4) {
        const [r, g, b] = [data[i]!, data[i + 1]!, data[i + 2]!];
        if (r < 60 && g < 60 && b < 60) count.black++;
        else if (r > 180 && g < 120 && b < 120) count.red++;
        else if (g > 120 && r < 60 && b < 60) count.green++;
        else if (r > 90 && g < 50 && b > 140) count.purple++;
        else if (b > 180 && r < 120) count.blue++;
      }
      return { page: n, items, width: image.width, height: image.height, count };
    }));
    return { stations, unread: read.unread };
  }, pdf);

  // A station with no picture but a page number, and one whose picture lies behind its text, are named for a person to look at.
  expect(unread).toEqual([3, 4]);
  expect(stations.map((s) => s.page)).toEqual([2, 5, 6]);
  const [station] = stations;
  expect(station!.page).toBe(2);
  expect(station!.items).toEqual([
    { number: '1', stem: 'Identify structure A', options: ['First placeholder', 'Second placeholder'], answer: 'B' },
    { number: '2', stem: 'Identify structure B', options: ['Third placeholder', 'Fourth placeholder'], answer: 'A' },
  ]);
  // The picture, the arrow that starts outside it and the letter beside it are all there; the typed text is not.
  for (const part of ['blue', 'green', 'purple'] as const) expect(station!.count[part], part).toBeGreaterThan(100);
  expect(station!.count.black).toBe(0);
  expect(station!.count.red).toBe(0);
  // It is cropped to what is drawn: about 390 by 390 of the page's 960 points, at 1600 px wide.
  expect(station!.width).toBeGreaterThan(580);
  expect(station!.width).toBeLessThan(680);
});

test('trusts none of a key whose pages mostly do not hold one station each', async ({ page, browser }) => {
  // Questions that run on from page to page, with a picture after each, as in a text document.
  const printer = await browser.newPage();
  await printer.setContent(`<style>body { font: 16px Arial } p { margin: 0 }</style>${[1, 2, 3, 4, 5, 6, 7, 8].map((n) => `<p>${n}. Identify structure A</p><p style="margin-left:24px;color:#e8463a">a. First</p><p style="margin-left:24px">b. Second</p><svg width="300" height="180"><rect width="300" height="180" fill="#4a90d9"/></svg>`).join('')}`);
  const pdf = (await printer.pdf({ format: 'A4', printBackground: true })).toString('base64');
  await printer.close();
  await page.goto('#/library');
  const read = await page.evaluate(async (base64) => {
    const { readSpotPdf } = await import(/* @vite-ignore */ '/knowsis/src/spots.ts');
    const { stations, unread } = await readSpotPdf(Uint8Array.from(atob(base64), (c) => c.charCodeAt(0)));
    return { stations: stations.length, unread };
  }, pdf);
  expect(read).toEqual({ stations: 0, unread: [1, 2] });
});
