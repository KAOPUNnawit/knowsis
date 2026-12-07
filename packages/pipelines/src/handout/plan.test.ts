import { type GenerateRequest, recordedGateway } from '@knowsis/ai';
import { describe, expect, it } from 'vitest';
import { HandoutJob, logAnswers, newHandoutJob, nextStage, runHandout } from './job.ts';
import { decideNumbering, readNumbering } from './numbering.ts';
import { type TopicPlan, checkTopicPlan, planTopics } from './plan.ts';
import { type LectureSource, rangeLabel } from './source.ts';

// A heme metabolism deck: a title page with no number, then slides 2–4 and 6–9. Slide 5 was hidden before export.
const PRINTED = [null, '2', '3', '4', '6', '7', '8', '9'];
const TEXT = ['Heme metabolism', 'Heme structure', 'Roles of heme', 'ALA synthase', 'ALA dehydratase', 'Porphyrias', 'Lead poisoning', 'References'];
const deck: LectureSource = {
  id: 'src-1',
  name: 'heme_metabolism_2026.pdf',
  pageCount: 8,
  pages: TEXT.map((text, i) => ({ page: i + 1, text, landscape: true })),
};
const image = async (page: number) => new Uint8Array([page]);
const pdf = async () => new Uint8Array([37, 80, 68, 70]);
const readings = (pages: number[]) => ({ pages: pages.map((page) => ({ page, printed: PRINTED[page - 1] ?? null })) });
const pagesAsked = (req: GenerateRequest<unknown>) =>
  req.content.flatMap((p) => (p.type === 'text' ? [...p.text.matchAll(/^PDF page (\d+):$/gm)].map((m) => Number(m[1])) : []));
const goodPlan: TopicPlan = {
  lecture: { title: 'Heme metabolism', course: 'Hematology · Year 2', lecturer: null, date: null },
  topics: [
    { title: 'Heme structure and roles', from: 2, to: 3 },
    { title: 'Synthesis and its rate-limiting step', from: 4, to: 5 },
    { title: 'Porphyrias and lead poisoning', from: 6, to: 7 },
  ],
  skipped: [
    { page: 1, reason: 'Title page' },
    { page: 8, reason: 'References' },
  ],
};

describe('numbering', () => {
  it('keeps the gap a hidden slide leaves and names the page with no number', async () => {
    const gateway = recordedGateway({ 'handout.numbers': (req) => readings(pagesAsked(req)) });
    const { numbering } = await readNumbering(gateway, deck, image);
    expect(numbering.source).toBe('slides');
    expect(numbering.unreadable).toEqual([1]);
    expect(rangeLabel(numbering, 4, 5)).toBe('s4–6');
    expect(numbering.doubts).toEqual([]);
    expect(gateway.calls.every((c) => c.role === 'vision')).toBe(true);
  });

  it('reads long decks in batches of ten page images', async () => {
    const long: LectureSource = { ...deck, pageCount: 25, pages: Array.from({ length: 25 }, (_, i) => ({ page: i + 1, text: '', landscape: true })) };
    const gateway = recordedGateway({ 'handout.numbers': (req) => ({ pages: pagesAsked(req).map((page) => ({ page, printed: String(page) })) }) });
    await readNumbering(gateway, long, image);
    expect(gateway.calls.map(pagesAsked)).toEqual([
      [1, 2, 3, 4, 5, 6, 7, 8, 9, 10],
      [11, 12, 13, 14, 15, 16, 17, 18, 19, 20],
      [21, 22, 23, 24, 25],
    ]);
    expect(gateway.calls[0]!.content.filter((p) => p.type === 'image')).toHaveLength(10);
  });

  it('uses PDF page numbers when the slides print none', () => {
    const numbering = decideNumbering(4, new Map([[1, null], [2, null], [3, '3'], [4, null]]));
    expect(numbering.source).toBe('pages');
    expect(rangeLabel(numbering, 2, 4)).toBe('p. 2–4');
  });

  it('doubts a slide number that goes backwards', () => {
    const numbering = decideNumbering(4, new Map([[1, '1'], [2, '2'], [3, '12'], [4, '4']]));
    expect(numbering.doubts).toHaveLength(1);
    expect(numbering.doubts[0]).toContain('PDF page 4');
  });
});

describe('topic plan checks', () => {
  it('accepts a plan where every page is in one topic or skipped', () => {
    expect(checkTopicPlan(goodPlan, deck)).toEqual([]);
  });

  it.each([
    ['a page left out', { ...goodPlan, skipped: [{ page: 1, reason: 'Title page' }] }, /PDF pages 8 are in no topic/],
    ['a page in two places', { ...goodPlan, skipped: [...goodPlan.skipped, { page: 3, reason: 'Divider' }] }, /PDF page 3 is in both/],
    ['topics out of order', { ...goodPlan, topics: [goodPlan.topics[1]!, goodPlan.topics[0]!, goodPlan.topics[2]!] }, /before the previous topic ends/],
    ['a topic too long for one page', { lecture: null, topics: [{ title: 'Everything', from: 2, to: 7 }], skipped: goodPlan.skipped }, /has 6 pages, but a handout page holds at most 4/],
    ['a page past the end', { ...goodPlan, skipped: [...goodPlan.skipped, { page: 9, reason: 'Extra' }] }, /the PDF has 8 pages/],
  ])('catches %s', (_, plan, problem) => {
    expect(checkTopicPlan(plan as TopicPlan, deck).join('\n')).toMatch(problem);
  });

  it('allows only two portrait pages on a handout page', () => {
    const portrait = { ...deck, pages: deck.pages.map((p) => ({ ...p, landscape: false })) };
    expect(checkTopicPlan(goodPlan, portrait)).toEqual([]);
    const three = { lecture: null, topics: [{ title: 'Heme', from: 2, to: 4 }, { title: 'Disease', from: 5, to: 7 }], skipped: goodPlan.skipped };
    expect(checkTopicPlan(three, portrait).join('\n')).toMatch(/at most 2/);
  });
});

describe('planner', () => {
  it('sends broken rules back to the planner until the plan holds', async () => {
    const broken = { ...goodPlan, skipped: [{ page: 1, reason: 'Title page' }] };
    const gateway = recordedGateway({ 'handout.plan': [broken, goodPlan] });
    const numbering = decideNumbering(8, new Map(PRINTED.map((v, i) => [i + 1, v])));
    const { plan, problems, answers } = await planTopics(gateway, { source: deck, numbering, pdf: await pdf(), image });
    expect(plan).toEqual(goodPlan);
    expect(problems).toEqual([]);
    expect(answers).toHaveLength(2);
    const retry = gateway.calls[1]!.content.at(-1);
    expect(retry?.type === 'text' && retry.text).toContain('PDF pages 8 are in no topic');
  });

  it.each([['past the end', { from: 7, to: 9 }], ['page 0', { from: 0, to: 1 }], ['backwards', { from: 7, to: 6 }]])('stops at a plan that keeps naming pages the lecture lacks (%s), and plans again on Continue', async (_, range) => {
    const lost = { ...goodPlan, topics: [...goodPlan.topics.slice(0, -1), { title: 'Lost', ...range }] };
    const saved: HandoutJob[] = [];
    const d = { gateway: recordedGateway({ 'handout.numbers': (req) => readings(pagesAsked(req)), 'handout.plan': [lost, lost, lost, goodPlan] }), pdf, image, save: async (j: HandoutJob) => void saved.push(j) };
    await expect(runHandout(newHandoutJob('job', deck), d, 'plan')).rejects.toThrow('named pages that the lecture does not have');
    expect(saved.at(-1)!.done).toEqual(['inventory']);
    expect((await runHandout(saved.at(-1)!, d, 'plan')).plan).toEqual(goodPlan);
  });

  it('keeps a plan that breaks only other rules, and lists them', async () => {
    const untidy = { ...goodPlan, skipped: [{ page: 1, reason: 'Title page' }] };
    const d = { gateway: recordedGateway({ 'handout.numbers': (req) => readings(pagesAsked(req)), 'handout.plan': [untidy, untidy, untidy] }), pdf, image, save: async () => {} };
    const job = await runHandout(newHandoutJob('job', deck), d, 'plan');
    expect(job.issues.map((i) => i.message)).toEqual(['PDF pages 8 are in no topic and not skipped.']);
  });

  it('gives the planner the whole PDF plus each page’s text and image for models without PDF input', async () => {
    const gateway = recordedGateway({ 'handout.plan': [goodPlan] });
    const numbering = decideNumbering(8, new Map(PRINTED.map((v, i) => [i + 1, v])));
    await planTopics(gateway, { source: deck, numbering, pdf: await pdf(), image });
    const part = gateway.calls[0]!.content[0]!;
    expect(part.type).toBe('pdf');
    if (part.type === 'pdf') expect(part.pages.map((p) => [p.page, p.text, p.image?.[0]])).toContainEqual([6, 'Porphyrias', 6]);
  });
});

describe('Job', () => {
  const replies = () => ({
    'handout.numbers': (req: GenerateRequest<unknown>) => readings(pagesAsked(req)),
    'handout.plan': [goodPlan],
  });

  it('saves after every Stage and ends with the plan', async () => {
    const saved: HandoutJob[] = [];
    const job = await runHandout(newHandoutJob('job-1', deck), {
      gateway: recordedGateway(replies()),
      pdf,
      image,
      save: async (j) => void saved.push(j),
    }, 'plan');
    expect(saved.map((j) => j.done)).toEqual([['inventory'], ['inventory', 'plan']]);
    expect(job.plan).toEqual(goodPlan);
    expect(job.log.filter((e) => e.kind === 'call').map((e) => e.stage)).toEqual(['inventory', 'plan']);
  });

  it('resumes a reloaded Job at the next Stage without redoing the last one', async () => {
    let stored: HandoutJob | undefined;
    const save = async (j: HandoutJob) => void (stored = structuredClone(j));
    await runHandout(newHandoutJob('job-2', deck), { gateway: recordedGateway(replies()), pdf, image, save }, 'inventory');
    expect(stored?.done).toEqual(['inventory']);
    expect(nextStage(stored!)).toBe('plan');

    const afterReload = recordedGateway(replies());
    const job = await runHandout(stored!, { gateway: afterReload, pdf, image, save }, 'plan');
    expect(afterReload.calls.map((c) => c.task)).toEqual(['handout.plan']);
    expect(job.done).toEqual(['inventory', 'plan']);
  });

  it('reads back every Job it saved, at every Stage', async () => {
    const saved: HandoutJob[] = [newHandoutJob('job-3', deck)];
    await runHandout(saved[0]!, { gateway: recordedGateway(replies()), pdf, image, save: async (j) => void saved.push(j) }, 'plan');
    for (const job of saved) expect(HandoutJob.parse(JSON.parse(JSON.stringify(job)))).toEqual(job);
  });

  it('logs a fallback when the Role’s model declined', () => {
    const events = logAnswers('plan', [
      {
        data: {},
        model: { provider: 'google', model: 'gemini-4-carbon' },
        fellBack: { from: { provider: 'anthropic', model: 'claude-opus-5-5', effort: 'high' }, by: 'knowsis' },
        usage: { input: 10, output: 5 },
      },
    ], new Date('2026-12-05T08:00:00Z'));
    expect(events.map((e) => e.kind)).toEqual(['fallback', 'call']);
    expect(events[0]!.message).toBe('Claude Opus 5.5 · high effort declined; Knowsis retried it on Gemini 4 Carbon.');
  });
});
