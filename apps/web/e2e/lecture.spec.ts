import { readFileSync } from 'node:fs';
import { type Page, expect, test } from '@playwright/test';
import { CORS, claudeJson, connect, geminiJson } from './fixtures.ts';

const ANALYSIS = {
  title: 'CVS EP.1 สรีรวิทยา',
  overview: 'ติว excitability ของ cardiac muscle และผลของ electrolyte',
  topics: [
    { start: '00:00:00', end: '00:10:00', title: 'Intro', summary: 'แนะนำ', subtopics: [] },
    { start: '00:10:00', end: '00:20:00', title: 'Electrolytes', summary: 'K และ Ca', subtopics: [] },
    { start: '00:20:00', end: '00:25:00', title: 'ECG', summary: 'QT', subtopics: [] },
  ],
  youtube: { intro: 'ติว CVS: excitability <ของ> cardiac muscle', chapters: [{ time: '00:00:00', title: 'Intro' }, { time: '00:10:00', title: 'Electrolytes' }, { time: '00:20:00', title: 'ECG' }], hashtags: ['CVS', 'MDCU82'] },
  issues: [{ time: '00:15:05', type: 'factual_error', severity: 'medium', quote: 'hypercalcemia ก็จะ block excitability', problem: 'Ca ไม่ได้ทำแบบ K', correction: 'Ca²⁺ ทำให้ threshold potential สูงขึ้น excitability จึงลดลง' }],
  summary: [{ text: 'Ca²⁺ raises the threshold potential', time: '00:15:05' }],
  quiz: [{ question: 'Which change raises the threshold potential?', options: ['Hyperkalemia', 'Hypercalcemia', 'Hypokalemia', 'Hyponatremia'], answer: 'B', explanation: 'Calcium raises the threshold.', start: '00:15:05', end: '00:16:00' }],
};

async function fakeYouTube(page: Page, oembed: { status: number; json?: unknown }) {
  await page.route('https://www.youtube.com/oembed**', (route) => route.fulfill({ status: oembed.status, json: oembed.json ?? {}, headers: CORS }));
  await page.route('https://www.youtube.com/iframe_api', (route) =>
    route.fulfill({
      contentType: 'text/javascript',
      body: `window.__seeks = [];
window.YT = { Player: function (el, opts) {
  el.textContent = 'video ' + opts.videoId;
  this.seekTo = function (s) { window.__seeks.push(s); };
  this.playVideo = function () {};
  this.getDuration = function () { return 1500; };
  this.destroy = function () {};
  var self = this; setTimeout(function () { opts.events.onReady({ target: self }); }, 0);
} };
window.onYouTubeIframeAPIReady && window.onYouTubeIframeAPIReady();`,
    }),
  );
}

test('turns a YouTube lecture into a transcript, chapters, quiz and flags that seek the player', async ({ page }) => {
  await connect(page);
  await fakeYouTube(page, { status: 200, json: { title: 'CVS EP.1 Physiology', author_name: 'Academic MDCU82' } });
  const windows: string[] = [];
  await page.route('https://generativelanguage.googleapis.com/**', async (route) => {
    const raw = route.request().postData() ?? '';
    const start = /"startOffset":"(\d+)s"/.exec(raw)?.[1] ?? '0';
    windows.push(start);
    const segments = start === '0'
      ? [{ start: 0, end: 5, text: 'สวัสดีครับ วันนี้ติว CVS' }, { start: 600, end: 610, text: 'ต่อไปดู electrolyte แต่ละตัว' }]
      : [{ start: 5, end: 12, text: 'hypercalcemia ก็จะ block excitability เหมือน hyperkalemia' }, { start: 300, end: 305, text: 'hypocalcemia ทำให้ QT ยาวขึ้น' }];
    await route.fulfill({ json: geminiJson({ segments }), headers: CORS });
  });
  await page.route('https://api.anthropic.com/**', (route) => route.fulfill({ json: claudeJson(ANALYSIS), headers: CORS }));

  await page.goto('#/lecture');
  await page.getByLabel('YouTube link').fill('https://youtu.be/QYNaUkXtS-E');
  await page.getByRole('button', { name: 'Check link' }).click();
  await expect(page.getByText('CVS EP.1 Physiology · Academic MDCU82')).toBeVisible();
  await page.getByRole('button', { name: 'Start: transcribe and analyse' }).click();

  await expect(page.getByRole('heading', { level: 1 })).toHaveText('CVS EP.1 สรีรวิทยา', { timeout: 30_000 });
  expect(windows).toEqual(['0', '900']);
  await expect(page.locator('.chapters li')).toHaveCount(3);
  await expect(page.locator('.tx-line')).toHaveCount(4);

  await page.getByRole('button', { name: 'Play from 15:05' }).click();
  await page.locator('.chapters').getByRole('button', { name: '20:00' }).click();
  await page.getByRole('button', { name: 'B Hypercalcemia' }).click();
  await expect(page.getByText('Calcium raises the threshold.').first()).toBeVisible();
  await page.locator('.q ~ p').getByRole('button', { name: '15:05' }).click();
  expect(await page.evaluate(() => (window as unknown as { __seeks: number[] }).__seeks)).toEqual([905, 1200, 905]);

  const flagged = page.locator('.tx-line.flagged');
  await expect(flagged).toContainText('Factual error');
  await flagged.getByRole('button', { name: 'Approve and pin' }).click();
  await expect(flagged).toContainText('Pinned to the description');

  await page.getByRole('button', { name: 'YouTube description' }).click();
  const text = await page.locator('#yt-text').inputValue();
  expect(text).toContain('15:05 Ca²⁺ ทำให้ threshold potential สูงขึ้น');
  expect(text).toMatch(/^0:00 Intro$/m);
  expect(text).not.toMatch(/[<>]/);

  const captions = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download captions' }).click();
  expect(readFileSync((await (await captions).path())!, 'utf8')).toContain('00:15:05.000 --> 00:15:12.000\nhypercalcemia');

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});

test('explains that a private video needs the file or the Companion', async ({ page }) => {
  await connect(page);
  await fakeYouTube(page, { status: 401 });
  await page.goto('#/lecture');
  await page.getByLabel('YouTube link').fill('https://www.youtube.com/watch?v=QYNaUkXtS-E');
  await page.getByRole('button', { name: 'Check link' }).click();
  await expect(page.getByRole('alert')).toContainText('This video is private');
  await expect(page.getByRole('alert')).toContainText('Companion');

  await page.getByLabel('YouTube link').fill('https://drive.google.com/file/d/1abcdefghijklmnopqrstuvwxyz/view');
  await page.getByRole('button', { name: 'Check link' }).click();
  await expect(page.getByRole('alert')).toContainText('upload the video file, or use Synapse Local');
});
