import type { Answer, Gateway, Part } from '@knowsis/ai';
import { z } from 'zod';
import { type LectureSource, pagePicture } from '../handout/source.ts';
import { ONE_FACT_RULE, dotProblems } from '../one-fact.ts';
import type { ConceptCard } from './cards.ts';
import type { Section } from './plan.ts';

/** One section's Thai layers and tutor-only layers, as the deck prompt's "Thai layers" and "Tutor-only layers" set them. */
export const SectionLayers = z.object({
  big: z.string().min(1),
  traps: z.array(z.string().min(1)),
  open: z.string().min(1),
  summary: z.array(z.string().min(1)),
  cards: z.array(
    z.object({
      id: z.string().min(1),
      keyPoints: z.array(z.string().min(1)),
      explain: z.array(z.string().min(1)),
      notes: z.array(z.object({ text: z.string().min(1), settled: z.boolean() })),
      diagram: z.string().nullable(),
      say: z.string().min(1),
    }),
  ),
  questions: z.array(z.object({ id: z.string().min(1), bullets: z.array(z.string().min(1)), say: z.string().nullable() })),
});
export type SectionLayers = z.infer<typeof SectionLayers>;

export const VideoPlan = z.object({
  videos: z.array(z.object({ label: z.string().min(1), sections: z.array(z.string().min(1)).min(1), covers: z.string().min(1), minutes: z.string().min(1) })).min(1),
});
export type VideoPlan = z.infer<typeof VideoPlan>;

/** A question as the layers see it: its deck id, the text shown, whether the video does it, and whether its answer is settled. */
export interface LayerQuestion { id: string; text: string; core: boolean; uncertain: boolean }

const THAI = /[฀-๿]/;
const UNSETTLED = 'อาจเป็นเพราะ';
const span = (n: number, low: number, high: number) => n >= low && n <= high;
const plainLength = (lines: string[]) => lines.join('').replace(/<[^>]+>/g, '').length;
/** A mark the deck keeps (<b>, <i>, <sub>, <sup>) opened more often than closed bolds every line after it. */
const unclosed = (text: string) => ['b', 'i', 'sub', 'sup'].some((tag) => (text.match(new RegExp(`<${tag}>`, 'g'))?.length ?? 0) !== (text.match(new RegExp(`</${tag}>`, 'g'))?.length ?? 0));

/** The layer rules code can check. Each broken rule is a sentence the writer can act on; empty means the layers hold. */
export function checkLayers(layers: SectionLayers, cards: ConceptCard[], questions: LayerQuestion[]): string[] {
  const problems: string[] = [];
  const cardIds = new Set(cards.map((c) => c.id));
  const questionIds = new Set(questions.map((q) => q.id));
  if (!THAI.test(layers.big)) problems.push('The section big picture must be one Thai sentence.');
  if (!span(layers.traps.length, 3, 5) || layers.traps.some((t) => !THAI.test(t))) problems.push('Give 3 to 5 common exam traps, in Thai.');
  if (!span(layers.summary.length, 5, 8)) problems.push('The "Understand it: the 80%" summary has 5 to 8 points, in English.');
  for (const c of layers.cards) {
    if (!cardIds.has(c.id)) problems.push(`Layers name card ${c.id}, which is not a card of this section.`);
    const who = `card ${c.id}`;
    if (!span(c.keyPoints.length, 1, 3) || c.keyPoints.some((k) => !THAI.test(k))) problems.push(`${who}: give 1 to 3 Thai key points.`);
    if (!span(c.explain.length, 3, 5) || c.explain.some((l) => !THAI.test(l))) problems.push(`${who}: the Thai explanation has 3 to 5 short lines.`);
    if (plainLength(c.explain) > 500) problems.push(`${who}: the Thai explanation runs to ${plainLength(c.explain)} characters, past about 400; shorten it.`);
    if (!span(c.notes.length, 3, 5) || c.notes.some((n) => !THAI.test(n.text))) problems.push(`${who}: the tutor notes are 3 to 5 brief Thai bullets.`);
    if (c.notes.some((n) => !n.settled && !n.text.includes(UNSETTLED))) problems.push(`${who}: a tutor note marked unsettled must say ${UNSETTLED}.`);
    if (c.diagram && THAI.test(c.diagram)) problems.push(`${who}: the diagram is plain English and ASCII; Thai marks break its alignment.`);
  }
  for (const id of cardIds) if (!layers.cards.some((c) => c.id === id)) problems.push(`Card ${id} has no layers.`);
  for (const q of layers.questions) {
    const asked = questions.find((x) => x.id === q.id);
    if (!asked) problems.push(`Layers name question ${q.id}, which is not a question of this section.`);
    else if (asked.uncertain && q.bullets.length) problems.push(`Question ${q.id} has no settled answer, so it takes no answer bullets; never state an answer for it.`);
    if (asked && !asked.uncertain && (!span(q.bullets.length, 1, 3) || q.bullets.some((b) => !THAI.test(b)))) problems.push(`question ${q.id}: give 1 to 3 Thai answer bullets.`);
  }
  for (const q of questions) {
    const layer = layers.questions.find((x) => x.id === q.id);
    if (!layer && !q.uncertain) problems.push(`Question ${q.id} has no answer bullets.`);
    else if (q.core && !layer?.say) problems.push(`Question ${q.id} is core, so it needs a SAY line.`);
  }
  const texts = [layers.big, ...layers.traps, layers.open, ...layers.summary, ...layers.cards.flatMap((c) => [...c.keyPoints, ...c.explain, ...c.notes.map((n) => n.text), c.say]), ...layers.questions.flatMap((q) => [...q.bullets, q.say ?? ''])];
  for (const text of texts.filter(unclosed)) problems.push(`Close every <b>, <i>, <sub> and <sup> you open, in: ${text}`);
  problems.push(...dotProblems(texts.map((text) => ({ where: 'A layer line', text })), 'give each fact its own bullet or line, or drop the minor fact'));
  return problems;
}

/** Every section in exactly one video, by its real id. */
export function checkVideoPlan(plan: VideoPlan, sectionIds: string[]): string[] {
  const problems: string[] = [];
  const named = plan.videos.flatMap((v) => v.sections);
  for (const id of named) if (!sectionIds.includes(id)) problems.push(`The plan names section ${id}, which the deck does not have.`);
  for (const id of sectionIds) {
    const count = named.filter((x) => x === id).length;
    if (count !== 1) problems.push(`Section ${id} is in ${count} videos; put it in exactly one.`);
  }
  return problems;
}

const SYSTEM = `You write the Thai layers and the tutor-only layers of one section of a question-first peer-tutoring deck.
Use only the section's pages, cards and questions. Accuracy first: add no new exam facts.

${ONE_FACT_RULE} Give each fact its own bullet or line, or drop the minor fact.

Thai layers, in the Thai medical-student register: Thai sentences, English medical terms kept in English, arrows for chains, faithful to the card or question.
- big: one Thai "big picture" sentence for the section. traps: 3 to 5 common exam traps, in Thai.
- For every card: keyPoints, 1 to 3 Thai bullets; explain, 3 to 5 short lines of about 250 to 400 characters in all, each a bold topic then the cause → effect chain, as in "<b>RAAS</b> angiotensinogen → Ang I → Ang II → หดหลอดเลือด + aldosterone".
- For every question: bullets, 1 to 3 Thai bullets saying why the right answer is right and why the traps are wrong. A question marked "answer uncertain" has no settled answer: give it no bullets, and never state or hint an answer for it.

Tutor-only layers:
- open: the section's opening SAY line, one or two spoken English sentences. summary: "Understand it: the 80%", 5 to 8 English points.
- For every card: say, one or two spoken English sentences; notes, 3 to 5 brief Thai bullets with knowledge beyond the slide that helps explain it (mechanisms, analogies, mnemonics, clinical links, drug links, common confusions), chains written A → B → C. Textbook-level facts only. When a note gives a candidate explanation that is not settled, set settled false and say อาจเป็นเพราะ in it. diagram: an optional small plain-text diagram in English with ASCII arrows, or null; never Thai, whose marks break the alignment.
- For every core question: say, one or two spoken English sentences; null for the others. For a core question whose answer is uncertain, the SAY line invites discussion and states no answer.`;

const PLAN_SYSTEM = `You plan the recorded videos of a peer-tutoring deck: about five videos for a large deck, fewer for a small one. Put every section in exactly one video, keep the deck's order, say in one English sentence what each video covers, and give its target length in minutes, such as "40–50 min".`;

/** One section's layers from its pages, cards and questions; code checks them and sends broken rules back twice at most. */
export async function writeLayers(
  gateway: Gateway,
  input: { section: Section; source: LectureSource; cards: ConceptCard[]; questions: LayerQuestion[]; image: (page: number) => Promise<Uint8Array> },
): Promise<{ layers: SectionLayers; problems: string[]; replies: Answer<SectionLayers>[] }> {
  const { section, source } = input;
  const base: Part[] = [];
  for (let page = section.from; page <= section.to; page++) {
    base.push({ type: 'text', text: `--- ${source.name}, PDF page ${page} ---\n${source.pages[page - 1]?.text.trim() || '(no text layer)'}` });
    base.push(pagePicture(await input.image(page), source.pages.slice(section.from - 1, section.to)));
  }
  const cards = input.cards.map((c) => `- card ${c.id} "${c.title}": ${c.lines.join(' / ')}`).join('\n');
  const questions = input.questions.map((q) => `- question ${q.id}${q.core ? ' (core)' : ''}${q.uncertain ? ' (answer uncertain)' : ''}: ${q.text}`).join('\n') || '(none)';
  base.push({ type: 'text', text: `Section ${section.id}: ${section.title}.\nCards:\n${cards}\nQuestions:\n${questions}` });
  const replies: Answer<SectionLayers>[] = [];
  let layers: SectionLayers | undefined;
  let problems: string[] = [];
  for (let attempt = 0; attempt < 3; attempt++) {
    const repair: Part[] = layers
      ? [{ type: 'text', text: `Your last layers broke these rules:\n- ${problems.join('\n- ')}\n\nYour last layers:\n${JSON.stringify(layers)}\n\nReturn all the layers again, corrected.` }]
      : [{ type: 'text', text: 'Write the layers for this section.' }];
    const reply = await gateway.generate({ role: 'writer', task: 'deck.layers', schema: SectionLayers, system: SYSTEM, content: [...base, ...repair] });
    replies.push(reply);
    layers = reply.data;
    problems = checkLayers(layers, input.cards, input.questions);
    if (problems.length === 0) break;
  }
  // What the repairs could not fix must not reach the deck: an entry naming another section's card or question would
  // show on that card, and bullets on an unsettled question would replace "Answer uncertain.". A writer that answered
  // an unsettled question in its bullets loses that question's SAY line too. The issue stays listed.
  const mine = <T extends { id: string }>(list: T[], ids: string[]) => list.filter((x, i) => ids.includes(x.id) && list.findIndex((y) => y.id === x.id) === i);
  const uncertain = new Set(input.questions.filter((q) => q.uncertain).map((q) => q.id));
  const kept = mine(layers!.questions, input.questions.map((q) => q.id)).map((q) => (uncertain.has(q.id) ? { ...q, bullets: [], ...(q.bullets.length ? { say: null } : {}) } : q));
  return { layers: { ...layers!, cards: mine(layers!.cards, input.cards.map((c) => c.id)), questions: kept }, problems, replies };
}

/** The deck's recording plan, checked so every section sits in exactly one video. */
export async function planVideos(
  gateway: Gateway,
  sections: Array<{ id: string; short: string; cards: number; core: number }>,
): Promise<{ plan: VideoPlan; problems: string[]; replies: Answer<VideoPlan>[] }> {
  const list = sections.map((s) => `- section ${s.id} "${s.short}": ${s.cards} cards, ${s.core} core questions`).join('\n');
  const replies: Answer<VideoPlan>[] = [];
  let plan: VideoPlan | undefined;
  let problems: string[] = [];
  for (let attempt = 0; attempt < 3; attempt++) {
    const repair: Part[] = plan ? [{ type: 'text', text: `Your last plan broke these rules:\n- ${problems.join('\n- ')}\nReturn the corrected plan.` }] : [];
    const reply = await gateway.generate({ role: 'writer', task: 'deck.videos', schema: VideoPlan, system: PLAN_SYSTEM, content: [{ type: 'text', text: `Sections in deck order:\n${list}` }, ...repair] });
    replies.push(reply);
    plan = reply.data;
    problems = checkVideoPlan(plan, sections.map((s) => s.id));
    if (problems.length === 0) break;
  }
  return { plan: plan!, problems, replies };
}
