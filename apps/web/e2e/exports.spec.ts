import { readFileSync } from 'node:fs';
import { expect } from '@playwright/test';
import { CORS, DECK, anthropicRouter, connect, deckPdf, geminiRouter, test } from './fixtures.ts';

test.setTimeout(90_000);

test('turns the handout into an Anki deck: a file to import, or straight into Anki with slide images', async ({ page, browser }) => {
  await connect(page);
  await page.route('https://generativelanguage.googleapis.com/**', geminiRouter(DECK));
  await page.route('https://api.anthropic.com/**', anthropicRouter({ 2: 'Lead inhibits [[⟨ALA synthase⟩]] (contradict).' }, ['G cells', 'I cells', 'S cells', 'D cells']));

  // A stand-in AnkiConnect that is closed at first, then answers every action the push makes.
  let ankiOpen = false;
  const actions: Array<{ action: string; params?: Record<string, unknown> }> = [];
  await page.route('http://127.0.0.1:8765/**', async (route) => {
    if (!ankiOpen) return route.abort('connectionrefused');
    const call = JSON.parse(route.request().postData() ?? '{}') as { action: string; version: number; params?: Record<string, unknown> };
    expect(call.version).toBe(6);
    actions.push({ action: call.action, ...(call.params ? { params: call.params } : {}) });
    const results: Record<string, unknown> = {
      version: 6, modelFieldNames: ['Text', 'Back Extra'], createDeck: 1, storeMediaFile: call.params?.filename,
      addNotes: [11, 12, 13, 14], findCards: [99], setSpecificValueOfCard: [true],
    };
    return route.fulfill({ json: { result: results[call.action] ?? null, error: null }, headers: CORS });
  });

  await page.goto('#/handout');
  await page.getByLabel('Lecture PDF', { exact: true }).setInputFiles({ name: 'heme_metabolism_2026.pdf', mimeType: 'application/pdf', buffer: await deckPdf(browser) });
  await page.getByRole('button', { name: 'Start the handout' }).click();
  await page.getByRole('link', { name: 'Review 1 flag' }).click({ timeout: 60_000 });

  await page.getByRole('button', { name: 'Exports' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByLabel('Anki deck name')).toHaveValue('Heme metabolism');
  await expect(dialog.getByRole('status').filter({ hasText: 'cards can carry' })).toContainText('cards can carry the errors');

  // The question bank: the three Check items fit the game; the summary's open questions do not.
  const bankFile = page.waitForEvent('download', (d) => d.suggestedFilename() === 'heme-metabolism-question-bank.csv');
  await dialog.getByRole('button', { name: 'Download question bank (.csv)' }).click();
  const bank = readFileSync((await (await bankFile).path())!, 'utf8').trimEnd().split('\r\n');
  expect(bank).toEqual([
    'Category,Text,Choice1,Choice2,Choice3,Choice4,CorrectIndex,ImageId,Explanation',
    'Heme structure and roles,Check 1?,G cells,I cells,S cells,D cells,2,,From the slide.',
    'Synthesis and its rate-limiting step,Check 2?,G cells,I cells,S cells,D cells,2,,From the slide.',
    'Porphyrias and lead poisoning,Check 3?,G cells,I cells,S cells,D cells,2,,From the slide.',
  ]);
  await expect(dialog.getByRole('status').filter({ hasText: 'questions saved' })).toContainText('3 questions saved. Left out: “Quiz: One?” (it has no answer options)');

  // The import file: one line per topic, keyed by printed slides (slide 5 was hidden), then the summary layer.
  const file = page.waitForEvent('download', (d) => d.suggestedFilename() === 'heme-metabolism-anki.txt');
  await dialog.getByRole('button', { name: 'Download for import (.txt)' }).click();
  const lines = readFileSync((await (await file).path())!, 'utf8').trimEnd().split('\n');
  expect(lines.map((l) => /^"(\[[^\]]+\])/.exec(l)?.[1])).toEqual(['[003-002]', '[006-004]', '[008-007]', '[sum, 002]']);
  expect(lines[0]).toBe(
    `"[003-002] Heme metabolism:<br><b>Heme structure and roles</b><br><br><b>Part 1</b><br><br>- Point 1 with {{c1::<u>term 1</u>}} and {{c1::<u>cue 1</u>}}.<br>";"<font color='#55aaff'>Heme metabolism lecture, slides 2–3</font>";"hememetabolism"`,
  );
  expect(lines[3]).toContain('Quiz: One? --> One<br>Think: Two? --> Two</font>";"hememetabolism summary"');
  for (const line of lines) expect(line.split('";"')).toHaveLength(3);

  // Anki closed: the screen says how to get AnkiConnect, and nothing is half-added.
  await dialog.getByRole('button', { name: 'Send to Anki' }).click();
  await expect(dialog.getByRole('alert')).toContainText('AnkiConnect add-on (code 2055492159)');

  ankiOpen = true;
  await dialog.getByRole('button', { name: 'Send to Anki' }).click();
  await expect(dialog.getByRole('status').filter({ hasText: 'Added' })).toHaveText('Added 4 notes to “Heme metabolism”.');
  expect(actions.map((a) => a.action)).toEqual([
    'version', 'modelFieldNames', 'createDeck',
    ...Array(6).fill('storeMediaFile'),
    'addNotes', 'findCards', 'setSpecificValueOfCard',
  ]);
  const stored = actions.filter((a) => a.action === 'storeMediaFile').map((a) => a.params!);
  expect(stored.map((p) => p.filename)).toEqual(['heme-002.jpg', 'heme-003.jpg', 'heme-004.jpg', 'heme-006.jpg', 'heme-007.jpg', 'heme-008.jpg']);
  expect(stored.every((p) => String(p.data).startsWith('/9j/'))).toBe(true);
  const added = actions.find((a) => a.action === 'addNotes')!.params!.notes as Array<{ deckName: string; modelName: string; fields: Record<string, string>; tags: string[]; options: unknown }>;
  expect(added).toHaveLength(4);
  expect(added[0]).toMatchObject({ deckName: 'Heme metabolism', modelName: 'Cloze', tags: ['hememetabolism'], options: { allowDuplicate: false, duplicateScope: 'deck' } });
  expect(added[0]!.fields['Back Extra']).toBe("<font color='#55aaff'>Heme metabolism lecture, slides 2–3<br><br><img src='heme-002.jpg'><img src='heme-003.jpg'></font>");
  expect(added[3]!.tags).toEqual(['hememetabolism', 'summary']);
  expect(actions.at(-2)!.params).toEqual({ query: 'deck:"Heme metabolism" tag:summary' });
  expect(actions.at(-1)!.params).toEqual({ card: 99, keys: ['flags'], newValues: [6] });
});
