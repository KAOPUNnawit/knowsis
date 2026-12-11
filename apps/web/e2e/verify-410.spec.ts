// Scratch spec for verifying #410 (do not merge). Each test asserts the behaviour a person should get; a soft failure is a finding.
import { type Page, type Route, expect, test } from '@playwright/test';
import { CORS, SIGNED_OUT, claudeJson, connect, geminiJson } from './fixtures.ts';

const NS = {
  title: 'NS I tutoring',
  overview: 'ติว NS',
  topics: [
    { start: '00:00:00', end: '00:01:00', title: 'Intro', summary: 'แนะนำ', subtopics: [] },
    { start: '00:01:00', end: '00:02:00', title: 'Reflexes', summary: 'reflex', subtopics: [] },
    { start: '00:02:00', end: '00:03:00', title: 'Tracts', summary: 'tract', subtopics: [] },
  ],
  youtube: { intro: 'ติว NS', chapters: [{ time: '00:00:00', title: 'Intro' }, { time: '00:01:00', title: 'Reflexes' }, { time: '00:02:00', title: 'Tracts' }], hashtags: ['NS'] },
  issues: [],
  summary: [{ text: 'Reflex arcs', time: '00:01:00' }],
  quiz: [{ question: 'Which tract carries pain?', options: ['Spinothalamic', 'Corticospinal', 'DCML', 'Spinocerebellar'], answer: 'A', explanation: 'Spinothalamic.', start: '00:02:00', end: '00:02:30' }],
};
const CVS = { ...NS, title: 'CVS EP.1 สรีรวิทยา' };
const SEGMENTS = [{ start: 0, end: 4, text: 'สวัสดีครับ' }, { start: 60, end: 64, text: 'reflex arc มีห้าส่วน' }, { start: 120, end: 125, text: 'spinothalamic tract ส่ง pain' }];
const DRIVE = 'https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz0123456/view?usp=sharing';
const STOPPED = 'Stopped. The Knowsis App ended the transcription on this computer.';
const RUNNING = { status: 'running', progress: 0.5, message: 'Transcribing 50%', segments: [], title: null, durationSec: null };

interface Fake {
  posts: string[];
  stops: string[];
  polls: Record<string, number>;
}

/** A Companion: `start` may hold a POST; `poll` answers each progress request for a job. */
async function companion(page: Page, poll: (id: string, n: number) => Promise<object>, start?: (route: Route, id: string) => Promise<void>): Promise<Fake> {
  const fake: Fake = { posts: [], stops: [], polls: {} };
  await page.route('http://127.0.0.1:8780/**', async (route) => {
    const url = new URL(route.request().url());
    const method = route.request().method();
    if (url.pathname === '/health') return route.fulfill({ json: { ok: true, name: 'knowsis-companion', version: '0.1.1', runMode: 'Knowsis App' }, headers: CORS });
    if (url.pathname === '/capabilities') return route.fulfill({ json: { gpus: [], auto: 'faster-whisper-cpu', whisperCpp: [], cookieBrowsers: ['chrome', 'edge', 'firefox'] }, headers: CORS });
    if (url.pathname === '/chatgpt') return route.fulfill({ json: SIGNED_OUT, headers: CORS });
    if (url.pathname === '/transcribe' && method === 'POST') {
      const id = `job${fake.posts.length + 1}`;
      fake.posts.push(id);
      if (start) return start(route, id);
      return route.fulfill({ json: { id }, headers: CORS });
    }
    if (url.pathname.endsWith('/stop')) {
      fake.stops.push(url.pathname);
      return route.fulfill({ json: { status: 'running' }, headers: CORS });
    }
    const id = url.pathname.split('/')[2]!;
    fake.polls[id] = (fake.polls[id] ?? 0) + 1;
    return route.fulfill({ json: await poll(id, fake.polls[id]), headers: CORS });
  });
  return fake;
}

const file = { name: 'NS tutoring.mp4', mimeType: 'video/mp4', buffer: Buffer.from('not a real video') };

test('verify-410 A: a double-click on Start for a file, then Stop', async ({ page }) => {
  await connect(page);
  let released = false;
  const release = () => (released = true);
  const fake = await companion(page, async (id) =>
    id === 'job1' && released ? { status: 'done', progress: 1, message: 'Done', segments: SEGMENTS, title: null, durationSec: null } : RUNNING,
  );
  const asked: string[] = [];
  await page.route('https://api.anthropic.com/**', (route) => {
    asked.push(route.request().url());
    return route.fulfill({ json: claudeJson(NS), headers: CORS });
  });

  await page.goto('#/lecture');
  await page.getByLabel('Lecture file', { exact: true }).setInputFiles(file);
  const startFile = page.getByRole('button', { name: 'Start: transcribe on this computer' });
  await startFile.dblclick();
  await expect(page.getByRole('heading', { name: /^Transcribing on this computer/ })).toBeVisible({ timeout: 10_000 });
  await page.waitForTimeout(1500);
  console.log('A: transcriptions started by one double-click:', fake.posts);
  expect.soft(fake.posts, 'one double-click on Start should start one transcription').toEqual(['job1']);
  await expect(startFile).toBeVisible();
  console.log('A: file Start button enabled while transcribing:', await startFile.isEnabled());

  await page.getByRole('button', { name: 'Stop the transcription on this computer' }).click();
  await expect(page.getByRole('status').filter({ hasText: STOPPED })).toBeVisible();
  await page.waitForTimeout(2500);
  console.log('A: stop requests after Stop:', fake.stops, 'polls:', fake.polls);
  expect.soft(fake.stops.sort(), 'Stop should stop every transcription this screen started').toEqual(fake.posts.map((id) => `/transcribe/${id}/stop`).sort());
  const pollsAfterStop = { ...fake.polls };
  await page.waitForTimeout(3000);
  console.log('A: polls 3 s later:', fake.polls, 'was', pollsAfterStop);
  expect.soft(fake.polls, 'no Companion job should be polled after Stop').toEqual(pollsAfterStop);
  console.log('A: Stop control still shown:', await page.getByRole('button', { name: 'Stop the transcription on this computer' }).count(), 'busy heading:', await page.locator('section.sheet h2').allTextContents());

  release();
  await page.waitForTimeout(8000);
  console.log('A: model requests after Stop:', asked.length, 'h1:', await page.getByRole('heading', { level: 1 }).textContent());
  expect.soft(asked, 'after Stop, the screen should not analyse the lecture').toEqual([]);
  expect.soft(await page.getByRole('heading', { level: 1 }).textContent()).not.toBe('NS I tutoring');
});

test('verify-410 B: the stopped line, after another lecture starts', async ({ page }) => {
  await connect(page);
  const fake = await companion(page, async () => ({ ...RUNNING, message: 'Downloading from Google Drive: 50%' }));
  await page.route('https://www.youtube.com/oembed**', (route) => route.fulfill({ json: { title: 'CVS EP.1 Physiology', author_name: 'Academic MDCU82' }, headers: CORS }));
  await page.route('https://www.youtube.com/iframe_api', (route) =>
    route.fulfill({
      contentType: 'text/javascript',
      body: `window.YT = { Player: function (el, opts) {
  el.textContent = 'video ' + opts.videoId;
  this.seekTo = function () {}; this.playVideo = function () {}; this.getDuration = function () { return 1500; }; this.destroy = function () {};
  var self = this; setTimeout(function () { opts.events.onReady({ target: self }); }, 0);
} };
window.onYouTubeIframeAPIReady && window.onYouTubeIframeAPIReady();`,
    }),
  );
  await page.route('https://generativelanguage.googleapis.com/**', (route) => route.fulfill({ json: geminiJson({ segments: [{ start: 0, end: 5, text: 'สวัสดีครับ วันนี้ติว CVS' }] }), headers: CORS }));
  await page.route('https://api.anthropic.com/**', (route) => route.fulfill({ json: claudeJson(CVS), headers: CORS }));

  await page.goto('#/lecture');
  await page.getByLabel(/YouTube link/).fill(DRIVE);
  await page.getByRole('button', { name: 'Start: fetch and transcribe on this computer' }).click();
  await expect(page.getByRole('heading', { name: 'Downloading from Google Drive: 50%' })).toBeVisible({ timeout: 10_000 });
  await page.getByRole('button', { name: 'Stop the transcription on this computer' }).click();
  await expect(page.getByRole('status').filter({ hasText: STOPPED })).toBeVisible();
  await expect.poll(() => fake.stops).toEqual(['/transcribe/job1/stop']);

  // A later Start makes a new Companion job; it does not take up the stopped one.
  await page.getByRole('button', { name: 'Start: fetch and transcribe on this computer' }).click();
  await expect(page.getByRole('heading', { name: 'Downloading from Google Drive: 50%' })).toBeVisible({ timeout: 10_000 });
  await expect(page.getByRole('status').filter({ hasText: STOPPED })).toHaveCount(0);
  await page.waitForTimeout(2500);
  console.log('B: posts', fake.posts, 'polls', fake.polls);
  expect(fake.posts).toEqual(['job1', 'job2']);
  expect(fake.polls.job2).toBeGreaterThan(0);
  await page.getByRole('button', { name: 'Stop the transcription on this computer' }).click();
  await expect(page.getByRole('status').filter({ hasText: STOPPED })).toBeVisible();

  // Then a YouTube lecture, which the Companion has no part in.
  await page.getByLabel(/YouTube link/).fill('https://youtu.be/QYNaUkXtS-E');
  await page.getByRole('button', { name: 'Check link' }).click();
  await expect(page.getByText('CVS EP.1 Physiology · Academic MDCU82')).toBeVisible();
  console.log('B: stopped line after checking a YouTube link:', await page.getByRole('status').filter({ hasText: STOPPED }).count());
  await page.getByRole('button', { name: 'Start: transcribe and analyse' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('CVS EP.1 สรีรวิทยา', { timeout: 30_000 });
  const line = await page.getByRole('status').filter({ hasText: STOPPED }).count();
  console.log('B: stopped line beside the finished YouTube lecture:', line);
  expect.soft(line, 'the line about a stopped transcription should not stay beside another lecture').toBe(0);
});

test('verify-410 C: Stop while the file is still being sent', async ({ page }) => {
  await connect(page);
  let answer!: () => Promise<void>;
  const held = new Promise<void>((r) => (answer = async () => r()));
  let late = 'not answered';
  const fake = await companion(
    page,
    async () => RUNNING,
    async (route, id) => {
      await held;
      // The Companion took the whole file and made the job; its answer reaches a page that gave up.
      late = await route.fulfill({ json: { id }, headers: CORS }).then(() => 'answered', (e: Error) => `could not answer: ${e.message.split('\n')[0]}`);
    },
  );
  await page.route('https://api.anthropic.com/**', (route) => route.fulfill({ json: claudeJson(NS), headers: CORS }));

  await page.goto('#/lecture');
  await page.getByLabel('Lecture file', { exact: true }).setInputFiles(file);
  await page.getByRole('button', { name: 'Start: transcribe on this computer' }).click();
  await expect(page.getByRole('heading', { name: 'Sending the file to the Companion…' })).toBeVisible();
  await expect.poll(() => fake.posts).toEqual(['job1']);
  await page.getByRole('button', { name: 'Stop the transcription on this computer' }).click();
  await expect(page.getByRole('status').filter({ hasText: STOPPED })).toBeVisible();
  await answer();
  await page.waitForTimeout(4000);
  console.log('C: the POST answer:', late, '; stop requests:', fake.stops, '; polls:', fake.polls);
  expect.soft(fake.stops, 'a job the Companion made for this Start should be asked to stop').toEqual(['/transcribe/job1/stop']);
});

test('verify-410 D: once the transcript is back, the lecture Job has Pause and Stop', async ({ page }) => {
  await connect(page);
  await companion(page, async (_id, n) => (n > 1 ? { status: 'done', progress: 1, message: 'Done', segments: SEGMENTS, title: null, durationSec: null } : RUNNING));
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  await page.route('https://api.anthropic.com/**', async (route) => {
    await gate;
    return route.fulfill({ json: claudeJson(NS), headers: CORS });
  });
  await page.goto('#/lecture');
  await page.getByLabel('Lecture file', { exact: true }).setInputFiles(file);
  await page.getByRole('button', { name: 'Start: transcribe on this computer' }).click();
  await expect(page.getByRole('button', { name: /^Pause / })).toBeVisible({ timeout: 15_000 });
  const names = await page.getByRole('button', { name: /^(Pause|Stop) / }).evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')));
  console.log('D: run controls during the analysis:', names);
  expect.soft(names).not.toContain('Stop the transcription on this computer');
  expect.soft(names.filter((n) => n?.startsWith('Pause '))).toHaveLength(1);
  expect.soft(names.filter((n) => n?.startsWith('Stop '))).toHaveLength(1);
  await expect(page.getByRole('status').filter({ hasText: STOPPED })).toHaveCount(0);
  release();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('NS I tutoring', { timeout: 20_000 });
});
