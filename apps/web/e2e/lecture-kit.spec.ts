import { existsSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { type Page, expect } from '@playwright/test';
import { build } from 'vite';
import { test } from './fixtures.ts';

// The Lecture Kit as a player developer gets it: the built file, on a page with no bundler.
const KIT = fileURLToPath(new URL('../../../packages/lecture-kit/', import.meta.url));
const STARTERS = ['vue', 'angular'];
let built: string;
test.beforeAll(async () => {
  built = mkdtempSync(join(tmpdir(), 'lecture-kit-'));
  await build({ root: KIT, logLevel: 'error', build: { outDir: join(built, 'dist') } });
  for (const starter of STARTERS) await build({ root: join(KIT, 'examples', starter), logLevel: 'error', build: { outDir: join(built, starter) } });
});

/** Forty silent seconds as a WAV, which a video element plays and seeks in. */
function silence(): Buffer {
  const rate = 8000;
  const data = Buffer.alloc(40 * rate, 128);
  const head = Buffer.alloc(44);
  head.write('RIFF');
  head.writeUInt32LE(36 + data.length, 4);
  head.write('WAVEfmt ', 8);
  head.writeUInt32LE(16, 16);
  head.writeUInt16LE(1, 20);
  head.writeUInt16LE(1, 22);
  head.writeUInt32LE(rate, 24);
  head.writeUInt32LE(rate, 28);
  head.writeUInt16LE(1, 32);
  head.writeUInt16LE(8, 34);
  head.write('data', 36);
  head.writeUInt32LE(data.length, 40);
  return Buffer.concat([head, data]);
}

const LATE = `<knowsis-chapters></knowsis-chapters><script>
const chapters = document.querySelector('knowsis-chapters');
chapters.lecture = { source: { language: 'en' }, chapters: [{ start: 5, title: 'Early' }] };
chapters.player = { currentTime: () => 6, seek: (seconds) => (document.title = 'at ' + seconds), onTime: () => () => {} };
</script><script type="module" src="/dist/lecture-kit.js"></script>`;

async function openStarter(page: Page, path = '/examples/html/index.html') {
  await page.route('http://lecture-kit.test/**', (route) => {
    const { pathname } = new URL(route.request().url());
    if (pathname === '/late.html') return route.fulfill({ contentType: 'text/html', body: LATE });
    if (/^\/(vue|angular)\/lecture\.mp4$/.test(pathname)) {
      const all = silence();
      const from = Number(/bytes=(\d+)-/.exec(route.request().headers()['range'] ?? '')?.[1] ?? 0);
      return route.fulfill({ status: 206, contentType: 'audio/wav', headers: { 'content-range': `bytes ${from}-${all.length - 1}/${all.length}`, 'accept-ranges': 'bytes' }, body: all.subarray(from) });
    }
    const file = /^\/(dist|vue|angular)\//.test(pathname) ? join(built, pathname) : join(KIT, pathname);
    return existsSync(file) ? route.fulfill({ path: file }) : route.fulfill({ status: 404 });
  });
  await page.goto(`http://lecture-kit.test${path}`);
}

const time = (page: Page) => page.locator('video').evaluate((video: HTMLVideoElement) => video.currentTime);
const playTo = (page: Page, seconds: number) =>
  page.locator('video').evaluate((video: HTMLVideoElement, at) => {
    video.currentTime = at;
    video.dispatchEvent(new Event('timeupdate'));
  }, seconds);

test('the transcript, chapters and summary seek the video, and follow it as it plays', async ({ page }) => {
  await openStarter(page);
  const line = page.locator('knowsis-transcript button');
  await expect(line).toHaveCount(4);
  await line.filter({ hasText: 'Press a line' }).click();
  expect(await time(page)).toBe(8);
  await page.locator('knowsis-chapters').getByRole('button', { name: '0:18 Following along' }).click();
  expect(await time(page)).toBe(18);
  await page.locator('knowsis-summary').getByRole('button', { name: 'The components share one file' }).click();
  expect(await time(page)).toBe(0);
  await expect(page.locator('knowsis-summary li', { hasText: 'A player needs three methods' }).getByRole('button')).toHaveCount(0);

  await playTo(page, 20);
  await expect(page.locator('knowsis-transcript [aria-current]')).toHaveText('0:18 The line being spoken is marked as the video plays.');
  await expect(page.locator('knowsis-chapters [aria-current]')).toHaveText('0:18 Following along');
  await playTo(page, 1);
  await expect(page.locator('knowsis-chapters [aria-current]')).toHaveText('0:00 One file');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width);
});

test('a quiz answer shows its explanation, which plays the moment it was taught', async ({ page }) => {
  await openStarter(page);
  const quiz = page.locator('knowsis-quiz');
  const explanation = quiz.getByRole('button', { name: 'Each line seeks the player' });
  await quiz.getByRole('button', { name: 'The page reloads' }).click();
  await expect(quiz.locator('[data-answer=wrong]')).toHaveText('The page reloads');
  await expect(explanation).toBeHidden();
  await quiz.getByRole('button', { name: 'The video plays from that line' }).click();
  await expect(quiz.locator('[data-answer=right]')).toHaveText('The video plays from that line');
  // The pointer is still on it, and the mark shows through the hover style.
  await expect(quiz.locator('[data-answer=right]')).toHaveCSS('background-color', 'rgb(207, 234, 203)');
  await explanation.click();
  expect(await time(page)).toBe(8);
});

test('text from a lecture is shown as text, and a removed component stops following the video', async ({ page }) => {
  await openStarter(page);
  await expect(page.locator('knowsis-transcript button')).toHaveCount(4);
  const marked = await page.evaluate(() => {
    const transcript = document.querySelector('knowsis-transcript')!;
    transcript.lecture = { ...transcript.lecture!, segments: [{ start: 0, end: 5, text: '<img src=x onerror="document.title = 1">' }, { start: 5, end: 9, text: 'two' }] };
    transcript.remove();
    const video = document.querySelector('video')!;
    video.currentTime = 6;
    video.dispatchEvent(new Event('timeupdate'));
    const text = transcript.querySelector('[aria-current]')!.textContent;
    document.body.append(transcript);
    return { removed: text, back: transcript.querySelector('[aria-current]')!.textContent };
  });
  expect(marked).toEqual({ removed: '0:00 <img src=x onerror="document.title = 1">', back: '0:05 two' });
  await expect(page.locator('knowsis-transcript img')).toHaveCount(0);
});

test('a component whose lecture and player were set before the kit loaded shows them', async ({ page }) => {
  await openStarter(page, '/late.html');
  const chapter = page.locator('knowsis-chapters button');
  await expect(chapter).toHaveText('0:05 Early');
  await expect(chapter).toHaveAttribute('aria-current', 'true');
  await chapter.click();
  await expect(page).toHaveTitle('at 5');
});

for (const starter of STARTERS) {
  test(`the ${starter} starter drives a real video.js player`, async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await openStarter(page, `/${starter}/index.html`);
    await expect(page.locator('.video-js .vjs-control-bar')).toBeAttached();
    const current = page.locator('knowsis-transcript [aria-current]');
    await page.locator('knowsis-transcript button', { hasText: 'Press a line' }).click();
    await expect.poll(() => time(page)).toBeGreaterThanOrEqual(8);
    await expect(current).toContainText('Press a line');
    // It plays from there, and the chapter follows the player's own time updates.
    await expect.poll(() => time(page)).toBeGreaterThan(8.2);
    await page.locator('video').evaluate((video: HTMLVideoElement) => (video.currentTime = 31));
    await expect(current).toContainText('Answer a question');
    await expect(page.locator('knowsis-chapters [aria-current]')).toHaveText('0:18 Following along');
    expect(errors).toEqual([]);
  });
}
