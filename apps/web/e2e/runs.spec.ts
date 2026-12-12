import { type Page, expect } from '@playwright/test';
import { CORS, claudeJson, connect, test } from './fixtures.ts';

const at = '2026-12-07T10:00:00.000Z';
const source = { id: 'f1', name: 'Heme.pdf', pageCount: 1, pages: [{ page: 1, text: 'Heme', landscape: true }] };
/** A saved Job of each kind whose next Stage asks Claude first, its screen, and the function that saves it. */
const JOBS = {
  deck: { screen: 'tutoring', save: 'saveDeck', job: { course: 'CVS I', brand: 'Peer support', sources: [source], papers: [], done: [] } },
  lecture: { screen: 'lecture', save: 'saveLecture', job: { source: 'file', url: 'a.mp4', title: 'CVS EP.1', durationSec: 60, done: ['transcribe'], segments: [{ start: 0, end: 5, text: 'Heme' }] } },
  case: { screen: 'case', save: 'saveCase', job: { course: 'CVS I', text: 'A man with a cold leg.', sources: [source], done: [] } },
  spot: {
    screen: 'spot',
    save: 'saveSpot',
    job: {
      title: 'Mock spot', course: 'NS I', chapters: ['Neck'], sources: [source], done: [], written: [null],
      stations: [{ page: 2, number: 1, items: [{ number: '1', stem: 'Identify A', options: ['Artery', 'Vein'], answer: 'A' }] }],
    },
  },
} as const;

async function seed(page: Page, kind: keyof typeof JOBS) {
  await page.goto('#/library');
  await expect(page.getByRole('heading', { name: 'Library' })).toBeVisible();
  await page.evaluate(
    async ({ save, job }) => {
      const jobs = await import(/* @vite-ignore */ '/knowsis/src/jobs.ts');
      const image = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);
      for (const key of ['pdf:x-1:f1', 'view:x-1:f1:1', 'full:x-1:f1:1', 'photo:x-1:2']) await jobs.putFile(key, image);
      await jobs[save](job);
    },
    { save: JOBS[kind].save, job: { id: 'x-1', kind, createdAt: at, reviews: [], log: [], ...JOBS[kind].job } as never },
  );
}

for (const kind of Object.keys(JOBS) as Array<keyof typeof JOBS>) {
  test(`a ${kind} left mid-run is still running when its screen opens again, no second run starts, and the screen says why it stopped`, async ({ page, context }) => {
    let asked = 0;
    let answer!: () => void;
    const held = new Promise<void>((done) => (answer = done));
    await context.route('https://api.anthropic.com/**', async (route) => {
      asked += 1;
      await held;
      await route.fulfill({ status: 400, json: { type: 'error', error: { type: 'invalid_request_error', message: 'No.' } }, headers: CORS });
    });
    await connect(page);
    await seed(page, kind);
    const resume = page.getByRole('button', { name: /^Continue/ });
    const now = page.locator('section[aria-live="polite"] h2');

    await page.goto(`#/${JOBS[kind].screen}`);
    await resume.click();
    await expect.poll(() => asked).toBe(1);
    const step = await now.textContent();

    await page.goto('#/library');
    await expect(page.getByRole('heading', { name: 'Library' })).toBeVisible();
    await page.goto(`#/${JOBS[kind].screen}`);
    await expect(now).toHaveText(step!);
    await expect(resume).toHaveCount(0);

    // Another tab cannot know what this one is doing, so its click is refused.
    const other = await context.newPage();
    await other.goto(`#/${JOBS[kind].screen}`);
    await other.getByRole('button', { name: /^Continue/ }).click();
    await expect(other.getByRole('alert')).toHaveText('This is already running in another tab of Knowsis.');
    expect(asked).toBe(1);

    // The run left behind ends on the screen that came back to it, which says why, as does a screen opened after the stop.
    answer();
    await expect(resume).toBeVisible();
    await expect(now).toHaveCount(0);
    await expect(page.getByRole('alert')).toHaveText('Anthropic returned an error (400).');
    await page.goto('#/library');
    await expect(page.getByRole('heading', { name: 'Library' })).toBeVisible();
    await page.goto(`#/${JOBS[kind].screen}`);
    await expect(page.getByRole('alert')).toHaveText('Anthropic returned an error (400).');
    await expect(resume).toBeVisible();
    expect(asked).toBe(1);
  });
}

test('a deck form opened again says why the deck’s last turn stopped, not why an earlier sample read failed', async ({ page }) => {
  await page.route('https://api.anthropic.com/**', (route) =>
    route.fulfill({ status: 400, json: { type: 'error', error: { type: 'invalid_request_error', message: 'No.' } }, headers: CORS }),
  );
  await page.route(/samples\/cardiac-cycle\.pdf/, (route) => route.fulfill({ status: 404, body: 'gone' }));
  await connect(page);
  await seed(page, 'deck');
  await page.goto('#/tutoring');
  const alert = page.getByRole('alert');
  await page.getByRole('button', { name: 'New deck' }).click();
  await page.getByRole('button', { name: 'Medicine' }).click();
  await expect(alert).toHaveText('The Medicine sample did not load (HTTP 404).');
  await page.getByRole('button', { name: 'Cancel' }).click();
  await page.getByRole('button', { name: /^Continue/ }).click();
  await expect(alert).toHaveText('Anthropic returned an error (400).');

  // The form and its alert are drawn together, so the alert is read once the form shows.
  await page.getByRole('button', { name: 'New deck' }).click();
  await expect(page.getByRole('heading', { name: 'Start from your course files' })).toBeVisible();
  await expect(alert).toHaveText('Anthropic returned an error (400).');
});

test('a deck form over a deck whose last turn stopped says why its own read failed, for a sample and for the person’s file', async ({ page }) => {
  await page.route('https://api.anthropic.com/**', (route) =>
    route.fulfill({ status: 400, json: { type: 'error', error: { type: 'invalid_request_error', message: 'No.' } }, headers: CORS }),
  );
  await page.route(/samples\/cardiac-cycle\.pdf/, (route) => route.fulfill({ status: 404, body: 'gone' }));
  await connect(page);
  await seed(page, 'deck');
  await page.goto('#/tutoring');
  const alert = page.getByRole('alert');
  await page.getByRole('button', { name: /^Continue/ }).click();
  await expect(alert).toHaveText('Anthropic returned an error (400).');

  await page.getByRole('button', { name: 'New deck' }).click();
  await page.getByRole('button', { name: 'Medicine' }).click();
  await expect(alert).toHaveText('The Medicine sample did not load (HTTP 404).');

  await page.getByPlaceholder('CVS I · Regulation and labs').fill('Broken');
  await page.locator('input[type="file"][accept="application/pdf"]').first().setInputFiles({ name: 'broken.pdf', mimeType: 'application/pdf', buffer: Buffer.from('this is not a pdf') });
  await page.getByRole('button', { name: 'Build the deck' }).click();
  await expect(alert).toHaveText('Invalid PDF structure.');
  // Neither read made a deck.
  expect(await page.evaluate(async () => (await (await import(/* @vite-ignore */ '/knowsis/src/jobs.ts')).listDecks()).length)).toBe(1);
});

test('a turn that ends well leaves no reason from the turn before, on its screen or on one opened after it', async ({ page }) => {
  const analysis = {
    title: 'CVS EP.1', overview: 'Heme', topics: [{ start: '00:00:00', end: '00:00:05', title: 'Heme', summary: 'Heme', subtopics: [] }],
    youtube: { intro: 'Heme', chapters: [], hashtags: [] }, issues: [], summary: [], quiz: [], glossary: [],
  };
  let fail = true;
  await page.route('https://api.anthropic.com/**', (route) =>
    fail
      ? route.fulfill({ status: 400, json: { type: 'error', error: { type: 'invalid_request_error', message: 'No.' } }, headers: CORS })
      : route.fulfill({ json: claudeJson(analysis), headers: CORS }),
  );
  await connect(page);
  await seed(page, 'lecture');
  await page.goto('#/lecture');
  const alert = page.getByRole('alert');
  await page.getByRole('button', { name: /^Continue/ }).click();
  await expect(alert).toHaveText('Anthropic returned an error (400).');

  fail = false;
  await page.getByRole('button', { name: /^Continue/ }).click();
  // The chapters come with the turn's last save, and the note for a file lecture when the turn has ended.
  const chapters = page.getByRole('heading', { name: 'Chapters', exact: true });
  const ended = page.getByText('To play the recording beside the transcript');
  await expect(chapters).toBeVisible();
  await expect(ended).toBeVisible();
  await expect(alert).toHaveCount(0);
  await page.goto('#/library');
  await expect(page.getByRole('heading', { name: 'Library' })).toBeVisible();
  await page.goto('#/lecture');
  await expect(chapters).toBeVisible();
  await expect(ended).toBeVisible();
  await expect(alert).toHaveCount(0);
});

test('a deck screen opened after a run stopped shows the deck as saved since, not as the run left it', async ({ page }) => {
  await page.route('https://api.anthropic.com/**', (route) =>
    route.fulfill({ status: 400, json: { type: 'error', error: { type: 'invalid_request_error', message: 'No.' } }, headers: CORS }),
  );
  await connect(page);
  await seed(page, 'deck');
  await page.goto('#/tutoring');
  await page.getByRole('button', { name: /^Continue/ }).click();
  await expect(page.getByRole('alert')).toHaveText('Anthropic returned an error (400).');

  // Another screen changes the saved deck after the stop, as a Review decision does.
  await page.evaluate(async () => {
    const jobs = await import(/* @vite-ignore */ '/knowsis/src/jobs.ts');
    const [deck] = await jobs.listDecks();
    await jobs.saveDeck({ ...deck, course: 'CVS II' });
  });
  await page.goto('#/library');
  await expect(page.getByRole('heading', { name: 'Library' })).toBeVisible();
  await page.goto('#/tutoring');
  await expect(page.locator('.section-h', { hasText: 'Files' })).toContainText('CVS II');
  await expect(page.getByRole('alert')).toHaveText('Anthropic returned an error (400).');
});
