import type { Answer, Gateway, Part } from '@knowsis/ai';
import { DOSE } from '@knowsis/factcheck';
import { z } from 'zod';
import { ONE_FACT_RULE, dotProblems } from '../one-fact.ts';
import type { PoolItem } from './papers.ts';
import type { Topic } from './plan.ts';
import { type LectureSource, type Numbering, labelOf, pagePicture } from './source.ts';

export const WrittenBullet = z.object({
  text: z.string().min(1),
  contrast: z.string().nullable(),
  pages: z.array(z.number().int()).min(1),
});
export const WrittenSection = z.object({ heading: z.string().min(1), bullets: z.array(WrittenBullet).min(1) });
export type WrittenSection = z.infer<typeof WrittenSection>;

/** A short practice question written from the page's own bullets, tagged Check, never AC. */
export const CheckItem = z.object({
  stem: z.string().min(1),
  options: z.array(z.string().min(1)).nullable(),
  answer: z.string().min(1),
  explanation: z.string().min(1),
  pages: z.array(z.number().int()).min(1),
});
export type CheckItem = z.infer<typeof CheckItem>;

/** The writer's key line for one AC Item on the page, answered in the handout prompt's order of authority. */
export const AcKey = z.object({
  id: z.string().min(1),
  answer: z.string().min(1),
  explanation: z.string().min(1),
  basis: z.enum(['key', 'handout', 'textbook', 'uncertain']),
  recallNote: z.string().nullable(),
});
export type AcKey = z.infer<typeof AcKey>;

/** An answer or key without the full stop it may end with, as a key file or the writer writes it: "C." is the answer C. */
export const bareAnswer = (answer: string) => answer.trim().replace(/\.$/, '');

export const TopicPage = z.object({
  sections: z.array(WrittenSection).min(1).max(4),
  mnemonic: z.string().nullable(),
  lookalike: z.string().nullable(),
  usmle: z.string().nullable(),
  diagram: z.object({ title: z.string().min(1), mermaid: z.string().min(1) }).nullable(),
  checks: z.array(CheckItem).max(2),
  acKey: z.array(AcKey),
});
export type TopicPage = z.infer<typeof TopicPage>;

export const SummaryPages = z.object({
  pages: z
    .array(z.object({ title: z.string().min(1), sections: z.array(WrittenSection).min(1), quiz: z.array(CheckItem).min(2).max(3) }))
    .min(1)
    .max(2),
});
export type SummaryPage = z.infer<typeof SummaryPages>['pages'][number];

const BANNED = [
  'as shown above', 'this slide', 'the figure', 'the diagram', 'the table above', 'in the image', 'on the right',
  'on the left', 'as discussed earlier', 'also known as', 'which is also called', 'see the diagram',
];
const targets = (text: string) => [...text.matchAll(/\[\[(.+?)\]\]/g)].map((m) => m[1]!.trim());
const words = (text: string) => text.trim().split(/\s+/).filter(Boolean).length;
const plain = (text: string) => text.replace(/\[\[|\]\]/g, '').toLowerCase();

/** The order-of-authority rules for AC key lines, shared by the handout's pages and the deck's questions. */
export function checkAcKeys(keys: AcKey[], items: PoolItem[]): string[] {
  const problems: string[] = [];
  for (const item of items) {
    const key = keys.filter((k) => k.id === item.id);
    if (key.length !== 1) {
      problems.push(`AC item ${item.id} ("${item.stem.slice(0, 60)}") needs exactly one key line.`);
      continue;
    }
    const line = key[0]!;
    // An open line keeps a key the key file writes with or without a closing full stop; a multiple-choice line is the
    // letters only. The page prints a full stop after an open answer, so a line with one of its own goes back.
    const keeps = !!item.keyAnswer && (item.options ? line.answer.trim() === item.keyAnswer : bareAnswer(line.answer) === bareAnswer(item.keyAnswer));
    if (item.keyAnswer && (line.basis !== 'key' || !keeps)) {
      problems.push(`AC item ${item.id} has an official key (${item.keyAnswer}); keep that answer with basis "key", and add a recall note if the lecture disagrees.`);
    }
    if (!item.options && /\.\s*$/.test(line.answer)) problems.push(`AC item ${item.id}: write its answer without a closing full stop; the page prints one.`);
    if (!item.keyAnswer && line.basis === 'key') problems.push(`AC item ${item.id} has no official key, so its basis cannot be "key".`);
    if (line.basis === 'textbook' && !/\(not in the handout\)\s*\.?$/.test(line.explanation.trim())) {
      problems.push(`AC item ${item.id} is answered from textbook knowledge; end its explanation with "(not in the handout)".`);
    }
    // An official key may mark several letters ("AC"); a line that keeps it is the one answer allowed more than one.
    if (item.options && line.basis !== 'uncertain' && !keeps && !new RegExp(`^[A-${'ABCDEFGH'[item.options.length - 1]}]$`).test(line.answer.trim())) {
      problems.push(`AC item ${item.id} has ${item.options.length} options, so its answer must be one letter from A to ${'ABCDEFGH'[item.options.length - 1]}.`);
    }
    if (words(line.explanation) > 30) problems.push(`The explanation for AC item ${item.id} is longer than 25 words.`);
    problems.push(...dotProblems([{ where: `The explanation for AC item ${item.id}`, text: line.explanation }, { where: `The recall note for AC item ${item.id}`, text: line.recallNote ?? '' }], 'write it as separate sentences'));
    // An answer that keeps the official key is the key file's text, not the writer's.
    problems.push(...dotProblems([{ where: `The answer to AC item ${item.id}`, text: keeps ? '' : line.answer }], ONE_ITEM));
  }
  return problems;
}

const bulletLines = (sections: WrittenSection[]) =>
  sections.flatMap((s) => s.bullets.flatMap((b) => [{ where: `The bullet "${b.text}"`, text: b.text }, { where: `The contrast of "${b.text}"`, text: b.contrast ?? '' }]));
const explanations = (items: CheckItem[]) => items.map((c) => ({ where: `The explanation for "${c.stem}"`, text: c.explanation }));
/** A Check or quiz item's stem, options and answer. */
const itemLines = (items: CheckItem[]) =>
  items.flatMap((c) => [
    { where: `The Check stem "${c.stem}"`, text: c.stem },
    ...(c.options ?? []).map((text) => ({ where: `An option of "${c.stem}"`, text })),
    { where: `The answer to "${c.stem}"`, text: c.answer },
  ]);
/** The text of each Mermaid box, whatever its shape: A[..], A(..), A{..}, A>..]. An arrow's label, a subgraph's title, a comment and the diagram's title are not boxes. */
const diagramBoxes = (mermaid: string) =>
  [...mermaid.replace(/^\s*(?:subgraph\b|%%).*$/gm, '').replace(/\|[^|\n]*\|/g, '').matchAll(/\w\s*(?:\[([^\]]*)\]|\(([^)]*)\)|\{([^}]*)\}|>([^\]]*)\])/g)].map((m) => (m[1] ?? m[2] ?? m[3] ?? m[4]!).replace(/^[[({/\\\s"]+|[\])}/\\\s"]+$/g, ''));
const SPLIT = 'make each fact its own bullet under the same subtopic heading';
const ONE_ITEM = 'give a question, option, answer or diagram box one fact, with ", " between names of the same kind';

/** The summary pages' one-fact rule: a bullet, its contrast or a quiz item that joins facts with " · ". */
export function checkSummaries(pages: SummaryPage[]): string[] {
  return [...dotProblems(pages.flatMap((p) => [...bulletLines(p.sections), ...explanations(p.quiz)]), SPLIT), ...dotProblems(pages.flatMap((p) => itemLines(p.quiz)), ONE_ITEM)];
}

/** The concept-layer rules of the handout prompt that code can check. Each problem is a sentence the writer can act on. */
export function checkTopicPage(page: TopicPage, topic: Pick<Topic, 'title' | 'from' | 'to'>, items: PoolItem[] = []): string[] {
  const problems = checkAcKeys(page.acKey, items);
  if (items.length && page.checks.length) problems.push('This topic has AC items, so it takes no Check items.');
  if (!items.length && !page.checks.length) {
    problems.push('This topic has no AC items, so it takes one or two Check items; put them in "checks", never as bullets in a subtopic.');
  }
  const inRange = (p: number) => p >= topic.from && p <= topic.to;
  const title = plain(topic.title);
  for (const section of page.sections) {
    const heading = plain(section.heading);
    if (/[⟨⟩{}]/.test(section.heading)) problems.push(`The heading "${section.heading}" carries ⟨ ⟩ or { } markup; headings may carry only a tape target.`);
    let count = targets(section.heading).length;
    for (const bullet of section.bullets) {
      const text = `${bullet.text} ${bullet.contrast ?? ''}`;
      const outside = bullet.pages.filter((p) => !inRange(p));
      if (outside.length) {
        problems.push(`The bullet "${bullet.text}" cites PDF page ${outside.join(', ')}, outside this topic's pages ${topic.from}–${topic.to}.`);
      }
      for (const target of targets(text)) {
        count++;
        if (words(target) > 5) problems.push(`The tape target "${target}" has more than five words; split the bullet.`);
        if (title.includes(target.toLowerCase()) || heading.includes(target.toLowerCase())) {
          problems.push(`The tape target "${target}" is already printed in the title or its heading; move it into the heading or leave it unmarked.`);
        }
      }
      if (/\]\]\s+\[\[/.test(text)) problems.push(`The bullet "${bullet.text}" puts two tape targets side by side.`);
      if (targets(bullet.text).length && !/[^\s\p{P}]/u.test(bullet.text.replace(/\[\[.+?\]\]/g, ''))) {
        problems.push(`The bullet "${bullet.text}" holds nothing but tape targets; mark each target inside the bullet that states its fact, never in a bullet of its own.`);
      }
      const banned = BANNED.find((phrase) => text.toLowerCase().includes(phrase));
      if (banned) problems.push(`The bullet "${bullet.text}" says "${banned}"; every bullet must stand alone and use brackets for synonyms.`);
    }
    if (count === 0) problems.push(`The subtopic "${section.heading}" has no tape target; pick two or three.`);
    if (count > 4) problems.push(`The subtopic "${section.heading}" has ${count} tape targets; keep two or three.`);
  }
  if (page.usmle && words(page.usmle) > 40) problems.push('The [USMLE] line is longer than 40 words.');
  for (const [name, line] of [['m.)', page.mnemonic], ['x.)', page.lookalike], ['[USMLE]', page.usmle]] as const) {
    if (line && DOSE.test(line)) problems.push(`The ${name} line gives a dose; outside knowledge never includes drug doses.`);
    if (line && /\[\[/.test(line)) problems.push(`The ${name} line carries a tape target; targets belong in the bullets only.`);
  }
  if (page.diagram) {
    const source = page.diagram.mermaid;
    if (/\[\[/.test(source)) problems.push('The diagram contains a tape target; keep targets in the bullets.');
    // Remove line breaks and arrows (-->, ---, -.->, ==>, <-->), then any < or > left sits in a label.
    if (/[<>]/.test(source.replace(/<br\s*\/?>/g, '').replace(/<?[-=.]{2,}>?/g, ''))) {
      problems.push('The diagram uses a raw < or >; write "under", "over", ≤ or ≥ instead.');
    }
    if (!/^\s*flowchart\s+(TD|LR|TB|RL|BT)\b/.test(source)) problems.push('The diagram must start with "flowchart TD" or "flowchart LR".');
  }
  for (const item of page.checks) {
    const outside = item.pages.filter((p) => !inRange(p));
    if (outside.length) problems.push(`The Check item "${item.stem}" cites PDF page ${outside.join(', ')}, outside this topic.`);
    if (words(item.explanation) > 30) problems.push(`The explanation for "${item.stem}" is longer than 25 words.`);
    if (item.options && !/^[A-H]$/.test(item.answer.trim())) problems.push(`The Check item "${item.stem}" has options, so its answer must be one letter.`);
  }
  const lines = [
    ...bulletLines(page.sections),
    ...[['The m.) line', page.mnemonic], ['The x.) line', page.lookalike], ['The [USMLE] line', page.usmle]].map(([where, text]) => ({ where: where!, text: text ?? '' })),
    ...explanations(page.checks),
  ];
  const itemTexts = [...itemLines(page.checks), ...diagramBoxes(page.diagram?.mermaid ?? '').map((text) => ({ where: `The diagram box "${text}"`, text }))];
  return [...problems, ...dotProblems(lines, SPLIT), ...dotProblems(itemTexts, ONE_ITEM)];
}

const WRITER_RULES = `You are an expert medical educator writing one page of a follow-along lecture handout that a medical student opens in GoodNotes during the lecture.
You return page data only. Never write HTML; the handout template draws the page.

Accuracy outranks coverage. A wrong fact in a handout is worse than a missing one.
- The bullets are the lecture. Every fact in a bullet comes from the lecture page it cites. Do not correct, update or extend the lecture in a bullet, even where you believe the slide is out of date.
- Outside knowledge goes only in the mnemonic (m.), lookalike (x.) and [USMLE] lines and in Check explanations, and only as settled textbook fact. No drug doses, no single-study claims, no number you are not sure of. When you are not certain, write less.
- Never invent a citation, an eponym, a classification, a normal range or a mnemonic attributed to a source.
- If a slide is wrong or contradicts itself, write what it says.

Language: English throughout, whatever language the slides use. Keep each technical term in the exact form the slide prints it.

Bullets (the concept layer):
- Two to four subtopics, each with a specific heading. About 80 to 120 words of bullets on the page in all.
- Cover 80 to 90 percent of the substantive content of the topic's pages: definitions, mechanisms, classifications, cut-offs, key numbers and clinical links. Cut decoration, history and repetition.
- One fact per bullet. ${ONE_FACT_RULE} Split facts into separate bullets under the same subtopic heading. Each item of a list, step of a pathway or level of a hierarchy gets its own bullet.
- Put a contrast or elaboration (whereas, while, unlike, in contrast) in the bullet's "contrast" field, starting with that word.
- Every bullet stands alone. Never write "as shown above", "this slide", "the figure", "the diagram", "the table above", "in the image", "on the right", "on the left" or "as discussed earlier". Where a slide's meaning sits in a picture, write what the picture shows.
- Put a synonym, abbreviation or eponym in round brackets right after the term. Never write "also known as".
- Use → for leads to or causes, ↑ and ↓ for increase and decrease.
- Wrap every enzyme name in ⟨ ⟩ and every process or pathway name in { }: ⟨PFK-1⟩, {glycolysis}. Never put this markup in a heading.
- Write ions and short formulas with Unicode sub- and superscripts (HCO₃⁻, Ca²⁺) or inline MathJax: \\(\\ce{HPO4^{2-}}\\). Use \\( \\) for equations.
- "pages" lists the PDF page numbers the bullet's facts come from, and only pages of this topic.

Tape targets: the student covers these with GoodNotes tape after the lecture, so each one is a short answer to recall.
- Wrap each target in double square brackets: [[porphobilinogen]].
- Two or three per subtopic: the term, mechanism word, direction, structure or cut-off an examiner asks for.
- One to five words each. Numbers stay plain unless the number is the answer; keep the unit outside the target.
- Never mark a word that the title or the heading above it already prints. Never put two targets side by side.
- No targets in the m.), x.), [USMLE] lines, the diagram or the Check items.

Memory aids (each optional, most pages carry none):
- mnemonic: only for an arbitrary list of three or more items. Spell the expansion out in full: "MUDPILES — Methanol, Uremia, …". End a device you made up with "(coined)".
- lookalike: the thing a student confuses this with and the one feature that tells them apart. Only for a genuinely confusable pair.
- usmle: one or two sentences, at most 40 words, on the board angle, in your own words. Only where the content is genuine board material.

Diagram (optional, most pages carry none): only for a decision tree, a step-by-step pathway with blocks or regulation, or a branching anatomical or classification map, and never when a slide on this page already shows a clear diagram of the same thing.
- Mermaid "flowchart TD" (short trees, up to 4 or 5 levels) or "flowchart LR" (wide linear pathways). 4 to 10 nodes, labels of 2 to 5 words, short edge labels.
- Every node, arrow, enzyme and label comes strictly from this topic's slides. Mark outcome or disease boxes with "class A,B dx". Never use raw < or >; write "under 2", "over 1000", ≤ or ≥. Use <br/> for a second line in a node.

Check items: when told the topic has no past-paper items, write one or two short questions from this page's bullets, with the answer (one letter when there are options) and an explanation of at most 25 words saying why it is right. "pages" lists the PDF pages that hold the answer.

AC items: when past-paper items are listed, give one acKey line per item, by its id, and no Check items.
- The explanation has at most 25 words: why the answer is right and, for a multiple-choice item, why the most tempting wrong option is wrong, tied to the bullet it rests on.
- Answers follow this order of authority: (1) the official key when one is given: basis "key", and keep the key's answer even when you disagree, adding a recall note such as "the recalled key says B, but the lecture supports C"; (2) the lecture pages: basis "handout"; (3) settled textbook knowledge: basis "textbook", ending the explanation with "(not in the handout)"; (4) otherwise answer "answer uncertain" with basis "uncertain".
- If the recalled wording is broken, teach the correct point in the explanation and add a recall note.
- Every item must be answerable from the page's bullets: if the bullets lack a fact an item needs, add that fact from the lecture pages.`;

export interface PageInput {
  source: LectureSource;
  numbering: Numbering;
  topics: Topic[];
  index: number;
  image: (page: number) => Promise<Uint8Array>;
  /** AC Items the past-paper Stage placed on this topic. */
  items?: PoolItem[];
}

const LETTERS = 'ABCDEFGH';
const describeItem = (item: PoolItem) =>
  [
    `id ${item.id} (${item.years.join(' · ')}): ${item.stem}${item.gloss ? ` (${item.gloss})` : ''}`,
    ...(item.options ?? []).map((o, i) => `   ${LETTERS[i]}. ${o}`),
    `   official key: ${item.keyAnswer ?? 'none'}`,
  ].join('\n');

export async function writeTopicPage(gateway: Gateway, input: PageInput): Promise<{ page: TopicPage; problems: string[]; answers: Answer<TopicPage>[] }> {
  const topic = input.topics[input.index]!;
  const content: Part[] = [];
  for (let page = topic.from; page <= topic.to; page++) {
    const info = input.source.pages[page - 1];
    const label = input.numbering.source === 'slides' ? `slide ${labelOf(input.numbering, page)}` : 'no printed number';
    content.push({ type: 'text', text: `PDF page ${page} (${label}). Text layer: ${info?.text || '(none)'}` });
    content.push(pagePicture(await input.image(page), input.source.pages.slice(topic.from - 1, topic.to)));
  }
  const outline = input.topics.map((t, i) => `${i + 1}. ${t.title} (PDF pages ${t.from}–${t.to})`).join('\n');
  const items = input.items?.length
    ? `Past-paper items on this topic (give each an acKey line; the bullets must answer them):\n${input.items.map(describeItem).join('\n')}\nWrite no Check items.`
    : 'This topic has no past-paper items: write one or two Check items.';
  content.push({
    type: 'text',
    text: `Lecture outline:\n${outline}\n\nWrite the page for topic ${input.index + 1}, "${topic.title}", from PDF pages ${topic.from}–${topic.to} above.\n${items}`,
  });
  const answers: Answer<TopicPage>[] = [];
  let page: TopicPage | undefined;
  let problems: string[] = [];
  for (let attempt = 0; attempt < 3; attempt++) {
    const repair: Part[] = page ? [{ type: 'text', text: `Your last page broke these rules:\n- ${problems.join('\n- ')}\n\nYour last page:\n${JSON.stringify(page)}\n\nReturn the whole corrected page.` }] : [];
    const answer = await gateway.generate({ role: 'writer', task: 'handout.page', schema: TopicPage, system: WRITER_RULES, content: [...content, ...repair] });
    answers.push(answer);
    page = answer.data;
    problems = checkTopicPage(page, topic, input.items);
    if (problems.length === 0) break;
  }
  return { page: page!, problems, answers };
}

const SUMMARY_RULES = `${WRITER_RULES}

You are now writing the Summary pages that close the handout: one page for each major part of the lecture, one or two pages in all.
Condense the lecture to the 20 percent of its content that carries 80 percent of its exam weight, from the topic pages given.
Follow the bullet and tape-target rules. Every fact traces to the PDF pages its bullet cites.
Each page ends with two or three Quiz or Think lines as Check items: a Quiz line asks for recall or a calculation; a Think line asks why, what if, or about a short vignette. Start each stem with "Quiz:" or "Think:".`;

export async function writeSummaries(
  gateway: Gateway,
  input: { topics: Topic[]; pages: TopicPage[] },
): Promise<{ summaries: SummaryPage[]; problems: string[]; answers: Answer<z.infer<typeof SummaryPages>>[] }> {
  const digest = input.topics
    .map((t, i) => `Topic ${i + 1}: ${t.title} (PDF pages ${t.from}–${t.to})\n${JSON.stringify(input.pages[i]?.sections ?? [])}`)
    .join('\n\n');
  const content: Part[] = [{ type: 'text', text: `${digest}\n\nWrite the Summary pages.` }];
  const answers: Answer<z.infer<typeof SummaryPages>>[] = [];
  let summaries: SummaryPage[] = [];
  let problems: string[] = [];
  for (let attempt = 0; attempt < 3; attempt++) {
    const repair: Part[] = attempt ? [{ type: 'text', text: `Your last pages broke these rules:\n- ${problems.join('\n- ')}\n\nYour last pages:\n${JSON.stringify({ pages: summaries })}\n\nReturn all the Summary pages again, corrected.` }] : [];
    const answer = await gateway.generate({ role: 'writer', task: 'handout.summary', schema: SummaryPages, system: SUMMARY_RULES, content: [...content, ...repair] });
    answers.push(answer);
    summaries = answer.data.pages;
    problems = checkSummaries(summaries);
    if (problems.length === 0) break;
  }
  return { summaries, problems, answers };
}

/** Asks the writer to cut an overflowing page by about a quarter, keeping its facts' citations. */
export async function shortenTopicPage(gateway: Gateway, page: TopicPage, topic: Topic): Promise<Answer<TopicPage>> {
  return gateway.generate({
    role: 'writer',
    task: 'handout.shorten',
    schema: TopicPage,
    system: WRITER_RULES,
    content: [
      {
        type: 'text',
        text: `This page for "${topic.title}" is too long for one A4 page even at the smallest type. Return it with about a quarter fewer words: merge or drop the least examinable bullets (a merged bullet still holds one fact, so never join facts with " · "), drop the diagram or a memory aid before dropping a key fact, and keep every remaining bullet's pages.\n\n${JSON.stringify(page)}`,
      },
    ],
  });
}
