import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';

const asset = (file: string) => readFileSync(new URL(`../public/${file}`, import.meta.url));
/** A PNG's width and height, from its IHDR chunk. */
const pngSize = (png: Buffer) => [png.subarray(1, 4).toString('latin1'), png.readUInt32BE(16), png.readUInt32BE(20)];

test('the tab icon is the mark the sidebar draws, and it loads under the Studio’s base path', async ({ page, request }) => {
  await page.goto('#/');
  const icon = page.locator('link[rel="icon"]');
  await expect(icon).toHaveAttribute('type', 'image/svg+xml');
  const response = await request.get(await icon.evaluate((link: HTMLLinkElement) => link.href));
  expect(response.headers()['content-type']).toContain('image/svg+xml');
  const drawn = /<path d="([^"]+)"/.exec(await response.text())?.[1];
  expect(drawn).toBe(await page.locator('.brand svg path').getAttribute('d'));
  // One colour for a light tab bar, another for a dark one.
  expect(await response.text()).toContain('prefers-color-scheme: dark');

  const touch = await request.get(await page.locator('link[rel="apple-touch-icon"]').evaluate((link: HTMLLinkElement) => link.href));
  expect(pngSize(await touch.body())).toEqual(['PNG', 180, 180]);
});

test('a shared link carries a title, a description and a 1200 by 630 picture at an absolute address', async ({ page }) => {
  await page.goto('#/');
  const meta = (name: string) => page.locator(`meta[property="${name}"], meta[name="${name}"]`).getAttribute('content');
  expect(await meta('og:title')).toContain('Knowsis');
  expect((await meta('og:description'))!.length).toBeGreaterThan(60);
  expect((await meta('description'))!.length).toBeGreaterThan(60);
  expect(await meta('twitter:card')).toBe('summary_large_image');
  expect(await meta('og:image')).toBe('https://knowsis.vercel.app/og.png');
  expect(pngSize(asset('og.png'))).toEqual(['PNG', Number(await meta('og:image:width')), Number(await meta('og:image:height'))]);
  expect(pngSize(asset('og.png'))).toEqual(['PNG', 1200, 630]);
});
