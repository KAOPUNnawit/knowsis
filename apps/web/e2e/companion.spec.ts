import { expect, test } from '@playwright/test';
import { CORS, claudeJson, connect } from './fixtures.ts';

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

test('shows Synapse Web when no Companion answers', async ({ page }) => {
  await page.route('http://127.0.0.1:8780/**', (route) => route.abort('connectionrefused'));
  await page.goto('#/');
  await expect(page.getByText('Synapse Web')).toBeVisible();
});

test('switches to Synapse Local and transcribes a lecture file on this computer', async ({ page }) => {
  await connect(page);
  let polls = 0;
  await page.route('http://127.0.0.1:8780/**', async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === '/health') return route.fulfill({ json: { ok: true, name: 'synapse-companion', version: '0.1.0', runMode: 'Synapse Local' }, headers: CORS });
    if (url.pathname === '/capabilities') return route.fulfill({ json: { gpus: ['AMD Radeon RX 9070 XT'], auto: 'whisper.cpp-vulkan', whisperCpp: ['vulkan'] }, headers: CORS });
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
  await expect(page.getByText('Synapse Local · Companion 0.1.0')).toBeVisible();
  await expect(page.getByText(/runs Whisper with whisper.cpp-vulkan/)).toBeVisible();
  await page.getByLabel('Lecture file', { exact: true }).setInputFiles({ name: 'NS tutoring.mp4', mimeType: 'video/mp4', buffer: Buffer.from('not a real video') });
  await page.getByRole('button', { name: 'Start: transcribe on this computer' }).click();

  await expect(page.getByRole('heading', { level: 1 })).toHaveText('NS I tutoring', { timeout: 20_000 });
  await expect(page.getByText('transcribed on this computer by the Companion')).toBeVisible();
  await expect(page.locator('.tx-line')).toHaveCount(3);
  await expect(page.locator('.chapters li')).toHaveCount(3);
  expect(polls).toBeGreaterThanOrEqual(2);
});
