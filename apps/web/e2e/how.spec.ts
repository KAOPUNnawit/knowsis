import { type Page, expect, test } from '@playwright/test';
import { CORS } from './fixtures.ts';

const source = { id: 'src', name: 'heme.pdf', pageCount: 1, pages: [{ page: 1, text: 'Heme', landscape: true }] };
const at = '2026-12-09T10:00:00.000Z';
// Each pillar's start screen, its own heading with no Job and with a stored one, the stored Job, and the button that opens its start form.
const SCREENS = {
  lecture: {
    says: ['YouTube', 'transcribes', 'timeline', 'Lecture Format file'], path: 'lecture', empty: 'Lecture', held: 'Excitability', save: 'saveLecture', button: 'New lecture',
    job: { id: 'l-how1', kind: 'lecture', createdAt: at, source: 'file', url: 'excitability.mp4', title: 'Excitability', durationSec: 1500, done: ['transcribe'], windowsDone: 0, segments: [{ start: 0, end: 5, text: 'hello' }], reviews: [], log: [] },
  },
  deck: {
    says: ['lab manuals', 'one section per lecture', 'Review screen', 'Tutor PDF'], path: 'tutoring', empty: 'Deck builder', held: 'Deck builder', save: 'saveDeck', button: 'New deck',
    job: { id: 'd-how1', kind: 'deck', createdAt: at, done: ['plan'], course: 'Heme', brand: 'Peer support', sources: [source] },
  },
  handout: {
    says: ['lecture PDF', 'one topic per page', 'the check raises', 'GoodNotes'], path: 'handout', empty: 'Handout ProMax™', held: 'Heme', save: 'saveJob', button: 'New handout',
    job: { id: 'h-how1', kind: 'handout', title: 'Heme', createdAt: at, done: ['inventory'], source: { ...source, id: 'h-how1' } },
  },
} as const;

const sideways = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

for (const [name, s] of Object.entries(SCREENS)) {
  test(`${name}: with no Job the How this works block is open with its four steps`, async ({ page }) => {
    await page.goto(`#/${s.path}`);
    await expect(page.getByRole('heading', { level: 1, name: s.empty })).toBeVisible();
    const how = page.locator('details.how');
    await expect(how).toHaveCount(1);
    await expect(how.locator('summary')).toHaveText('How this works');
    await expect(how).toHaveJSProperty('open', true);
    const steps = how.locator('ol > li');
    await expect(steps).toHaveCount(4);
    await expect(steps.locator('b')).toHaveText(['You give', 'Knowsis does', 'You check', 'You get']);
    await expect(steps.first()).toBeVisible();
    // Each step says something only this pillar's step says.
    await expect(steps).toContainText([...s.says]);
    for (const step of await steps.all()) expect((await step.innerText()).length).toBeGreaterThan(40);
    expect(await sideways(page)).toBeLessThanOrEqual(0);
  });

  test(`${name}: after New on a screen that holds a Job the block is there, closed, and Enter opens it`, async ({ page }) => {
    await page.goto('#/library');
    await expect(page.getByRole('heading', { name: 'Library' })).toBeVisible();
    await page.evaluate(async ([save, job]) => {
      const jobs = await import(/* @vite-ignore */ '/knowsis/src/jobs.ts');
      await (jobs as Record<string, (j: unknown) => Promise<void>>)[save as string]!(job);
    }, [s.save, s.job] as const);
    await page.goto(`#/${s.path}`);
    await expect(page.getByRole('heading', { level: 1, name: s.held })).toBeVisible();
    await expect(page.locator('details.how')).toHaveCount(0);
    await page.getByRole('button', { name: s.button }).click();
    const how = page.locator('details.how');
    await expect(how).toHaveCount(1);
    await expect(how).toHaveJSProperty('open', false);
    await expect(how.locator('ol > li').first()).toBeHidden();
    await how.locator('summary').focus();
    await page.keyboard.press('Enter');
    await expect(how).toHaveJSProperty('open', true);
    await expect(how.locator('ol > li')).toHaveCount(4);
    await expect(how.locator('ol > li').first()).toBeVisible();
    expect(await sideways(page)).toBeLessThanOrEqual(0);
  });
}

test('lecture: the block stays folded when Check link drops the Job the screen held', async ({ page }) => {
  const s = SCREENS.lecture;
  await page.route('https://www.youtube.com/oembed**', (route) => route.fulfill({ json: { title: 'CVS EP.1 Physiology', author_name: 'Academic MDCU82' }, headers: CORS }));
  await page.goto('#/library');
  await expect(page.getByRole('heading', { name: 'Library' })).toBeVisible();
  await page.evaluate(async (job) => {
    const { saveLecture } = await import(/* @vite-ignore */ '/knowsis/src/jobs.ts');
    await saveLecture(job as never);
  }, s.job);
  await page.goto(`#/${s.path}`);
  await expect(page.getByRole('heading', { level: 1, name: s.held })).toBeVisible();
  await page.getByRole('button', { name: s.button }).click();
  await page.getByLabel('YouTube link').fill('https://youtu.be/QYNaUkXtS-E');
  await page.getByRole('button', { name: 'Check link' }).click();
  await expect(page.getByText('CVS EP.1 Physiology · Academic MDCU82')).toBeVisible();
  await expect(page.locator('details.how')).toHaveJSProperty('open', false);
});
