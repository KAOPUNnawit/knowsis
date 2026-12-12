import { expect } from '@playwright/test';
import { CORS, SIGNED_OUT, claudeJson, connect, openMenu, test } from './fixtures.ts';

const ANALYSIS = {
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

test('shows Knowsis Web when no Companion answers', async ({ page }) => {
  await page.route('http://127.0.0.1:8780/**', (route) => route.abort('connectionrefused'));
  let probes = 0;
  page.on('request', (r) => r.url().endsWith(':8780/health') && probes++);
  await page.goto('#/library');
  await openMenu(page);
  await expect(page.getByText('Knowsis Web')).toBeVisible();
  // Each probe with no Companion logs an error in the console, so other screens do not probe again.
  for (const screen of ['Peer Tutoring Studio', 'Handout ProMax™', 'Playground', 'Case presentation', 'Examples']) {
    const nav = page.getByRole('navigation', { name: 'Main' });
    const link = nav.getByRole('link', { name: screen });
    await openMenu(page);
    // Playground, Case presentation and Examples sit in the Miscellaneous group, which a person opens first.
    if (!(await link.isVisible())) await nav.getByText('Miscellaneous', { exact: true }).click();
    await link.click();
    // On a phone the menu folds once the screen opens, so the current link is read from the page, not by its role.
    await expect(page.locator('#side-menu nav a[aria-current="page"]')).toHaveText(new RegExp(`^${screen}(\\s*Preview)?$`));
  }
  expect(probes).toBe(1);
});

test('the Library opens on the Jobs in this browser, with no sample courses', async ({ page }) => {
  await page.goto('#/library');
  await expect(page.getByRole('heading')).toHaveText(['Library', 'Your Jobs']);
  await expect(page.getByRole('main')).not.toContainText(/preview|Phase/i);
});

test('switches to the Knowsis App and transcribes a lecture file on this computer', async ({ page }) => {
  await connect(page);
  let polls = 0;
  await page.route('http://127.0.0.1:8780/**', async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === '/health') return route.fulfill({ json: { ok: true, name: 'knowsis-companion', version: '0.1.0', runMode: 'Knowsis App' }, headers: CORS });
    if (url.pathname === '/capabilities') return route.fulfill({ json: { gpus: ['AMD Radeon RX 9070 XT'], auto: 'whisper.cpp-vulkan', whisperCpp: ['vulkan'] }, headers: CORS });
    if (url.pathname === '/chatgpt') return route.fulfill({ json: SIGNED_OUT, headers: CORS });
    if (url.pathname === '/transcribe' && route.request().method() === 'POST') return route.fulfill({ json: { id: 'job1' }, headers: CORS });
    polls++;
    return route.fulfill({
      json: polls < 2
        ? { status: 'running', progress: 0.4, message: 'Transcribing 40%', segments: [] }
        : { status: 'done', progress: 1, message: 'Done', segments: [{ start: 0, end: 4, text: 'สวัสดีครับ' }, { start: 60, end: 64, text: 'reflex arc มีห้าส่วน' }, { start: 120, end: 125, text: 'spinothalamic tract ส่ง pain' }] },
      headers: CORS,
    });
  });
  await page.route('https://api.anthropic.com/**', (route) => route.fulfill({ json: claudeJson(ANALYSIS), headers: CORS }));

  await page.goto('#/lecture');
  await openMenu(page);
  await expect(page.getByText('Knowsis™ App · Companion 0.1.0')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByText(/runs Whisper with whisper.cpp-vulkan/)).toBeVisible();
  await page.getByLabel('Lecture file', { exact: true }).setInputFiles({ name: 'NS tutoring.mp4', mimeType: 'video/mp4', buffer: Buffer.from('not a real video') });
  await page.getByRole('button', { name: 'Start: transcribe on this computer' }).click();

  await expect(page.getByRole('heading', { level: 1 })).toHaveText('NS I tutoring', { timeout: 20_000 });
  await expect(page.getByText('transcribed on this computer by the Companion')).toBeVisible();
  await expect(page.locator('.tx-line')).toHaveCount(3);
  await expect(page.locator('.chapters li')).toHaveCount(3);
  expect(polls).toBeGreaterThanOrEqual(2);
});

// The browsers a Companion names today (BROWSERS in companion/src/knowsis_companion/sources.py).
const BROWSERS = ['brave', 'chrome', 'chromium', 'edge', 'firefox', 'opera', 'safari', 'vivaldi', 'whale'];
const DRIVE = 'https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz0123456/view?usp=sharing';

/** A Companion that can fetch links: `start` answers the POST, `poll` answers each progress request (1-based) for a job. */
async function fakeCompanion(page: import('@playwright/test').Page, start: (body: string) => object | { status: number; detail: string }, poll: (n: number, job: string) => Promise<object>) {
  const posted: string[] = [];
  let polls = 0;
  await page.route('http://127.0.0.1:8780/**', async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === '/health') return route.fulfill({ json: { ok: true, name: 'knowsis-companion', version: '0.1.0', runMode: 'Knowsis App' }, headers: CORS });
    if (url.pathname === '/capabilities') return route.fulfill({ json: { gpus: [], auto: 'faster-whisper-cpu', whisperCpp: [], cookieBrowsers: BROWSERS }, headers: CORS });
    if (url.pathname === '/chatgpt') return route.fulfill({ json: SIGNED_OUT, headers: CORS });
    if (url.pathname === '/transcribe' && route.request().method() === 'POST') {
      const body = route.request().postData() ?? '';
      posted.push(body);
      const answer = start(body);
      return 'status' in answer ? route.fulfill({ status: answer.status, json: { detail: answer.detail }, headers: CORS }) : route.fulfill({ json: answer, headers: CORS });
    }
    return route.fulfill({ json: await poll(++polls, url.pathname.split('/')[2]!), headers: CORS });
  });
  await page.route('https://api.anthropic.com/**', (route) => route.fulfill({ json: claudeJson(ANALYSIS), headers: CORS }));
  return posted;
}

/** Answers the Studio's Stop as the Companion does, and keeps which jobs it was sent for. Registered last, so it answers first. */
async function stopsAt(page: import('@playwright/test').Page) {
  const stops: string[] = [];
  await page.route('http://127.0.0.1:8780/transcribe/*/stop', (route) => {
    stops.push(new URL(route.request().url()).pathname.split('/')[2]!);
    return route.fulfill({ json: { status: 'running' }, headers: CORS });
  });
  return stops;
}

const RUNNING = { status: 'running', progress: 0.5, message: 'Downloading from Google Drive: 50%', segments: [], title: null, durationSec: null };
const STOPPED_THERE = { status: 'stopped', progress: 0.5, message: 'Stopped by you.', segments: [], title: null, durationSec: null };
const STOPPED_HERE = 'Stopped. The Knowsis App ended the transcription on this computer.';
const LECTURE_FILE = { name: 'NS tutoring.mp4', mimeType: 'video/mp4', buffer: Buffer.from('not a real video') };

test('fetches a Google Drive link through the Companion, shows its progress, then analyses the transcript', async ({ page }) => {
  await connect(page);
  let release!: () => void;
  const gate = new Promise<void>((done) => (release = done));
  const posted = await fakeCompanion(page, () => ({ id: 'job1' }), async (n) => {
    if (n === 1) return { status: 'running', progress: 0.5, message: 'Downloading from Google Drive: 50%', segments: [], title: null, durationSec: null };
    await gate;
    return {
      status: 'done', progress: 1, message: 'Done', title: 'NS EP.10', durationSec: 180,
      segments: [{ start: 0, end: 4, text: 'สวัสดีครับ' }, { start: 60, end: 64, text: 'reflex arc มีห้าส่วน' }, { start: 120, end: 125, text: 'spinothalamic tract ส่ง pain' }],
    };
  });
  const asked: string[] = [];
  await page.route('https://api.anthropic.com/**', (route) => {
    asked.push(route.request().postData() ?? '');
    return route.fulfill({ json: claudeJson(ANALYSIS), headers: CORS });
  });

  await page.goto('#/lecture');
  await expect(page.getByLabel('YouTube link')).toBeVisible();
  await page.getByLabel('YouTube link').fill(DRIVE);
  await page.getByRole('button', { name: 'Start: fetch and transcribe on this computer' }).click();

  await expect(page.getByRole('heading', { name: 'Downloading from Google Drive: 50%' })).toBeVisible({ timeout: 10_000 });
  // Half of the transcription, the first of the lecture's two Stages.
  await expect(page.locator('.bar i')).toHaveAttribute('style', /width: 25%/);
  release();

  await expect(page.getByRole('heading', { level: 1 })).toHaveText('NS I tutoring', { timeout: 20_000 });
  await expect(page.getByText('NS EP.10 · 3:00 · transcribed on this computer by the Companion')).toBeVisible();
  expect(asked.join()).toContain('File: NS EP.10\\n');
  await expect(page.locator('.tx-line')).toHaveCount(3);
  await expect(page.locator('.chapters li')).toHaveCount(3);
  expect(posted).toHaveLength(1);
  expect(posted[0]).toContain(DRIVE);
  expect(posted[0]).not.toContain('name="browser"');
});

test('Stop ends a fetch and transcription at the Knowsis App too, says it is stopping until the App has, then says so', async ({ page }) => {
  await connect(page);
  let ended = false;
  await fakeCompanion(page, () => ({ id: 'job1' }), async () => (ended ? STOPPED_THERE : RUNNING));
  const stops = await stopsAt(page);

  await page.goto('#/lecture');
  await page.getByLabel('YouTube link').fill(DRIVE);
  await page.getByRole('button', { name: 'Start: fetch and transcribe on this computer' }).click();
  await expect(page.getByRole('heading', { name: 'Downloading from Google Drive: 50%' })).toBeVisible({ timeout: 10_000 });
  // The Companion keeps no part of a transcription, so it offers Stop alone.
  await expect(page.getByRole('button', { name: 'Pause the transcription on this computer' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Stop the transcription on this computer' }).click();

  // The Knowsis App ends it at the end of its current step: until it says it has, the screen says it is stopping.
  await expect(page.getByRole('heading', { name: 'Stopping…' })).toBeVisible();
  await expect(page.getByText('The Knowsis App ends the transcription at the end of its current step, which can take a few minutes on this computer.')).toBeVisible();
  await expect.poll(() => stops).toEqual(['job1']);
  await expect(page.getByRole('button', { name: 'Stop the transcription on this computer' })).toHaveCount(0);
  await page.waitForTimeout(2_500);
  await expect(page.getByRole('heading', { name: 'Stopping…' })).toBeVisible();
  await expect(page.getByText(STOPPED_HERE)).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Start: fetch and transcribe on this computer' })).toBeDisabled();

  ended = true;
  await expect(page.getByRole('status').filter({ hasText: STOPPED_HERE })).toBeVisible();
  await expect(page.getByRole('heading', { name: /^(Downloading|Stopping)/ })).toHaveCount(0);
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Start: fetch and transcribe on this computer' })).toBeEnabled();
});

const CANNOT_STOP =
  'Stopped on this screen only: this Knowsis App cannot stop a transcription it has started. It goes on transcribing on this computer to the end, unless you close the Knowsis App; nothing from it is analysed. Knowsis App 0.1.2 and later can stop one: download the newest for Windows.';

test('with a Knowsis App that cannot stop, Stop says so at once, frees Start and analyses nothing', async ({ page }) => {
  await connect(page);
  const polled: string[] = [];
  await fakeCompanion(page, () => ({ id: 'job1' }), async (_, job) => {
    polled.push(job);
    return RUNNING;
  });
  // Knowsis App 0.1.1 has no stop route: FastAPI answers 404 in its own words, and the App transcribes on to the end.
  const stops: string[] = [];
  await page.route('http://127.0.0.1:8780/transcribe/*/stop', (route) => {
    stops.push(new URL(route.request().url()).pathname.split('/')[2]!);
    return route.fulfill({ status: 404, json: { detail: 'Not Found' }, headers: CORS });
  });
  const asked: string[] = [];
  await page.route('https://api.anthropic.com/**', (route) => {
    asked.push(route.request().url());
    return route.fulfill({ json: claudeJson(ANALYSIS), headers: CORS });
  });

  await page.goto('#/lecture');
  await page.getByLabel('YouTube link').fill(DRIVE);
  await page.getByRole('button', { name: 'Start: fetch and transcribe on this computer' }).click();
  await expect(page.getByRole('heading', { name: 'Downloading from Google Drive: 50%' })).toBeVisible({ timeout: 10_000 });
  await page.getByRole('button', { name: 'Stop the transcription on this computer' }).click();

  // At once, while the App still says it is running: not "Stopping…" until the App's transcription ends minutes later.
  const told = page.getByRole('status').filter({ hasText: 'cannot stop a transcription' });
  await expect(told).toHaveText(CANNOT_STOP, { timeout: 3_000 });
  await expect(told.getByRole('link', { name: 'download the newest for Windows' })).toHaveAttribute('href', 'https://github.com/kaopunnawit/knowsis/releases/latest/download/KnowsisApp.exe');
  expect(stops).toEqual(['job1']);
  await expect(page.getByText(STOPPED_HERE)).toHaveCount(0);
  await expect(page.getByRole('heading', { name: /^(Downloading|Stopping)/ })).toHaveCount(0);
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Start: fetch and transcribe on this computer' })).toBeEnabled();
  const polls = polled.length;
  await page.waitForTimeout(3_000);
  expect(polled).toHaveLength(polls);
  expect(asked).toEqual([]);
  await expect(page.locator('.tx-line')).toHaveCount(0);
});

test('a lecture file is transcribed once however often Start is pressed, and after Stop nothing is polled or analysed', async ({ page }) => {
  await connect(page);
  const polled: string[] = [];
  let stopped: string[] = [];
  const posted: string[] = await fakeCompanion(page, () => ({ id: `job${posted.length}` }), async (_, job) => {
    polled.push(job);
    if (stopped.includes(job)) return STOPPED_THERE;
    // A transcription nobody stopped ends, and its lecture would be analysed.
    if (polled.filter((p) => p === job).length > 5) return { status: 'done', progress: 1, message: 'Done', segments: [{ start: 0, end: 4, text: 'สวัสดีครับ' }], title: null, durationSec: null };
    return { ...RUNNING, message: 'Transcribing 50%' };
  });
  stopped = await stopsAt(page);
  const asked: string[] = [];
  await page.route('https://api.anthropic.com/**', (route) => {
    asked.push(route.request().url());
    return route.fulfill({ json: claudeJson(ANALYSIS), headers: CORS });
  });

  await page.goto('#/lecture');
  await page.getByLabel('Lecture file', { exact: true }).setInputFiles(LECTURE_FILE);
  await page.getByRole('button', { name: 'Start: transcribe on this computer' }).dblclick();
  await expect(page.getByRole('heading', { name: 'Transcribing on this computer: Transcribing 50%' })).toBeVisible({ timeout: 10_000 });
  await expect(page.getByRole('button', { name: 'Start: transcribe on this computer' })).toBeDisabled();
  await page.getByRole('button', { name: 'Stop the transcription on this computer' }).click();
  await expect.poll(() => stopped).toEqual(['job1']);

  await expect(page.getByRole('status').filter({ hasText: STOPPED_HERE })).toBeVisible({ timeout: 10_000 });
  expect(posted).toHaveLength(1);
  const polls = polled.length;
  await page.waitForTimeout(7_000);
  expect(polled).toHaveLength(polls);
  expect(asked).toEqual([]);
  await expect(page.getByRole('heading', { name: /Transcribing/ })).toHaveCount(0);
  await expect(page.locator('.tx-line')).toHaveCount(0);
});

test('Stop while the file is still being sent reaches the Knowsis App by the name the Studio gave the transcription', async ({ page }) => {
  await connect(page);
  let stopped: string[] = [];
  await fakeCompanion(page, () => ({ id: 'never answered' }), async (_, job) => (stopped.includes(job) ? STOPPED_THERE : RUNNING));
  let sent = '';
  // Registered after the fake, so it answers the upload first: the upload is still on the way, so no id has come back.
  await page.route('http://127.0.0.1:8780/transcribe', (route) => void (sent = route.request().postData() ?? ''));
  stopped = await stopsAt(page);

  await page.goto('#/lecture');
  await page.getByLabel('Lecture file', { exact: true }).setInputFiles(LECTURE_FILE);
  await page.getByRole('button', { name: 'Start: transcribe on this computer' }).click();
  await expect(page.getByRole('heading', { name: 'Sending the file to the Companion…' })).toBeVisible();
  await expect.poll(() => sent).toContain('name="file"');
  await page.getByRole('button', { name: 'Stop the transcription on this computer' }).click();

  const named = /name="id"\r\n\r\n([^\r\n]+)/.exec(sent)?.[1];
  expect(named).toMatch(/^[0-9a-f-]{36}$/);
  await expect.poll(() => stopped).toEqual([named]);
  await expect(page.getByRole('status').filter({ hasText: STOPPED_HERE })).toBeVisible({ timeout: 10_000 });
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('the Stopped line goes once the screen moves on to another lecture', async ({ page }) => {
  await connect(page);
  let stopped: string[] = [];
  await fakeCompanion(page, () => ({ id: 'job1' }), async (_, job) => (stopped.includes(job) ? STOPPED_THERE : RUNNING));
  stopped = await stopsAt(page);
  await page.route('https://www.youtube.com/oembed**', (route) => route.fulfill({ json: { title: 'CVS EP.1 Physiology', author_name: 'Academic MDCU82' }, headers: CORS }));
  await page.route('https://www.youtube.com/iframe_api', (route) =>
    route.fulfill({
      contentType: 'text/javascript',
      body: `window.YT = { Player: function (el, opts) { this.getDuration = function () { return 1500; }; this.destroy = function () {};
  var self = this; setTimeout(function () { opts.events.onReady({ target: self }); }, 0); } };
window.onYouTubeIframeAPIReady && window.onYouTubeIframeAPIReady();`,
    }),
  );

  await page.goto('#/lecture');
  await page.getByLabel('YouTube link').fill(DRIVE);
  await page.getByRole('button', { name: 'Start: fetch and transcribe on this computer' }).click();
  await expect(page.getByRole('heading', { name: 'Downloading from Google Drive: 50%' })).toBeVisible({ timeout: 10_000 });
  await page.getByRole('button', { name: 'Stop the transcription on this computer' }).click();
  await expect.poll(() => stopped).toEqual(['job1']);
  await expect(page.getByRole('status').filter({ hasText: STOPPED_HERE })).toBeVisible({ timeout: 10_000 });

  await page.getByLabel('YouTube link').fill('https://youtu.be/QYNaUkXtS-E');
  await page.getByRole('button', { name: 'Check link' }).click();
  await expect(page.getByText('CVS EP.1 Physiology · Academic MDCU82')).toBeVisible();
  await expect(page.getByText(STOPPED_HERE)).toHaveCount(0);
});

/** Leaves the Lecture screen for the Library, or comes back, in the same tab: no reload. */
const go = (page: import('@playwright/test').Page, hash: string) => page.evaluate((to) => void (location.hash = to), hash);

test('a link being fetched keeps its progress and Stop after the person leaves the Lecture screen and comes back, and no second one starts (#434)', async ({ page }) => {
  await connect(page);
  let ended = false;
  const posted = await fakeCompanion(page, () => ({ id: 'job1' }), async () => (ended ? STOPPED_THERE : RUNNING));
  const stops = await stopsAt(page);

  await page.goto('#/lecture');
  await page.getByLabel('YouTube link').fill(DRIVE);
  await page.getByRole('button', { name: 'Start: fetch and transcribe on this computer' }).click();
  await expect(page.getByRole('heading', { name: 'Downloading from Google Drive: 50%' })).toBeVisible({ timeout: 10_000 });
  await go(page, '#/library');
  await expect(page.getByRole('heading', { name: 'Library', level: 1 })).toBeVisible();
  await go(page, '#/lecture');

  await expect(page.getByRole('heading', { name: 'Downloading from Google Drive: 50%' })).toBeVisible();
  await expect(page.locator('.bar i')).toHaveAttribute('style', /width: 25%/);
  await page.getByLabel('YouTube link').fill(DRIVE);
  await expect(page.getByRole('button', { name: 'Start: fetch and transcribe on this computer' })).toBeDisabled();
  await page.getByRole('button', { name: 'Stop the transcription on this computer' }).click();
  await expect(page.getByRole('heading', { name: 'Stopping…' })).toBeVisible();
  await expect.poll(() => stops).toEqual(['job1']);
  ended = true;
  await expect(page.getByRole('status').filter({ hasText: STOPPED_HERE })).toBeVisible();
  expect(posted).toHaveLength(1);
});

test('a transcript that comes back while the person is away from the Lecture screen is analysed only once they are back on it (#434)', async ({ page }) => {
  await connect(page);
  let done = false;
  let told = false;
  await fakeCompanion(page, () => ({ id: 'job1' }), async () => {
    if (!done) return RUNNING;
    told = true;
    return {
      status: 'done', progress: 1, message: 'Done', title: 'NS EP.10', durationSec: 180,
      segments: [{ start: 0, end: 4, text: 'สวัสดีครับ' }, { start: 60, end: 64, text: 'reflex arc มีห้าส่วน' }, { start: 120, end: 125, text: 'spinothalamic tract ส่ง pain' }],
    };
  });
  const asked: string[] = [];
  await page.route('https://api.anthropic.com/**', (route) => {
    asked.push(route.request().url());
    return route.fulfill({ json: claudeJson(ANALYSIS), headers: CORS });
  });

  await page.goto('#/lecture');
  await page.getByLabel('YouTube link').fill(DRIVE);
  await page.getByRole('button', { name: 'Start: fetch and transcribe on this computer' }).click();
  await expect(page.getByRole('heading', { name: 'Downloading from Google Drive: 50%' })).toBeVisible({ timeout: 10_000 });
  await go(page, '#/library');
  await expect(page.getByRole('heading', { name: 'Library', level: 1 })).toBeVisible();
  done = true;
  await expect.poll(() => told).toBe(true);
  await page.waitForTimeout(2_000);
  expect(asked).toEqual([]);

  await go(page, '#/lecture');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('NS I tutoring', { timeout: 20_000 });
  await expect(page.getByText('NS EP.10 · 3:00 · transcribed on this computer by the Companion')).toBeVisible();
  expect(asked.length).toBeGreaterThan(0);
});

test('shows the Companion’s plain message as it is when a link cannot be read', async ({ page }) => {
  await connect(page);
  const PRIVATE = 'That video is private. If your own account can watch it, choose the browser you are signed in with and try again.';
  const NOT_A_FILE = 'That Google Drive link is not a single file. Open the video in Drive and copy its share link.';
  const posted = await fakeCompanion(
    page,
    (body) => (body.includes('/drive/folders/') ? { status: 400, detail: NOT_A_FILE } : { id: 'job1' }),
    async () => ({ status: 'error', progress: 0.05, message: PRIVATE, segments: [], title: null, durationSec: null }),
  );

  await page.goto('#/lecture');
  await page.getByLabel('YouTube link').fill(DRIVE);
  await page.getByRole('button', { name: 'Check link' }).click();
  await expect(page.getByRole('alert')).toHaveText('Gemini reads only public YouTube links. To fetch this link, press “Start: fetch and transcribe on this computer”.');

  await page.getByLabel('YouTube link').fill('https://www.youtube.com/watch?v=QYNaUkXtS-E');
  await page.getByLabel('Sign-in to use').selectOption('firefox');
  await page.getByRole('button', { name: 'Start: fetch and transcribe on this computer' }).click();
  await expect(page.getByRole('alert')).toHaveText(PRIVATE, { timeout: 10_000 });
  expect(posted[0]).toContain('name="browser"');
  expect(posted[0]).toContain('firefox');

  await page.getByLabel('YouTube link').fill('https://drive.google.com/drive/folders/1AbCdEfGhIjKlMnOpQrStUvWxYz0123456');
  await page.getByLabel('Sign-in to use').selectOption('');
  await page.getByRole('button', { name: 'Start: fetch and transcribe on this computer' }).click();
  await expect(page.getByRole('alert')).toHaveText(NOT_A_FILE);
  await expect(page.locator('.tx-line')).toHaveCount(0);
});

test('offers Chrome, Firefox and Safari first, and the Companion’s other browsers behind “Other browsers…” (#401)', async ({ page }) => {
  await connect(page);
  const STOPPED = 'That video is private. If your own account can watch it, choose the browser you are signed in with and try again.';
  const posted = await fakeCompanion(
    page,
    () => ({ id: 'job1' }),
    async () => ({ status: 'error', progress: 0.05, message: STOPPED, segments: [], title: null, durationSec: null }),
  );
  const use = (...names: string[]) => names.map((name) => `Use my ${name} sign-in`);

  await page.goto('#/lecture');
  await page.getByLabel('YouTube link').fill('https://www.youtube.com/watch?v=QYNaUkXtS-E');
  const first = page.getByLabel('Sign-in to use');
  // By its exact name: a label's text takes in its select's options, so getByLabel would also find the first list by its “Other browsers…” option.
  const others = page.getByRole('combobox', { name: 'Other browsers', exact: true });
  const start = page.getByRole('button', { name: 'Start: fetch and transcribe on this computer' });
  await expect(first.locator('option')).toHaveText(['None: the link is public', ...use('Chrome', 'Firefox', 'Safari'), 'Other browsers…']);
  await expect(others).toHaveCount(0);
  await expect(start).toBeEnabled();

  // The second list holds the rest. Until one is chosen there the fetch waits: it must not start as if the link were public.
  await first.selectOption({ label: 'Other browsers…' });
  await expect(others.locator('option:not([disabled])')).toHaveText(use('Brave', 'Chromium', 'Edge', 'Opera', 'Vivaldi', 'Whale'));
  await expect(start).toBeDisabled();
  await expect(page.getByText('Choose the browser you are signed in with. Start waits until you do.')).toBeVisible();
  await others.selectOption('edge');
  await expect(start).toBeEnabled();

  // Going back to one of the three hides the second list and forgets its choice.
  await first.selectOption('chrome');
  await expect(others).toHaveCount(0);
  await first.selectOption({ label: 'Other browsers…' });
  await expect(others).toHaveValue('');
  await expect(start).toBeDisabled();

  await others.selectOption('vivaldi');
  await start.click();
  await expect(page.getByRole('alert')).toHaveText(STOPPED, { timeout: 10_000 });
  expect(posted[0]).toMatch(/name="browser"\r\n\r\nvivaldi\r\n/);
});

test('the line that says how a Stop ended is still there when the person comes back to a screen that opens a saved lecture (#434)', async ({ page }) => {
  await connect(page);
  const DONE = {
    status: 'done', progress: 1, message: 'Done', title: 'NS EP.10', durationSec: 180,
    segments: [{ start: 0, end: 4, text: 'สวัสดีครับ' }, { start: 60, end: 64, text: 'reflex arc มีห้าส่วน' }, { start: 120, end: 125, text: 'spinothalamic tract ส่ง pain' }],
  };
  let answer: object = DONE;
  let told = false;
  let jobs = 0;
  await fakeCompanion(page, () => ({ id: `job${++jobs}` }), async () => {
    told ||= answer === STOPPED_THERE;
    return answer;
  });
  await stopsAt(page);

  // A lecture the person made earlier, which the Lecture screen opens whenever it is shown.
  await page.goto('#/lecture');
  await page.getByLabel('YouTube link').fill(DRIVE);
  await page.getByRole('button', { name: 'Start: fetch and transcribe on this computer' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('NS I tutoring', { timeout: 20_000 });
  await expect(page.locator('.chapters li')).toHaveCount(3);

  answer = RUNNING;
  await page.getByRole('button', { name: 'New lecture' }).click();
  await page.getByLabel('YouTube link').fill(DRIVE);
  await page.getByRole('button', { name: 'Start: fetch and transcribe on this computer' }).click();
  await expect(page.getByRole('heading', { name: 'Downloading from Google Drive: 50%' })).toBeVisible({ timeout: 10_000 });
  await page.getByRole('button', { name: 'Stop the transcription on this computer' }).click();
  await expect(page.getByRole('heading', { name: 'Stopping…' })).toBeVisible();
  await go(page, '#/library');
  await expect(page.getByRole('heading', { name: 'Library', level: 1 })).toBeVisible();
  answer = STOPPED_THERE;
  await expect.poll(() => told).toBe(true);

  await go(page, '#/lecture');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('NS I tutoring');
  await expect(page.locator('.chapters li')).toHaveCount(3);
  await expect(page.getByRole('status').filter({ hasText: STOPPED_HERE })).toBeVisible();
});
