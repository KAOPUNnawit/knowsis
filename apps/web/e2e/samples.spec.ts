import { readFileSync } from 'node:fs';
import { type Page, type Route, expect, test } from '@playwright/test';
import { CORS, connect, geminiJson } from './fixtures.ts';

const SAMPLES = [
  { label: 'Biology', file: 'cellular-respiration.pdf', title: 'Sample · Cellular respiration', pages: 11 },
  { label: 'Medicine', file: 'cardiac-cycle.pdf', title: 'Sample · The cardiac cycle', pages: 10 },
  { label: 'Physics', file: 'laws-of-motion.pdf', title: 'Sample · Forces and the laws of motion', pages: 10 },
];
const base64 = (file: string) => readFileSync(new URL(`../public/samples/${file}`, import.meta.url)).toString('base64');

/** Slide numbers are read from the page images; the planner's provider is out of credit, so each run stops after sending the PDF to the planner. */
async function mockModels(page: Page): Promise<string[]> {
  await connect(page);
  await page.route('https://generativelanguage.googleapis.com/**', async (route) => {
    const body = route.request().postDataJSON() as { contents: Array<{ parts: Array<{ text?: string }> }> };
    const asked = body.contents.flatMap((c) => c.parts).flatMap((p) => [...(p.text ?? '').matchAll(/^PDF page (\d+):$/gm)].map((m) => Number(m[1])));
    await route.fulfill({ json: geminiJson({ pages: asked.map((n) => ({ page: n, printed: n === 1 ? null : String(n) })) }), headers: CORS });
  });
  const planner: string[] = [];
  await page.route('https://api.anthropic.com/**', async (route) => {
    planner.push(route.request().postData() ?? '');
    await route.fulfill({ status: 400, json: { type: 'error', error: { type: 'invalid_request_error', message: 'Your credit balance is too low to access the Anthropic API.' } }, headers: CORS });
  });
  return planner;
}

/** Holds every file read in the page until `releaseReads`. */
const holdReads = (page: Page) =>
  page.evaluate(() => {
    const read = File.prototype.arrayBuffer;
    const held = new Promise<void>((done) => ((window as unknown as { releaseRead: () => void }).releaseRead = done));
    File.prototype.arrayBuffer = async function (this: File) {
      await held;
      return read.call(this);
    };
  });
const releaseReads = (page: Page) => page.evaluate(() => (window as unknown as { releaseRead: () => void }).releaseRead());
/** How many Jobs this browser has saved, by the function that lists them. */
const saved = (page: Page, list: string) => page.evaluate(async (list) => (await (await import(/* @vite-ignore */ '/knowsis/src/jobs.ts'))[list]()).length, list);

test('each sample starts a handout with its PDF', async ({ page }) => {
  const planner = await mockModels(page);
  await page.goto('#/handout');
  for (const [i, sample] of SAMPLES.entries()) {
    if (i) await page.getByRole('button', { name: 'New handout' }).click();
    const before = planner.length;
    await page.getByRole('button', { name: sample.label, exact: true }).click();
    await expect(page.locator('.row', { hasText: sample.file })).toContainText(`${sample.pages} pages · lecture handout`, { timeout: 30_000 });
    await expect(page.getByRole('alert')).toContainText('Anthropic says this account has no credit left');
    expect(planner.slice(before).some((body) => body.includes(base64(sample.file)))).toBe(true);
  }
});

test('a sample tapped on the Handout form with two PDFs chosen makes one handout from the sample and queues no batch', async ({ page }) => {
  const planner = await mockModels(page);
  await page.goto('#/handout');
  await page.getByLabel('Lecture PDF', { exact: true }).setInputFiles(
    ['laws-of-motion.pdf', 'cellular-respiration.pdf'].map((file) => ({ name: file, mimeType: 'application/pdf', buffer: readFileSync(new URL(`../public/samples/${file}`, import.meta.url)) })),
  );
  await expect(page.getByRole('button', { name: 'Queue 2 handouts' })).toBeEnabled();
  await page.getByRole('button', { name: 'Medicine' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('cardiac-cycle', { timeout: 30_000 });
  await expect(page.getByRole('alert')).toContainText('Anthropic says this account has no credit left');
  expect(await saved(page, 'listJobs')).toBe(1);
  expect(planner.some((body) => body.includes(base64('cardiac-cycle.pdf')))).toBe(true);
});

test('each sample starts a deck with its PDF, named after the sample', async ({ page }) => {
  const planner = await mockModels(page);
  await page.goto('#/tutoring');
  for (const [i, sample] of SAMPLES.entries()) {
    if (i) await page.getByRole('button', { name: 'New deck' }).click();
    const before = planner.length;
    await page.getByRole('button', { name: sample.label, exact: true }).click();
    await expect(page.locator('.row', { hasText: sample.file })).toContainText(`${sample.pages} pages`, { timeout: 30_000 });
    await expect(page.locator('.section-h', { hasText: 'Files' })).toContainText(sample.title);
    await expect(page.getByRole('alert')).toContainText('Anthropic says this account has no credit left');
    expect(planner.slice(before).some((body) => body.includes(base64(sample.file)))).toBe(true);
  }
});

test('a deck sample that does not load says why once, on its form and on a deck screen opened while it loaded', async ({ page }) => {
  await mockModels(page);
  // Each Medicine download waits until the test fails it.
  const downloads: Route[] = [];
  await page.route(/samples\/cardiac-cycle\.pdf/, (route) => void downloads.push(route));
  const lose = async (n: number) => {
    await expect.poll(() => downloads.length, { timeout: 30_000 }).toBe(n);
    await downloads[n - 1]!.fulfill({ status: 404, body: 'gone' });
  };
  const alert = page.getByRole('alert');
  const medicine = page.getByRole('button', { name: 'Medicine' });

  await page.goto('#/tutoring');
  await medicine.click();
  await lose(1);
  await expect(alert).toHaveText('The Medicine sample did not load (HTTP 404).');
  await expect(medicine).toBeEnabled();

  await medicine.click();
  await page.goto('#/library');
  await expect(page.getByRole('heading', { name: 'Library' })).toBeVisible();
  await page.goto('#/tutoring');
  await expect(page.getByRole('status').filter({ hasText: 'Loading' })).toHaveText('Loading the Medicine sample…');
  await lose(2);
  await expect(alert).toHaveText('The Medicine sample did not load (HTTP 404).');
  await expect(medicine).toBeEnabled();
  expect(await saved(page, 'listDecks')).toBe(0);
});

/** The forms that offer samples: their screen, the saved Jobs they make, and how the screen shows the Medicine sample's Job. */
const FORMS = [
  { form: 'Handout', screen: 'handout', list: 'listJobs', made: (page: Page) => expect(page.getByRole('heading', { level: 1 })).toHaveText('cardiac-cycle', { timeout: 30_000 }) },
  { form: 'deck', screen: 'tutoring', list: 'listDecks', made: (page: Page) => expect(page.locator('.section-h', { hasText: 'Files' })).toContainText('Sample · The cardiac cycle', { timeout: 30_000 }) },
] as const;

for (const { form, screen, list, made } of FORMS) {
  test(`a sample tapped on the ${form} form is the run in hand until its Job is made, so a second tap starts no second Job`, async ({ page }) => {
    await mockModels(page);
    // The sample's PDF, and then its read, wait until the test lets each go on.
    let fetched = () => {};
    const fetching = new Promise<void>((done) => (fetched = done));
    await page.route(/samples\/cardiac-cycle\.pdf/, async (route) => {
      await fetching;
      await route.fallback();
    });
    await page.goto(`#/${screen}`);
    await holdReads(page);
    await page.getByRole('button', { name: 'Medicine' }).click();

    // Opened again, the screen shows the sample in hand and takes no second tap, while it loads and while it is read.
    const again = async (step: string) => {
      await page.goto('#/library');
      await expect(page.getByRole('heading', { name: 'Library' })).toBeVisible();
      await page.goto(`#/${screen}`);
      await expect(page.getByRole('status').filter({ hasText: step })).toHaveText(step);
      await expect(page.getByRole('button', { name: 'Physics' })).toBeDisabled();
    };
    await again('Loading the Medicine sample…');
    fetched();
    await again('Reading cardiac-cycle.pdf');
    await releaseReads(page);

    await made(page);
    await expect(page.getByRole('alert')).toContainText('Anthropic says this account has no credit left');
    expect(await saved(page, list)).toBe(1);
  });

  test(`a sample read on the ${form} form is the run in hand on the form of an older Job opened from the Library, so a second tap starts no second Job`, async ({ page }) => {
    await mockModels(page);
    await page.goto(`#/${screen}`);
    await page.getByRole('button', { name: 'Biology' }).click();
    await expect(page.getByRole('alert')).toContainText('Anthropic says this account has no credit left', { timeout: 30_000 });
    const now = page.locator('section[aria-live="polite"] h2');
    await holdReads(page);
    await page.getByRole('button', { name: `New ${form.toLowerCase()}` }).click();
    await page.getByRole('button', { name: 'Medicine' }).click();
    await expect(now).toHaveText('Reading cardiac-cycle.pdf', { timeout: 15_000 });

    // The older Job's Open link names it in the address; its form, opened again, shows the read and takes no second sample.
    await page.goto('#/library');
    await expect(page.getByRole('heading', { name: 'Library' })).toBeVisible();
    await page.locator('.row').getByRole('link', { name: 'Open' }).click();
    await page.getByRole('button', { name: `New ${form.toLowerCase()}` }).click();
    await expect(now).toHaveText('Reading cardiac-cycle.pdf');
    await expect(page.getByRole('button', { name: 'Physics' })).toBeDisabled();
    await releaseReads(page);
    await expect.poll(() => saved(page, list), { timeout: 30_000 }).toBe(2);
  });
}
