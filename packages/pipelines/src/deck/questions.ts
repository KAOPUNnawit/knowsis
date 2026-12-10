import type { Answer, Gateway, Part } from '@knowsis/ai';
import { z } from 'zod';
import { AcKey, checkAcKeys } from '../handout/pages.ts';
import type { PoolItem } from '../handout/papers.ts';
import { type LectureSource, pagePicture } from '../handout/source.ts';
import { ONE_FACT_RULE } from '../one-fact.ts';
import type { ConceptCard } from './cards.ts';
import type { Section } from './plan.ts';

/** The writer's answer line for one past-paper item in a deck: the handout's key line, plus whether the video does it. */
export const DeckAnswer = AcKey.extend({ core: z.boolean() });
export type DeckAnswer = z.infer<typeof DeckAnswer>;
const DeckAnswers = z.object({ answers: z.array(DeckAnswer) });

/** The key-line rules the handout uses, and the deck prompt's rule that every section has core items. */
export function checkAnswers(answers: DeckAnswer[], items: PoolItem[]): string[] {
  const problems = checkAcKeys(answers, items);
  if (items.length && !answers.some((a) => a.core && items.some((i) => i.id === a.id))) {
    problems.push("Mark about half of this section's items as core, the ones done on the video.");
  }
  return problems;
}

const SYSTEM = `You answer the past-paper (AC) items of one section of a question-first peer-tutoring deck. Each item sits right after the concept card it tests.
Give one answer line per item, by its id:
- answer: the letter for a multiple-choice item, or the short answer for an open question.
- Answers follow this order of authority: (1) the official key when one is given: basis "key", and keep the key's answer even when you disagree, adding a recall note such as "the recalled key says B, but the lecture supports C"; (2) the section's pages: basis "handout"; (3) settled textbook knowledge: basis "textbook", ending the explanation with "(not in the handout)"; (4) otherwise answer "answer uncertain" with basis "uncertain".
- explanation: at most 25 words in English: why the answer is right and, for a multiple-choice item, why the most tempting wrong option is wrong. ${ONE_FACT_RULE} Write it as separate sentences.
- recallNote: when the recalled wording or key is doubtful, teach the accurate point in the explanation and say here what is doubtful; never fix a past-paper item silently. Otherwise null.
- core: mark about half of the section's items as core, the ones done on the video. Every section with items needs some core ones.`;

const letters = (options: string[]) => options.map((o, i) => `${'ABCDEFGH'[i]}. ${o}`).join('; ');
const describe = (item: PoolItem, card: ConceptCard | undefined) =>
  `- id ${item.id} (${item.years.join(' · ')}), after card ${card?.id ?? '?'}: ${item.stem}${item.gloss ? ` (${item.gloss})` : ''}${item.options ? ` Options: ${letters(item.options)}.` : ''}${item.keyAnswer ? ` Official key: ${item.keyAnswer}.` : ''}`;

/** One section's items answered from its pages and cards; code checks the key lines and sends broken ones back twice. */
export async function answerQuestions(
  gateway: Gateway,
  input: { section: Section; source: LectureSource; items: PoolItem[]; cardOf: (item: PoolItem) => ConceptCard | undefined; image: (page: number) => Promise<Uint8Array> },
): Promise<{ answers: DeckAnswer[]; problems: string[]; replies: Answer<z.infer<typeof DeckAnswers>>[] }> {
  const { section, source, items } = input;
  const base: Part[] = [];
  for (let page = section.from; page <= section.to; page++) {
    base.push({ type: 'text', text: `--- ${source.name}, PDF page ${page} ---\n${source.pages[page - 1]?.text.trim() || '(no text layer)'}` });
    base.push(pagePicture(await input.image(page), source.pages.slice(section.from - 1, section.to)));
  }
  const cards = [...new Set(items.map(input.cardOf))].flatMap((c) => (c ? [`${c.id} "${c.title}": ${c.lines.join(' / ')}`] : []));
  base.push({ type: 'text', text: `Section ${section.id}: ${section.title}.\nCards:\n${cards.join('\n')}\n\nItems:\n${items.map((i) => describe(i, input.cardOf(i))).join('\n')}` });
  const replies: Answer<z.infer<typeof DeckAnswers>>[] = [];
  let answers: DeckAnswer[] = [];
  let problems: string[] = [];
  for (let attempt = 0; attempt < 3; attempt++) {
    const repair: Part[] = attempt
      ? [{ type: 'text', text: `Your last answers broke these rules:\n- ${problems.join('\n- ')}\n\nYour last answers:\n${JSON.stringify({ answers })}\n\nReturn every answer line again, corrected.` }]
      : [{ type: 'text', text: 'Answer every item.' }];
    const reply = await gateway.generate({ role: 'writer', task: 'deck.answers', schema: DeckAnswers, system: SYSTEM, content: [...base, ...repair] });
    replies.push(reply);
    answers = reply.data.answers;
    problems = checkAnswers(answers, items);
    if (problems.length === 0) break;
  }
  return { answers, problems, replies };
}
