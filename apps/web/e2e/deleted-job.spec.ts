import { type Page, expect, test } from '@playwright/test';
import { CORS, connect } from './fixtures.ts';

// Two tabs of one browser share its IndexedDB: one deletes a Job through the Library while the other still shows it.
const SOURCE = { id: 'f1', name: 'Heme.pdf', pageCount: 1, pages: [{ page: 1, text: 'Heme', landscape: true }] };
const SAYS = /was deleted in this browser/;
/** The line above the screen, which offers the Library; a screen may say it again where its own action failed. */
const offered = (page: Page) => page.getByRole('alert').filter({ hasText: SAYS, has: page.getByRole('link', { name: 'Library' }) });
const FLAGGED = {
  id: 'h-gone1', kind: 'handout', title: 'Heme', createdAt: '2026-12-08T10:00:00.000Z', done: ['inventory', 'plan', 'papers', 'pages', 'build', 'factcheck'], source: SOURCE,
  plan: { lecture: { title: 'Heme', course: 'Hematology', lecturer: null, date: null }, topics: [{ title: 'Heme', from: 1, to: 1 }], skipped: [] }, pages: [null],
  numbering: { source: 'slides', labels: { 1: '1' }, unreadable: [], doubts: [] },
  flags: [{ id: 'f0', origin: 'verifier', severity: 'medium', kind: 'unsupported', message: 'Slide 2 does not say this.' }],
};
const DECK = { id: 'd-gone1', kind: 'deck', createdAt: '2026-12-08T09:00:00.000Z', course: 'Heme I', brand: 'Peer support', sources: [SOURCE], papers: [], done: ['plan', 'cards', 'papers', 'answers', 'layers', 'factcheck'],
  plan: { sections: [{ id: 'H', short: 'Heme', title: 'Heme metabolism', kind: 'Lecture', blurb: 'Synthesis and the porphyrias.', source: 'f1', from: 1, to: 1 }] },
  cards: [[{ id: 'H-C1', title: 'The first step', lines: ['> {{ALA synthase}} → ALA'], figures: [] }]],
};
const TOKEN = 'github_pat_deleted_e2e_0123456789';
const FIX = { id: 'f-1', origin: 'lecture-check', severity: 'medium', kind: 'factual_error', message: 'Wrong.', suggestion: 'The fix', locator: { kind: 'time', sourceId: 'l', start: 905, end: 905 } };
const LECTURE = {
  id: 'l-gone1', kind: 'lecture', createdAt: '2026-12-08T08:00:00.000Z', source: 'file', url: 'a.mp4', title: 'Heme EP.1', durationSec: 1500, done: ['transcribe', 'analyze'], windowsDone: 0, segments: [],
  lecture: {
    version: 1, source: { title: 'Heme EP.1', durationSec: 1500, language: 'th' }, segments: [{ start: 905, end: 910, text: 'Heme' }], chapters: [],
    summary: { overview: '', bullets: [] }, quiz: [], flags: [FIX], provenance: { models: {}, createdAt: '2026-12-08T08:00:00.000Z' },
  },
  reviews: [], log: [],
};

type Save = 'saveJob' | 'saveDeck' | 'saveLecture';
const seed = (page: Page, save: Save, job: { id: string }) =>
  page.evaluate(async ({ save, job }) => {
    const store = await import(/* @vite-ignore */ '/knowsis/src/jobs.ts');
    const at = save === 'saveJob' ? job.id : `${job.id}:f1`;
    for (const key of [`pdf:${at}`, `view:${at}:1`, `full:${at}:1`]) await store.putFile(key, new Uint8Array([0xff, 0xd8, 0xff, 0xd9]));
    await store[save](job);
  }, { save, job });

const ids = (page: Page) =>
  page.evaluate(async () => (await (await import(/* @vite-ignore */ '/knowsis/src/jobs.ts')).listAllJobs()).map((j: { id: string }) => j.id));

/** Tab 2 deletes the Job through the Library's own Delete. */
async function deleteInLibrary(page: Page, name: string) {
  await page.goto('#/library');
  await page.getByRole('button', { name: `Delete ${name}` }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(page.locator('.toast')).toContainText('Deleted the');
}

async function twoTabs(page: Page, save: Save, job: { id: string }, open: string) {
  await connect(page);
  await page.goto('#/library');
  await expect(page.getByRole('heading', { name: 'Library' })).toBeVisible();
  await seed(page, save, job);
  const other = await page.context().newPage();
  const errors: string[] = [];
  for (const p of [page, other]) p.on('pageerror', (e) => errors.push(`${p === page ? 'tab 1' : 'tab 2'}: ${e.stack}`));
  await page.goto(open);
  return { other, errors };
}

test('a decision on a deleted handout does not store it again, and the screen says why', async ({ page }) => {
  const { other, errors } = await twoTabs(page, 'saveJob', FLAGGED, '#/review?job=h-gone1');
  await expect(page.locator('.flag')).toHaveCount(1);
  await deleteInLibrary(other, 'Heme');

  await page.locator('body').click({ position: { x: 5, y: 5 } });
  await page.keyboard.press('a');
  const alert = offered(page);
  await expect(alert).toBeVisible();
  await expect(alert.getByRole('link', { name: 'Library' })).toHaveAttribute('href', /#\/library$/);
  // The line is dark, so the ring around its link has to be light to be seen by a person on the keyboard.
  await alert.getByRole('link', { name: 'Library' }).focus();
  await expect(alert.getByRole('link', { name: 'Library' })).toHaveCSS('outline-color', 'rgb(255, 255, 255)');
  expect(await ids(page)).toEqual([]);
  await other.reload();
  await expect(other.getByText('No Jobs in this browser yet')).toBeVisible();
  expect(errors).toEqual([]);
});

test('a Publish on a deleted deck does not store it again, and the screen says why', async ({ page }) => {
  await page.route('https://api.github.com/**', async (route) => {
    const { pathname } = new URL(route.request().url());
    const reply = (status: number, json: unknown) => route.fulfill({ status, json, headers: CORS });
    if (pathname === '/user') return reply(200, { login: 'Tutor-Ploy' });
    if (pathname.endsWith('/pages/builds/latest')) return reply(200, { status: 'built' });
    if (/^\/repos\/Tutor-Ploy\/[^/]+$/.test(pathname)) return reply(404, { message: 'Not Found' });
    if (pathname === '/user/repos') return reply(201, { name: 'heme-i-peer-tutoring', default_branch: 'main' });
    if (pathname.includes('/contents/')) return route.request().method() === 'GET' ? reply(404, { message: 'Not Found' }) : reply(201, { content: { path: 'x' } });
    return reply(201, {});
  });
  const { other, errors } = await twoTabs(page, 'saveDeck', DECK, '#/connections');
  await page.getByRole('button', { name: 'Add token' }).click();
  await page.getByLabel('GitHub token').fill(TOKEN);
  await page.locator('form', { has: page.getByLabel('GitHub token') }).getByRole('button', { name: 'Save and test' }).click();
  await expect(page.getByText('Signed in as Tutor-Ploy')).toBeVisible();
  await page.goto('#/tutoring?job=d-gone1');
  await page.getByRole('button', { name: 'Publish', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel(/AC-based learning PDF/).setInputFiles({ name: 'heme-i-ac-based-learning.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n') });
  await dialog.getByLabel(/Tutor PDF/).setInputFiles({ name: 'heme-i-tutor.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n') });
  await dialog.getByLabel(/I have permission to put them on a public website/).check();
  await deleteInLibrary(other, 'Heme I');

  await dialog.getByRole('button', { name: 'Publish to GitHub Pages' }).click();
  const alert = offered(page);
  await expect(alert).toBeVisible();
  await expect(alert.getByRole('link', { name: 'Library' })).toBeVisible();
  expect(await ids(page)).toEqual([]);
  expect(errors).toEqual([]);
});

// These two saves have no line of their own to say why they failed, so a refused one must not go unhandled.
test('a ZIP download of a deleted handout does not store it again, and the screen says why', async ({ page }) => {
  const { other, errors } = await twoTabs(page, 'saveJob', FLAGGED, '#/review?job=h-gone1');
  await page.getByRole('button', { name: 'Publish', exact: true }).click();
  const zip = page.getByRole('dialog').getByRole('button', { name: 'Download ZIP' });
  await expect(zip).toBeEnabled();
  await deleteInLibrary(other, 'Heme');

  const download = page.waitForEvent('download');
  await zip.click();
  await download;
  await expect(offered(page)).toBeVisible();
  await expect(zip).toBeEnabled();
  expect(await ids(page)).toEqual([]);
  expect(errors).toEqual([]);
});

test('a decision on a Flag of a deleted lecture does not store it again, and the screen says why', async ({ page }) => {
  const { other, errors } = await twoTabs(page, 'saveLecture', LECTURE, '#/lecture?job=l-gone1');
  const fix = page.locator('.tx-line .fix');
  await expect(fix).toHaveCount(1);
  await deleteInLibrary(other, 'Heme EP.1');

  await fix.getByRole('button', { name: 'Dismiss' }).click();
  await expect(offered(page)).toBeVisible();
  // The Flag sits far down a phone's screen, and the line must be in sight there too.
  await expect(offered(page)).toBeInViewport();
  expect(await ids(page)).toEqual([]);
  expect(errors).toEqual([]);
});

test('Undo in the other tab after a refused save puts the Job back with its files', async ({ page }) => {
  const { other } = await twoTabs(page, 'saveJob', FLAGGED, '#/review?job=h-gone1');
  await expect(page.locator('.flag')).toHaveCount(1);
  await other.goto('#/library');
  await other.getByRole('button', { name: 'Delete Heme' }).click();
  await other.getByRole('dialog').getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(other.locator('.toast')).toContainText('Deleted the handout');

  await page.locator('body').click({ position: { x: 5, y: 5 } });
  await page.keyboard.press('a');
  await expect(offered(page)).toBeVisible();

  await other.locator('.toast').getByRole('button', { name: 'Undo' }).click();
  await expect(other.locator('.toast')).toHaveText('Put back the handout “Heme”.');
  expect(await ids(other)).toEqual(['h-gone1']);
  const bytes = await other.evaluate(async () => [...(await (await import(/* @vite-ignore */ '/knowsis/src/jobs.ts')).fileBytes('pdf:h-gone1'))]);
  expect(bytes).toEqual([0xff, 0xd8, 0xff, 0xd9]);
});
