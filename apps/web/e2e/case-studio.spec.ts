import { readFileSync } from 'node:fs';
import { type Page, expect, test } from '@playwright/test';
import { CORS, claudeJson, connect, deckPdf, geminiJson } from './fixtures.ts';

test.setTimeout(120_000);

const CASE_TEXT = 'A 65-year-old man presents with acute cold painful right leg and absent dorsalis pedis pulse.';

const PLAN = {
  title: 'Acute limb ischemia',
  lede: 'Read the case, spot the findings and build the mechanism.',
  cover: { t: 15, say: 'Welcome to our case presentation on acute limb ischemia.' },
  sections: ['The case', 'Mechanism', 'Take-home'],
  flow: [{ source: 'f1', page: 2 }],
  slides: [
    { id: 'tap', kind: 'tap', sec: 0, t: 30, tag: 'Case findings', idea: 'Tap the signs of ischemia.', pages: [{ source: 'case', page: 1 }] },
    { id: 'q1', kind: 'poll', sec: 0, t: 45, tag: 'Cause', idea: 'Ask the most likely source.', pages: [{ source: 'case', page: 1 }, { source: 'f1', page: 2 }] },
    { id: 'f1', kind: 'flowpoll', sec: 1, t: 45, tag: 'Mechanism', idea: 'Reveal tissue ischemia.', pages: [{ source: 'f1', page: 2 }] },
    { id: 'tr1', kind: 'trace', sec: 1, t: 30, tag: 'Trace', idea: 'Trace cold leg back to occlusion.', pages: [{ source: 'f1', page: 2 }] },
    { id: 'end', kind: 'concept', sec: 2, t: 25, tag: 'Take-home', idea: 'Key points to remember.', pages: [{ source: 'f1', page: 2 }] },
    { id: 'recall', kind: 'recall', sec: 2, t: 0, tag: 'Recall', bonus: true, idea: 'Rebuild the flowchart.', pages: [{ source: 'f1', page: 2 }] },
  ],
};

const FLOW = {
  flow: {
    nodes: {
      occl: { t: 'Arterial occlusion', col: '2 / 6', hot: true },
      isch: { t: 'Tissue ischemia', sub: 'Cold painful leg', col: '2 / 6' },
    },
    rows: [['occl'], ['isch']],
    edges: [['occl', 'isch']],
    order: ['occl', 'isch'],
  },
  cites: [{ source: 'f1', page: 2 }],
};

const SLIDES: Record<string, unknown> = {
  tap: {
    slide: {
      id: 'tap', kind: 'tap', sec: 1, t: 30, tag: 'Case findings',
      say: 'Tap the key ischemic findings in this case.',
      title: 'Spot the findings',
      text: 'A [[65-year-old man]] presents with [[+acute cold painful right leg]] and [[+absent dorsalis pedis pulse]].',
      why: ['Acute cold pain and absent pulse point to arterial occlusion.'],
    },
    cites: [{ source: 'case', page: 1 }],
  },
  q1: {
    slide: {
      id: 'q1', kind: 'poll', sec: 1, t: 45, tag: 'Cause',
      say: 'Ask the class for the main mechanism.',
      q: 'Which vessel problem best explains this presentation?',
      o: ['Arterial occlusion', 'Venous valve reflux'],
      a: 0,
      why: ['<b>Arterial occlusion</b> stops distal perfusion and causes absent pulse.'],
    },
    cites: [{ source: 'case', page: 1 }, { source: 'f1', page: 2 }],
  },
  f1: {
    slide: {
      id: 'f1', kind: 'flowpoll', sec: 2, t: 45, tag: 'Mechanism',
      say: 'Connect arterial occlusion to tissue ischemia.',
      known: ['occl'], reveals: ['isch'],
      q: 'What follows acute arterial occlusion?',
      o: ['Tissue ischemia', 'Increased capillary flow'],
      a: 0,
      why: ['Reduced arterial blood flow produces tissue ischemia.'],
    },
    cites: [{ source: 'f1', page: 2 }],
  },
  tr1: {
    slide: {
      id: 'tr1', kind: 'trace', sec: 2, t: 30, tag: 'Trace',
      say: 'Trace each sign back to the occlusion.',
      title: 'Trace the signs',
      traces: [{ t: 'Cold leg', path: ['occl', 'isch'], line: 'Arterial occlusion → tissue ischemia → cold leg', note: 'Loss of arterial inflow cools the limb.' }],
    },
    cites: [{ source: 'f1', page: 2 }],
  },
  end: {
    slide: {
      id: 'end', kind: 'concept', sec: 3, t: 25, tag: 'Take-home',
      say: 'Review the key take-home message.',
      title: 'Take-home points',
      body: [{ block: 'list', style: 'takehome', items: ['Recognize {{arterial occlusion}} early from cold pain and absent pulse.'] }],
    },
    cites: [{ source: 'f1', page: 2 }],
  },
  recall: {
    slide: {
      id: 'recall', kind: 'recall', sec: 5, t: 0, tag: 'Recall', bonus: true,
      say: 'Rebuild the mechanism from memory.',
      title: 'Rebuild the mechanism',
    },
    cites: [{ source: 'f1', page: 2 }],
  },
};

function caseRoutes(page: Page, contradict: boolean) {
  return Promise.all([
    page.route('https://api.anthropic.com/**', async (route) => {
      const raw = route.request().postData() ?? '';
      let reply: unknown;
      if (raw.includes('You find credible web pages')) reply = { content: [{ type: 'text', text: 'Opened no external web pages.' }] };
      else if (raw.includes('Plan the case presentation.')) reply = PLAN;
      else if (raw.includes('Write the mechanism flowchart.')) reply = FLOW;
      else {
        const id = /Write slide ([\w-]+),/.exec(raw)?.[1] ?? 'tap';
        reply = SLIDES[id];
      }
      if (raw.includes('You find credible web pages')) {
        await route.fulfill({
          json: { id: 'msg_web', type: 'message', role: 'assistant', model: 'claude-opus-5-5', content: [{ type: 'text', text: 'Course files are sufficient.' }], stop_reason: 'end_turn', stop_details: null, usage: { input_tokens: 100, output_tokens: 20 } },
          headers: CORS,
        });
        return;
      }
      await route.fulfill({ json: claudeJson(reply), headers: CORS });
    }),
    page.route('https://generativelanguage.googleapis.com/**', async (route) => {
      const claims = [...(route.request().postData() ?? '').matchAll(/- claim ([^\s:\\]+)[^:]*: (.*?)(?=\\n|$)/g)].map((m) => ({ id: m[1]!, text: m[2]! }));
      const verdicts = claims.map((c) =>
        contradict && c.id === 'q1.why.0'
          ? { claim: c.id, verdict: 'contradicted', rationale: 'Clarify distal arterial perfusion.', quote: null, fix: '<b>Arterial occlusion</b> abruptly halts distal arterial perfusion.' }
          : { claim: c.id, verdict: 'supported', rationale: 'The cited source supports it.', quote: null, fix: null },
      );
      await route.fulfill({ json: geminiJson({ verdicts }), headers: CORS });
    }),
  ]);
}

test('builds a case, previews student and tutor views, reviews a flag to unlock the gate, and round-trips a Job ZIP', async ({ page, browser }) => {
  await connect(page);
  await caseRoutes(page, true);

  await page.goto('#/case');
  await page.getByLabel('Course or activity').fill('CVS I · Case 4');
  await page.getByLabel('Case text (verbatim)').fill(CASE_TEXT);
  await page.getByLabel('Course files (PDF)').setInputFiles({ name: 'Microcirculation.pdf', mimeType: 'application/pdf', buffer: await deckPdf(browser) });
  await page.getByLabel('Target duration in minutes (optional)').fill('5');
  await page.getByRole('button', { name: 'Build the case' }).click();

  await expect(page.locator('.step.done')).toHaveCount(5, { timeout: 60_000 });
  await expect(page.locator('h1')).toHaveText('Acute limb ischemia');
  await expect(page.getByRole('status')).toHaveText('Publishing stays locked until the high-severity flag is approved, edited or rejected.');
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);

  // Student deck preview: answers stay hidden until tapped.
  const studentPopup = page.waitForEvent('popup');
  await page.getByRole('button', { name: 'Preview student deck' }).click();
  const student = await studentPopup;
  await expect(student.locator('#stage h1')).toHaveText('Acute limb ischemia');
  await student.evaluate(() => (window as unknown as { Deck: { go(id: string): void } }).Deck.go('q1'));
  await expect(student.locator('#stage .explain.on')).toHaveCount(0);
  await student.close();

  // Tutor view preview: answers and SAY script are visible.
  const tutorPopup = page.waitForEvent('popup');
  await page.getByRole('button', { name: 'Preview tutor view' }).click();
  const tutor = await tutorPopup;
  await tutor.evaluate(() => (window as unknown as { Deck: { go(id: string): void } }).Deck.go('q1'));
  await expect(tutor.locator('#stage .explain.on')).toContainText('Answer A · Arterial occlusion');
  await expect(tutor.locator('#say')).toContainText('Ask the class for the main mechanism.');
  await tutor.close();

  // Review screen: approve the high-severity flag, watch the tutor preview update, and unlock the gate.
  await page.getByRole('link', { name: 'Review 1 flag' }).click();
  await expect(page.locator('.flag')).toHaveCount(1);
  await expect(page.getByRole('status')).toContainText('Publishing stays locked');
  await page.getByRole('button', { name: 'Approve fix' }).click();
  await expect(page.locator('.flag').first()).toContainText('Approved');
  await expect(page.getByText('Every high-severity flag has a decision, so the case can be published.')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);

  await page.locator('.crumbs').getByRole('link', { name: 'Case presentation' }).click();
  await expect(page.getByRole('link', { name: 'See the Review' })).toBeVisible();
  await expect(page.getByText('Publishing stays locked')).toHaveCount(0);

  // Library lists the Case Job and exports/imports it as a Job ZIP.
  await page.goto('#/');
  await expect(page.locator('.row', { hasText: 'Acute limb ischemia' })).toContainText('Case · 5 of 5 Stages done · 1 of 1 flags reviewed');
  const dl = page.waitForEvent('download', (d) => d.suggestedFilename().endsWith('.knowsis.zip'));
  await page.getByRole('button', { name: 'Export ZIP of Acute limb ischemia' }).click();
  const zipPath = (await (await dl).path())!;
  const zipBytes = readFileSync(zipPath);

  page.once('dialog', (dialog) => dialog.accept());
  await page.locator('input[type="file"][accept*=".zip"]').setInputFiles({ name: 'case.knowsis.zip', mimeType: 'application/zip', buffer: zipBytes });
  await expect(page.getByRole('status')).toContainText('Imported the case "Acute limb ischemia"');
  await page.locator('.row', { hasText: 'Acute limb ischemia' }).getByRole('link', { name: 'Open' }).click();
  await expect(page.locator('h1')).toHaveText('Acute limb ischemia');
});
