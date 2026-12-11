import { type FrameLocator, type Page, expect } from '@playwright/test';
import { CORS, claudeJson, connect, test } from './fixtures.ts';

// The maze draws with software WebGL in headless Chrome, so a phone-sized run on a busy machine is slow.
test.setTimeout(120_000);

const frameOf = (page: Page) => page.frameLocator('iframe[title="Site preview"]');
const sorted = async (page: Page) => (await page.locator('.rows .path').allTextContents()).sort();

// Each template: the card, the files it opens with, the start of its message and a short play through the site.
const TEMPLATES = [
  {
    title: 'PFT labyrinth',
    files: ['index.html', 'js/audio.js', 'js/game.js', 'js/logic.js', 'js/map.js', 'js/stages.js', 'style.css', 'vendor/three.js'],
    prompt: /^Make this spirometry labyrinth my own\./,
    async play(site: FrameLocator) {
      await site.getByRole('button', { name: 'Play', exact: true }).click();
      await site.locator('.scard').first().click();
      await site.getByRole('button', { name: 'Case' }).click();
      await expect(site.locator('.ptable')).toContainText('FEV1/FVC (%)');
      await site.getByRole('button', { name: 'Close' }).click();
      await site.getByRole('button', { name: 'Map' }).click();
      await expect(site.locator('svg.mapsvg')).toBeVisible();
      await expect(site.getByRole('button', { name: 'Lecture flowchart' })).toHaveCount(0);
      await site.getByRole('button', { name: 'Close' }).click();
      await site.locator('.opt', { hasText: 'FEV₁/FVC ratio (actual value)' }).click();
      await site.getByRole('button', { name: 'Choose a corridor' }).click();
      await site.locator('.opt.door', { hasText: '≥ 75%' }).click();
      await expect(site.locator('#panel')).toContainText('Question 1 of 2', { timeout: 30_000 });
      await expect(site.locator('#stepName')).toContainText('Junction 2');
    },
  },
  {
    title: 'Quiz show',
    files: ['index.html', 'questions.js', 'quiz.js', 'style.css'],
    prompt: /^Fill this quiz show with questions from my notes below\./,
    async play(site: FrameLocator) {
      await site.getByRole('button', { name: 'Start the show' }).click();
      await expect(site.locator('#question')).toContainText('Placeholder question 1');
      await site.getByRole('button', { name: 'A. Right answer' }).click();
      await expect(site.locator('#feedback')).toContainText('Correct!');
      await expect(site.locator('#score')).not.toHaveText('0');
      await site.getByRole('button', { name: 'Next question' }).click();
      await site.getByRole('button', { name: 'A. Wrong answer' }).click();
      await expect(site.locator('#feedback')).toContainText('Not this one.');
      await expect(site.locator('#options .right')).toHaveText('B. Right answer');
      await site.getByRole('button', { name: 'Next question' }).click();
      await site.getByRole('button', { name: '50:50' }).click();
      await expect(site.locator('#options button:disabled')).toHaveCount(2);
      await site.getByRole('button', { name: 'C. Right answer' }).click();
      await site.getByRole('button', { name: 'See my score' }).click();
      await expect(site.locator('#summary')).toHaveText('2 of 3 right.');
      await site.getByRole('button', { name: 'Play again' }).click();
      await expect(site.locator('#question')).toContainText('Placeholder question 1');
    },
  },
  {
    title: 'Flashcards',
    files: ['index.html'],
    prompt: /^Replace the sample cards with cards made from my notes below\./,
    async play(site: FrameLocator) {
      await expect(site.getByRole('heading', { name: 'Neuro pharm & middle ear' })).toBeVisible();
      await expect(site.locator('#count')).toHaveText('Card 1 of 51 · 0 of 51 known');
      await site.locator('#card').click();
      await expect(site.locator('#card')).toHaveClass(/flip/);
      await site.getByRole('button', { name: 'Got it' }).click();
      await expect(site.locator('#count')).toHaveText('Card 2 of 51 · 1 of 51 known');
      await expect(site.locator('#card')).not.toHaveClass(/flip/);
      await site.getByLabel('Shuffle').check();
      await expect(site.locator('#list')).not.toBeEmpty();
    },
  },
  {
    title: 'Escape room',
    files: ['index.html', 'puzzles.js', 'room.js', 'style.css'],
    prompt: /^Fill this escape room with puzzles from my notes below\./,
    async play(site: FrameLocator) {
      await site.getByRole('button', { name: 'Enter the room' }).click();
      await site.getByRole('button', { name: 'Door' }).click();
      await expect(site.locator('#note')).toContainText('The door is locked. You have 0 of 3 keys.');
      await site.getByRole('button', { name: 'Bookshelf' }).click();
      await site.getByRole('button', { name: 'Hint' }).click();
      await expect(site.locator('#says')).toContainText('Hint: Placeholder hint 1');
      await site.getByLabel(/Placeholder question 1/).fill('wrong');
      await site.getByRole('button', { name: 'Try it' }).click();
      await expect(site.locator('#says')).toContainText('That is not it.');
      for (const [object, answer] of [['Bookshelf', ' OPEN '], ['Desk drawer', 'key'], ['Picture frame', 'door']] as const) {
        if (object !== 'Bookshelf') await site.getByRole('button', { name: object }).click();
        await site.getByLabel(/Placeholder question/).fill(answer);
        if (object === 'Desk drawer') await site.getByLabel(/Placeholder question/).press('Enter');
        else await site.getByRole('button', { name: 'Try it' }).click();
        await expect(site.getByRole('button', { name: `${object} (solved)` })).toBeDisabled();
      }
      await expect(site.locator('#keys')).toHaveText('3');
      await site.getByRole('button', { name: 'Door' }).click();
      await expect(site.getByRole('heading', { name: 'You escaped' })).toBeVisible();
    },
  },
] as const;

for (const t of TEMPLATES) {
  test(`${t.title} opens as a new site with its files and its message unsent, and plays with no console error`, async ({ page }, info) => {
    await connect(page);
    // The error list is what the coder reads. Uncaught errors are checked too, except the one fixtures.ts causes: its init script reads localStorage in every frame, the sandboxed one included.
    const uncaught: string[] = [];
    page.on('pageerror', (e) => /'localStorage' property/.test(e.message) || uncaught.push(e.message));
    let sent = 0;
    await page.route('https://api.anthropic.com/**', (route) => (sent++, route.abort()));
    await page.goto('#/playground');
    await expect(page.getByRole('heading', { name: 'Or start from a template' })).toBeVisible();
    await page.screenshot({ path: `.audit/shots/gallery-${info.project.name}.png`, fullPage: true });
    await page.getByRole('button', { name: `Start with ${t.title}` }).click();

    await expect(page.getByRole('heading', { level: 1 })).toHaveText(t.title);
    await expect(page.locator('.turns')).toContainText(`This is the ${t.title} template.`);
    await expect(page.locator('.rows .path')).toHaveCount(t.files.length);
    expect(await sorted(page)).toEqual([...t.files]);
    await expect(page.getByLabel('Describe the site or the change')).toHaveValue(t.prompt);
    await expect(page.locator('iframe[title="Site preview"]')).toBeVisible();
    await page.screenshot({ path: `.audit/shots/template-${t.title}-opened-${info.project.name}.png`, fullPage: true });

    await t.play(frameOf(page));
    await page.screenshot({ path: `.audit/shots/template-${t.title}-played-${info.project.name}.png`, fullPage: true });
    // The page itself must not scroll sideways, and neither may the site in its frame.
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width);
    expect(await frameOf(page).locator('html').evaluate((el) => el.scrollWidth <= innerWidth)).toBe(true);
    expect(sent).toBe(0);
    expect(uncaught).toEqual([]);
    await expect(page.locator('.errors')).toHaveCount(0);

    await page.reload();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(t.title);
    expect(await sorted(page)).toEqual([...t.files]);
  });
}

test('the labyrinth’s placeholder stage plays through to its exit with reduced motion, with no console error', async ({ page }) => {
  await connect(page);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('#/playground');
  await page.getByRole('button', { name: 'Start with PFT labyrinth' }).click();
  const site = frameOf(page);
  await site.getByRole('button', { name: 'Play', exact: true }).click();
  await site.locator('.scard').first().click();
  for (const [value, door] of [['FEV₁/FVC ratio (actual value)', '≥ 75%'], ['FVC % predicted', '≥ 80%'], ['FEF₂₅₋₇₅% (% predicted)', '≥ 65%']] as const) {
    await site.locator('.opt', { hasText: value }).click();
    // Three right answers in a row offer a booster, which covers the page until one is chosen.
    if (value.startsWith('FVC')) await site.locator('.boostbtn[data-b="immune"]').click();
    await site.getByRole('button', { name: 'Choose a corridor' }).click();
    await site.locator('.opt.door', { hasText: door }).click();
  }
  await expect(site.locator('#endCard')).toContainText('Placeholder exit', { timeout: 30_000 });
  await expect(site.locator('#endCard')).toContainText('Case diagnosis: Placeholder');
  await expect(page.locator('.errors')).toHaveCount(0);
});

test('a second template opens as its own site beside the first, and the message the person sends reaches the coder with the files', async ({ page }) => {
  await connect(page);
  const bodies: string[] = [];
  await page.route('https://api.anthropic.com/**', (route) => {
    bodies.push(route.request().postData() ?? '');
    const questions = `const QUESTIONS = [{ category: 'Capitals', question: 'What is the capital of France?', options: ['Paris', 'Lyon', 'Nice', 'Lille'], answer: 0, source: 'My notes, line 1' }];`;
    return route.fulfill({ json: claudeJson({ write: [{ path: 'questions.js', content: questions }], remove: [], libraries: [], summary: 'Wrote one question.' }), headers: CORS });
  });
  await page.goto('#/playground');
  await page.getByRole('button', { name: 'Start with Flashcards' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Flashcards');
  await page.getByRole('button', { name: 'New site' }).click();
  const box = page.getByLabel('Describe the site or the change');
  await expect(box).toHaveValue('');
  // Notes typed before a template is picked stay, under the template's "My notes:".
  await box.fill('The capital of France is Paris.');
  await page.getByRole('button', { name: 'Start with Quiz show' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Quiz show');
  await expect(page.getByLabel('Saved sites').locator('option')).toHaveText(['Quiz show', 'Flashcards']);

  const prompt = await box.inputValue();
  expect(prompt).toMatch(/^Fill this quiz show with questions from my notes below\.[\s\S]*My notes:\n\nThe capital of France is Paris\.$/);
  await page.getByRole('button', { name: 'Send' }).click();
  await expect(page.locator('.turns')).toContainText('Wrote one question.');
  await expect(frameOf(page).getByRole('button', { name: 'Start the show' })).toBeVisible();
  const asked = (JSON.parse(bodies[0]!) as { messages: Array<{ content: Array<{ text: string }> }> }).messages[0]!.content[0]!.text;
  for (const seen of ['Placeholder question 1', 'quiz.js', prompt.trim(), 'The capital of France is Paris.']) expect(asked).toContain(seen);
  await frameOf(page).getByRole('button', { name: 'Start the show' }).click();
  await expect(frameOf(page).locator('#question')).toHaveText('What is the capital of France?');
  await expect(page.locator('.errors')).toHaveCount(0);
});
