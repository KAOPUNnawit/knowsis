import type { Answer, Gateway, Part } from '@knowsis/ai';
import { z } from 'zod';
import { type LectureSource, pagePicture } from '../handout/source.ts';
import { DeckFlow, ModelDeckFlow, checkDeckFlow, ownFlowIds, toDeckFlow } from './flow.ts';
import { ONE_FACT_RULE, dotProblems } from '../one-fact.ts';
import type { Section } from './plan.ts';

export const ConceptCards = z.object({
  cards: z
    .array(
      z.object({
        title: z.string().min(1),
        /** Lines in the deck's block syntax, with {{blank}} for a cloze. */
        lines: z.array(z.string().min(1)).min(1),
        /** Whole slides only: each figure is one PDF page of the section, with its caption. */
        figures: z.array(z.object({ page: z.number().int(), caption: z.string().min(1) })),
      }),
    )
    .min(1)
    .max(12),
  /** Optional interactive flowcharts for decision procedures taught in this section's slides. */
  flows: z.array(ModelDeckFlow).optional(),
});
export type ConceptCard = z.infer<typeof ConceptCards>['cards'][number] & { id: string };

const BLANK = /\{\{([\s\S]*?)\}\}/g;
export const PLACEMENT = /^(@F\d+|@row( \d+)+|@X\d+|@flow:\w+|---)$/;
export const PREFIX = /^(> |- |## |! |= |\| )/;
const MAX_WORDS = 90;

const textLines = (lines: string[]) => lines.filter((l) => !PLACEMENT.test(l.trim())).map((l) => l.replace(PREFIX, ''));
const wordCount = (lines: string[]) => textLines(lines).join(' ').replace(/[{}|]/g, ' ').split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** The blanks of a card whose answer also shows unblanked on it: a word that shows gives its blank away; arrows and symbols may repeat. */
export function leakedBlanks(card: Pick<ConceptCard, 'title' | 'lines' | 'figures'>): string[] {
  const answers = [...card.lines.join('\n').matchAll(BLANK)].map((m) => m[1]!.trim());
  const visible = [card.title, ...textLines(card.lines).map((l) => l.replace(BLANK, ' ')), ...card.figures.map((f) => f.caption)].join('\n');
  return [...new Set(answers.filter((a) => /[\p{L}\p{N}].*[\p{L}\p{N}]/u.test(a)))].filter((answer) =>
    new RegExp(`(^|[^\\p{L}\\p{N}])${escape(answer)}([^\\p{L}\\p{N}]|$)`, 'iu').test(visible),
  );
}

/** The deck prompt's card rules as code. Each broken rule is a sentence the writer can act on; empty means the cards hold. */
export function checkCards(
  cards: Array<Omit<ConceptCard, 'id'>>,
  section: Section,
  flows: ModelDeckFlow[] = [],
  source?: LectureSource,
): string[] {
  const problems: string[] = [];
  const flowIds = new Set(flows.map((f) => f.id));
  cards.forEach((card, i) => {
    const who = `card ${i + 1} ("${card.title}")`;
    const answers = [...card.lines.join('\n').matchAll(BLANK)].map((m) => m[1]!.trim());
    if (answers.length < 3 || answers.length > 8) problems.push(`${who} has ${answers.length} blanks; give it 3 to 8, on the key ideas only.`);
    if (card.title.includes('{{')) problems.push(`${who} has a blank in its title. Never blank a title.`);
    card.figures.forEach((f, k) => {
      if (f.caption.includes('{{')) problems.push(`${who}: figure ${k + 1}'s caption has a blank. Never blank a caption.`);
      if (f.page < section.from || f.page > section.to) problems.push(`${who}: figure ${k + 1} shows PDF page ${f.page}, outside this section's pages ${section.from}–${section.to}.`);
    });
    card.lines.forEach((line, k) => {
      const placed = /^@(?:F(\d+)|row((?: \d+)+))$/.exec(line.trim());
      for (const n of (placed?.[1] ?? placed?.[2] ?? '').split(' ').filter(Boolean).map(Number)) {
        if (n < 1 || n > card.figures.length) problems.push(`${who} places figure ${n}, but lists ${card.figures.length}.`);
      }
      const flowRef = /^@flow:(\w+)$/.exec(line.trim());
      if (/^@X\d+$/.test(line.trim()) || (flowRef && flows.length === 0)) {
        problems.push(`${who} places "${line.trim()}", but a card has no flow widget. Remove that line.`);
      } else if (flowRef && !flowIds.has(flowRef[1]!)) {
        problems.push(`${who} places "${line.trim()}", which matches no flowchart in this section.`);
      }
      // The Engine prints a label and a table's header row as written, so a blank there shows its answer.
      if (line.startsWith('## ') && line.includes('{{')) problems.push(`${who}: the label "${line.slice(3)}" has a blank. Never blank a "## " label.`);
      if (line.startsWith('|') && !card.lines[k - 1]?.startsWith('|') && line.includes('{{')) problems.push(`${who}: the first row of a table has a blank. Never blank a table's header row.`);
    });
    problems.push(...dotProblems(card.lines.map((text) => ({ where: `${who}: the line`, text })), 'write facts that share a subject as a "## " label followed by "- " lines, and others as separate lines or table rows'));
    problems.push(...dotProblems(card.figures.map((f, k) => ({ where: `${who}: figure ${k + 1}'s caption`, text: f.caption })), 'keep the caption to what the figure shows'));
    const words = wordCount(card.lines);
    if (words > MAX_WORDS) problems.push(`${who} has ${words} words; keep it to about 40–70, cutting minor details.`);
    for (const answer of leakedBlanks(card)) problems.push(`${who}: the blank "${answer}" also shows unblanked on the card. Reword the other place.`);
  });
  const seenFlows = new Set<string>();
  for (const flow of flows) {
    if (seenFlows.has(flow.id)) problems.push(`Flowchart "${flow.id}": duplicate flowchart id in this section.`);
    else seenFlows.add(flow.id);
    if (flow.page < section.from || flow.page > section.to) {
      problems.push(`Flowchart "${flow.id}" cites PDF page ${flow.page}, outside this section's pages ${section.from}–${section.to}.`);
    }
    const slideText = source?.pages[flow.page - 1]?.text ?? '';
    for (const p of checkDeckFlow(toDeckFlow(flow, source?.id ?? section.source), slideText)) problems.push(p.message);
    // The title and the case labels are names. The Engine joins an edge's label and cut-off with " · " when it draws
    // them, so each is read on its own.
    const who = `Flowchart "${flow.id}":`;
    const texts = [
      ...flow.nodes.flatMap((n) => [{ where: `${who} the box ${n.id}`, text: n.label }, { where: `${who} the note of box ${n.id}`, text: n.note ?? '' }]),
      ...flow.edges.flatMap((e) => [{ where: `${who} the label of edge ${e.from} -> ${e.to}`, text: e.label ?? '' }, { where: `${who} the cut-off of edge ${e.from} -> ${e.to}`, text: e.cutoff ?? '' }]),
      ...flow.cases.map((c) => ({ where: `${who} the vignette of case ${c.id}`, text: c.vignette })),
    ];
    problems.push(...dotProblems(texts, 'in a box, label or cut-off use ", " between names of the same kind and "; " between attributes, and write a note or vignette as separate sentences'));
  }
  return problems;
}

const SYSTEM = `You write the concept cards of one section of a question-first peer-tutoring deck, from that section's pages only.
Accuracy outranks coverage: use only what the pages say, and never add an exam fact.

Write about 5 to 12 cards. Each explains one idea that its questions test. Keep each card short and easy to read.
- About 40 to 70 words, in 4 to 7 lines. No paragraphs, ever.
- Show the logic with arrows. Write each line as one of:
  '> A → B → C' for a cause → effect chain;
  '- text' for a short bullet of a few words;
  '| a | b |' for a table row when comparing three or more things (the first row is the header);
  '! text' for a one-line exam trap; '## Label' for a small group label; '= formula' for a short centred equation.
- ${ONE_FACT_RULE} Facts that share a subject go as a '## ' label followed by '- ' lines.
- Cut the minor details. Keep only the numbers a rule or calculation needs: cut-offs, normal ranges, formulas.
- Blanks: 3 to 8 per card, written {{like this}}, only on the key idea a question tests: a mechanism word, a direction, a structure, a cut-off a rule depends on. Never blank a minor number. Never blank inside the title, a figure caption, a '## ' label or a table's first row. Never blank a word that also appears unblanked anywhere on the card, captions included; reword the other place instead.
- Figures are real slides, always the whole slide: list each as the PDF page it shows, with a short caption. Never draw or invent a figure. A line '@F1' places figure 1 inline; otherwise figures sit beside the text. A line '---' sends what follows full width under the text.
- Where a slide teaches a decision procedure or flowchart, add structured data in flows citing that PDF page (boxes, order and cut-offs from that slide only, plus preset cases walking from a start node to their expected outcome node; ids are lowercase letters, digits and underscores) and place it full width at the bottom of its card with '---' then '@flow:<id>'. Never write code.
- Write in English, and keep each technical term exactly as the slides print it.`;

/**
 * One section's concept cards from its pages; code checks the card rules and sends broken ones back, at most twice. The
 * cards and flowcharts come back with the ids the deck stores them under (`ownFlowIds`, against the other sections in
 * `deck`), and the problems are the rules they still break, naming each flowchart by that id.
 */
export async function writeCards(
  gateway: Gateway,
  input: { section: Section; source: LectureSource; image: (page: number) => Promise<Uint8Array>; deck?: Parameters<typeof ownFlowIds>[2] },
): Promise<{ cards: ConceptCard[]; flows: DeckFlow[]; problems: string[]; answers: Answer<z.infer<typeof ConceptCards>>[] }> {
  const { section, source } = input;
  const base: Part[] = [];
  for (let page = section.from; page <= section.to; page++) {
    base.push({ type: 'text', text: `--- ${source.name}, PDF page ${page} ---\n${source.pages[page - 1]?.text.trim() || '(no text layer)'}` });
    base.push(pagePicture(await input.image(page), source.pages.slice(section.from - 1, section.to)));
  }
  base.push({ type: 'text', text: `Section ${section.id}, ${section.kind}: ${section.title}. ${section.blurb}` });
  const answers: Answer<z.infer<typeof ConceptCards>>[] = [];
  let cards: Array<Omit<ConceptCard, 'id'>> = [];
  let rawFlows: ModelDeckFlow[] = [];
  let problems: string[] = [];
  for (let attempt = 0; attempt < 3; attempt++) {
    const repair: Part[] = attempt
      ? [{ type: 'text', text: `Your last cards broke these rules:\n- ${problems.join('\n- ')}\n\nYour last cards:\n${JSON.stringify({ cards, ...(rawFlows.length ? { flows: rawFlows } : {}) })}\n\nReturn all the corrected cards.` }]
      : [{ type: 'text', text: 'Write the concept cards for this section.' }];
    const answer = await gateway.generate({ role: 'writer', task: 'deck.cards', schema: ConceptCards, system: SYSTEM, content: [...base, ...repair] });
    answers.push(answer);
    cards = answer.data.cards;
    rawFlows = answer.data.flows ?? [];
    problems = checkCards(cards, section, rawFlows, source);
    if (problems.length === 0) break;
  }
  const own = ownFlowIds(cards, rawFlows, input.deck ?? { cards: [] });
  const flows = own.flows
    .map((f) => DeckFlow.safeParse(toDeckFlow(f, source.id)))
    .flatMap((r) => (r.success ? [r.data] : []));
  return {
    cards: own.cards.map((c, i) => ({ ...c, id: `${section.id}-C${i + 1}` })),
    flows,
    problems: [...checkCards(own.cards, section, own.flows, source), ...own.notes],
    answers,
  };
}
