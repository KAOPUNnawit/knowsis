import type { Answer, Gateway, Part, PdfPage } from '@knowsis/ai';
import { z } from 'zod';
import { type LectureSource, NO_SUCH_PAGES, type Numbering, hasPages, labelOf } from './source.ts';

export const TopicPlan = z.object({
  /** What the title page prints, for the cover; null when it prints nothing usable. */
  lecture: z
    .object({ title: z.string().min(1), course: z.string().nullable(), lecturer: z.string().nullable(), date: z.string().nullable() })
    .nullable(),
  topics: z
    .array(z.object({ title: z.string().min(1), from: z.number().int(), to: z.number().int() }))
    .min(1),
  skipped: z.array(z.object({ page: z.number().int(), reason: z.string().min(1) })),
});
export type TopicPlan = z.infer<typeof TopicPlan>;
export type Topic = TopicPlan['topics'][number];

// From the handout prompt: a page holds at most four landscape lecture pages, or two portrait ones.
const MAX_LANDSCAPE = 4;
const MAX_PORTRAIT = 2;

/** Stage 1 rules as code. Returns each broken rule as a sentence the planner can act on; empty means the plan holds. */
export function checkTopicPlan(plan: TopicPlan, source: LectureSource): string[] {
  const problems: string[] = [];
  const owner = new Map<number, string>();
  const claim = (page: number, who: string) => {
    if (page < 1 || page > source.pageCount) problems.push(`${who} names PDF page ${page}, but the PDF has ${source.pageCount} pages.`);
    else if (owner.has(page)) problems.push(`PDF page ${page} is in both ${owner.get(page)} and ${who}. Every page belongs to exactly one topic or is skipped.`);
    else owner.set(page, who);
  };
  let last = 0;
  plan.topics.forEach((topic, i) => {
    const who = `topic ${i + 1} ("${topic.title}")`;
    if (topic.from > topic.to) problems.push(`${who} runs backwards, from page ${topic.from} to ${topic.to}.`);
    if (topic.from <= last) problems.push(`${who} starts at page ${topic.from}, before the previous topic ends. Keep the lecture's order.`);
    last = Math.max(last, topic.to);
    for (let page = topic.from; page <= topic.to; page++) claim(page, who);
    const pages = source.pages.filter((p) => p.page >= topic.from && p.page <= topic.to);
    const limit = pages.every((p) => p.landscape) ? MAX_LANDSCAPE : MAX_PORTRAIT;
    if (pages.length > limit) {
      problems.push(`${who} has ${pages.length} pages, but a handout page holds at most ${limit}. Split it at a subtopic boundary.`);
    }
  });
  for (const { page } of plan.skipped) claim(page, 'the skip list');
  const missing = source.pages.map((p) => p.page).filter((page) => !owner.has(page));
  if (missing.length) problems.push(`PDF pages ${missing.join(', ')} are in no topic and not skipped.`);
  const titles = plan.topics.map((t) => t.title.trim().toLowerCase());
  const repeated = titles.filter((t, i) => titles.indexOf(t) !== i);
  if (repeated.length) problems.push(`Topic titles repeat (${[...new Set(repeated)].join('; ')}). Give each topic a specific title.`);
  return problems;
}

const SYSTEM = `You are an expert medical educator planning a follow-along lecture handout.
Accuracy outranks coverage: never invent anything that is not on the lecture's pages.

Make the topic plan:
- A topic is a run of consecutive PDF pages that teaches one idea. Keep the lecture's order exactly; never move a page out of order.
- Every page belongs to exactly one topic, or is skipped. Skip only pages with nothing examinable: the title page, an outline, section dividers, references, a thank-you page. Give the reason for each skip.
- Fold a content-light page (an unlabelled picture, a page with one line, a diagram that illustrates the page before it) into the topic it belongs with. Never skip it.
- Never split a page between topics.
- A handout page shows at most 4 landscape lecture pages (2 portrait). A topic with more pages becomes two topics, split at a subtopic boundary.
- Give each topic a specific title in English. Never repeat the lecture title.
- Refer to pages by their PDF page number (counting the first page as 1), not by the printed slide number.
- Also copy from the title page, exactly as printed, the lecture title, the course or block, the lecturer and the date. Use null for any it does not print.`;

/** Stage 1: the planner Role returns the topic plan; code checks it and sends broken rules back, at most twice. A plan that still names pages the lecture lacks stops the Stage. */
export async function planTopics(
  gateway: Gateway,
  input: { source: LectureSource; numbering: Numbering; pdf: Uint8Array; image: (page: number) => Promise<Uint8Array> },
): Promise<{ plan: TopicPlan; problems: string[]; answers: Answer<TopicPlan>[] }> {
  const { source, numbering } = input;
  const pages: PdfPage[] = [];
  for (const p of source.pages) pages.push({ page: p.page, text: p.text, image: await input.image(p.page) });
  const table = source.pages
    .map((p) => `PDF page ${p.page} · ${numbering.source === 'slides' ? `slide ${labelOf(numbering, p.page)}` : 'no printed number'} · ${p.landscape ? 'landscape' : 'portrait'}`)
    .join('\n');
  const base: Part[] = [
    { type: 'pdf', data: input.pdf, name: source.name, pages },
    { type: 'text', text: `The lecture PDF "${source.name}" has ${source.pageCount} pages:\n${table}` },
  ];
  const answers: Answer<TopicPlan>[] = [];
  let plan: TopicPlan | undefined;
  let problems: string[] = [];
  for (let attempt = 0; attempt < 3; attempt++) {
    const repair: Part[] = plan
      ? [{ type: 'text', text: `Your last plan broke these rules:\n- ${problems.join('\n- ')}\n\nYour last plan:\n${JSON.stringify(plan)}\n\nReturn the whole corrected plan.` }]
      : [{ type: 'text', text: 'Return the topic plan.' }];
    const answer = await gateway.generate({ role: 'planner', task: 'handout.plan', schema: TopicPlan, system: SYSTEM, content: [...base, ...repair] });
    answers.push(answer);
    plan = answer.data;
    problems = checkTopicPlan(plan, source);
    if (problems.length === 0) break;
  }
  if (!plan!.topics.every((t) => hasPages(source, t.from, t.to))) throw new Error(NO_SUCH_PAGES);
  return { plan: plan!, problems, answers };
}
