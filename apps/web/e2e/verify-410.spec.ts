// Verifier's scratch spec for #410. Not for merging.
import { expect, test } from '@playwright/test';
import { CORS, SIGNED_OUT, claudeJson, connect } from './fixtures.ts';

const DRIVE = 'https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz0123456/view?usp=sharing';
const RUNNING = (message: string) => ({ status: 'running', progress: 0.5, message, segments: [], title: null, durationSec: null });
const DONE = { status: 'done', progress: 1, message: 'Done', title: 'NS EP.10', durationSec: 180, segments: [{ start: 0, end: 4, text: 'สวัสดีครับ' }] };
const STOPPED_HERE = 'Stopped. The Knowsis App ended the transcription on this computer.';
const STOPPING_SAYS = 'The Knowsis App ends the transcription at the end of its current step, which can take a few minutes on this computer.';
const START_LINK = 'Start: fetch and transcribe on this computer';
const STOP = 'Stop the transcription on this computer';

/** A fake Companion: `poll` answers GET /transcribe/{job} (undefined: the App is gone), `stop` answers its stop route. */
async function companion(page: import('@playwright/test').Page, version: string, poll: (job: string, n: number) => object | undefined, stop: (job: string) => { status: number; json: object }) {
  const posted: string[] = [];
  const polls: Record<string, number> = {};
  await page.route('http://127.0.0.1:8780/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const parts = url.pathname.split('/');
    if (url.pathname === '/health') return route.fulfill({ json: { ok: true, name: 'knowsis-companion', version, runMode: 'Knowsis App' }, headers: CORS });
    if (url.pathname === '/capabilities') return route.fulfill({ json: { gpus: [], auto: 'faster-whisper-cpu', whisperCpp: [], cookieBrowsers: ['chrome'] }, headers: CORS });
    if (url.pathname === '/chatgpt') return route.fulfill({ json: SIGNED_OUT, headers: CORS });
    if (url.pathname === '/transcribe' && request.method() === 'POST') {
      posted.push(request.postData() ?? '');
      return route.fulfill({ json: { id: `job${posted.length}` }, headers: CORS });
    }
    if (parts[3] === 'stop') {
      const answer = stop(parts[2]!);
      return route.fulfill({ status: answer.status, json: answer.json, headers: CORS });
    }
    const job = parts[2]!;
    polls[job] = (polls[job] ?? 0) + 1;
    const answer = poll(job, polls[job]);
    return answer ? route.fulfill({ json: answer, headers: CORS }) : route.abort('connectionrefused');
  });
  const asked: string[] = [];
  await page.route('https://api.anthropic.com/**', (route) => {
    asked.push(route.request().url());
    return route.fulfill({ json: claudeJson({}), headers: CORS });
  });
  return { posted, polls, asked };
}

test('verify A: the released Knowsis App 0.1.1 has no stop route; the screen says Stopping until it has transcribed the whole lecture, then says the App ended it', async ({ page }) => {
  await connect(page);
  const log: string[] = [];
  let stopAt: number | undefined;
  const { polls, asked } = await companion(
    page,
    '0.1.1',
    (job, n) => {
      if (log.includes(`stop ${job}`) && stopAt === undefined) stopAt = n;
      // It knows nothing of the stop: it transcribes on, here for 8 more polls, then says done.
      if (stopAt !== undefined && n >= stopAt + 8) {
        if (!log.includes(`done ${job}`)) log.push(`done ${job}`);
        return DONE;
      }
      return RUNNING(`Transcribed 00:00:${String(10 + n).padStart(2, '0')} / 01:30:00`);
    },
    (job) => (log.push(`stop ${job}`), { status: 404, json: { detail: 'Not Found' } }),
  );

  await page.goto('#/lecture');
  await page.getByLabel('YouTube link').fill(DRIVE);
  await page.getByRole('button', { name: START_LINK }).click();
  await expect(page.getByRole('heading', { name: /Transcribed/ })).toBeVisible({ timeout: 10_000 });
  await page.getByRole('button', { name: STOP }).click();
  await expect(page.getByRole('heading', { name: 'Stopping…' })).toBeVisible();
  await expect(page.getByText(STOPPING_SAYS)).toBeVisible();
  await expect.poll(() => log).toContain('stop job1');

  await page.waitForTimeout(5_000);
  await expect(page.getByRole('heading', { name: 'Stopping…' })).toBeVisible();
  await expect(page.getByRole('button', { name: START_LINK })).toBeDisabled();
  await expect(page.getByRole('button', { name: STOP })).toHaveCount(0);

  await expect(page.getByRole('status').filter({ hasText: STOPPED_HERE })).toBeVisible({ timeout: 20_000 });
  console.log(`VERIFY-A log=${JSON.stringify(log)} polls of job1=${polls.job1} stop seen at poll ${stopAt} model requests=${asked.length}`);
  expect(log).toEqual(['stop job1', 'done job1']);
  expect(asked).toEqual([]);
});

test('verify B: after leaving the Lecture screen mid-transcription and coming back, no Stop is offered, a second transcription starts beside the first, and the first is analysed when it ends', async ({ page }) => {
  await connect(page);
  let release = false;
  const stops: string[] = [];
  const { posted, polls, asked } = await companion(
    page,
    '0.1.1',
    (job) => (job === 'job1' && release ? DONE : RUNNING('Downloading from Google Drive: 50%')),
    (job) => (stops.push(job), { status: 200, json: { status: 'running' } }),
  );

  await page.goto('#/lecture');
  await page.getByLabel('YouTube link').fill(DRIVE);
  await page.getByRole('button', { name: START_LINK }).click();
  await expect(page.getByRole('heading', { name: 'Downloading from Google Drive: 50%' })).toBeVisible({ timeout: 10_000 });
  await expect(page.getByRole('button', { name: STOP })).toBeVisible();

  await page.evaluate(() => (location.hash = '#/library'));
  await expect(page).toHaveURL(/#\/library/);
  await page.waitForTimeout(1_000);
  await page.evaluate(() => (location.hash = '#/lecture'));
  await expect(page.getByLabel('YouTube link')).toBeVisible();
  const before = polls.job1 ?? 0;
  await page.waitForTimeout(2_500);
  const after = polls.job1 ?? 0;
  const stopButtons = await page.getByRole('button', { name: STOP }).count();
  const downloading = await page.getByRole('heading', { name: /Downloading/ }).count();
  await page.getByLabel('YouTube link').fill(DRIVE);
  const startEnabled = await page.getByRole('button', { name: START_LINK }).isEnabled();
  if (startEnabled) await page.getByRole('button', { name: START_LINK }).click();
  await page.waitForTimeout(2_000);
  release = true;
  await page.waitForTimeout(8_000);
  console.log(`VERIFY-B job1 polls while away/back: ${before} -> ${after}; Stop buttons after coming back: ${stopButtons}; Downloading heading: ${downloading}; Start enabled: ${startEnabled}; POST /transcribe count: ${posted.length}; stops sent: ${JSON.stringify(stops)}; model requests after job1 ended: ${asked.length}`);
  expect(after).toBeGreaterThan(before);
  expect(stopButtons).toBe(0);
  expect(startEnabled).toBe(true);
  expect(posted).toHaveLength(2);
  expect(asked.length).toBeGreaterThan(0);
});

test('verify C: when the App is closed after Stop, the screen ends with the Stopped line and no error', async ({ page }) => {
  await connect(page);
  const stops: string[] = [];
  await companion(
    page,
    '0.1.1',
    (job) => (stops.includes(job) ? undefined : RUNNING('Downloading from Google Drive: 50%')),
    (job) => (stops.push(job), { status: 200, json: { status: 'running' } }),
  );
  await page.goto('#/lecture');
  await page.getByLabel('YouTube link').fill(DRIVE);
  await page.getByRole('button', { name: START_LINK }).click();
  await expect(page.getByRole('heading', { name: 'Downloading from Google Drive: 50%' })).toBeVisible({ timeout: 10_000 });
  await page.getByRole('button', { name: STOP }).click();
  await expect(page.getByRole('status').filter({ hasText: STOPPED_HERE })).toBeVisible({ timeout: 10_000 });
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(page.getByRole('button', { name: START_LINK })).toBeEnabled();
});
