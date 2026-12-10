import type { Answer, Gateway, Part } from '@knowsis/ai';
import { MAP_KINDS } from '@knowsis/engines/map-kinds';
import { z } from 'zod';
import type { LectureSource } from '../handout/source.ts';
import { ONE_FACT_RULE, dotProblems } from '../one-fact.ts';
import type { SpotItem } from './station.ts';

/** A handout page: a course file's id and its PDF page. */
export const PageRef = z.object({ source: z.string().min(1), page: z.number().int().positive() });
export type PageRef = z.infer<typeof PageRef>;

/** The Engine's SpotBoard, with a kind to tell the two apart. */
const Board = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('map'),
    title: z.string().min(1),
    nodes: z.array(z.object({ name: z.string().min(1), note: z.string().min(1).optional(), kind: z.enum(MAP_KINDS) })),
    links: z.array(z.object({ from: z.number().int(), to: z.number().int(), type: z.enum(['branch', 'both', 'beside']) })),
  }),
  z.object({ kind: z.literal('table'), title: z.string().min(1), columns: z.array(z.string().min(1)), rows: z.array(z.array(z.string())) }),
]);

/** What the writer returns for one station: an explanation per question in the key's order, a map or table, and the handout pages to show. */
export const WrittenStation = z.object({
  chapter: z.string().min(1),
  answers: z.array(z.object({
    explanation: z.string().min(1),
    /** The option the writer would answer when it thinks the key is wrong or another could fairly be argued. The key's answer stays. */
    doubt: z.object({ answer: z.string().regex(/^[A-H]$/), reason: z.string().min(1) }).nullable(),
  })),
  board: Board.nullable(),
  lecture: z.array(PageRef.extend({ shows: z.string().min(1) })),
});
export type WrittenStation = z.infer<typeof WrittenStation>;

const LETTERS = 'ABCDEFGH';
export const answerText = (item: SpotItem) => item.options[LETTERS.indexOf(item.answer ?? '')] ?? '';
export const keyed = (item: SpotItem) => (answerText(item).length > 1 ? `${item.answer} · ${answerText(item)}` : (item.answer ?? ''));

const STOP = new Set('identify structure which what this that with from into these those label labelled arrow pointed following function called name shown picture question answer does where their there other than they have been'.split(' '));
const wordsOf = (text: string) => new Set((text.toLowerCase().match(/\p{L}{4,}/gu) ?? []).filter((w) => !STOP.has(w)));

/** The handout pages that share the most rare words with a station's questions and answers. The writer picks from these. */
export function candidatePages(sources: LectureSource[], items: SpotItem[], count = 6): PageRef[] {
  const pages = sources.flatMap((s) => s.pages.map((p) => ({ source: s.id, page: p.page, words: wordsOf(p.text) })));
  const asked = [...wordsOf(items.map((item) => `${item.stem} ${answerText(item)}`).join(' '))];
  const rarity = new Map(asked.map((w) => [w, Math.log(pages.length / (1 + pages.filter((p) => p.words.has(w)).length))]));
  return pages
    .map((p) => ({ ...p, score: asked.reduce((sum, w) => sum + (p.words.has(w) ? rarity.get(w)! : 0), 0) }))
    .filter((p) => p.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, count)
    .map(({ source, page }) => ({ source, page }));
}

const sentences = (text: string) => text.split(/[.!?](?:\s|$)/).filter((s) => s.trim()).length;

/** The rules code can check on a written station; the blind fact-check judges the rest. */
export function stationProblems(items: SpotItem[], written: WrittenStation, chapters: string[], given: PageRef[]): string[] {
  const problems: string[] = [];
  if (written.answers.length !== items.length) problems.push(`It gives ${written.answers.length} answers for ${items.length} questions. Give one for each question, in order.`);
  if (!chapters.includes(written.chapter)) problems.push(`"${written.chapter}" is not one of the chapters. Use one of: ${chapters.join('; ')}.`);
  written.answers.slice(0, items.length).forEach(({ explanation, doubt }, i) => {
    const item = items[i]!;
    if (sentences(explanation) > 3) problems.push(`Q${item.number}: the explanation is longer than three sentences.`);
    if (doubt && (doubt.answer === item.answer || LETTERS.indexOf(doubt.answer) >= item.options.length)) problems.push(`Q${item.number}: a doubt names another of its options than the key's ${item.answer}.`);
  });
  if (written.lecture.length > 2) problems.push('It shows more than two handout pages.');
  for (const page of written.lecture) {
    if (!given.some((g) => g.source === page.source && g.page === page.page)) problems.push(`It shows ${page.source} page ${page.page}, which was not among the handout pages given, so that page is left out.`);
  }
  const board = written.board;
  if (board?.kind === 'map') {
    const n = board.nodes.length;
    if (n < 2 || n > 8) problems.push(`The map has ${n} boxes. Use two to eight, or a table.`);
    if (board.links.some((l) => l.from === l.to || [l.from, l.to].some((i) => i < 0 || i >= n))) problems.push('A map link joins a box to itself or names a box that does not exist.');
    if (board.nodes.some((_, i) => !board.links.some((l) => l.from === i || l.to === i))) problems.push('A map box has no link.');
  } else if (board) {
    if (board.columns.length < 2 || board.columns.length > 4 || board.rows.length < 1 || board.rows.length > 6) problems.push('The table needs two to four columns and one to six rows.');
    if (board.rows.some((row) => row.length !== board.columns.length)) problems.push('A table row does not have one cell for each column.');
  }
  problems.push(...dotProblems(written.answers.map((a, i) => ({ where: `Q${items[i]?.number ?? i + 1}: the explanation`, text: a.explanation })), 'write a separate sentence for each fact'));
  if (board?.kind === 'map') {
    const boxes = board.nodes.flatMap((node) => [node.name, node.note ?? '']);
    problems.push(...dotProblems(boxes.map((text) => ({ where: 'A map box', text })), 'use ", " between names of the same kind and "; " between attributes'));
  } else if (board) {
    const cells = [...board.columns, ...board.rows.flat()];
    problems.push(...dotProblems(cells.map((text) => ({ where: 'A table cell', text })), 'give each fact its own cell or row'));
  }
  return problems;
}

const SYSTEM = `You write the answer page of one station of a spot test (a practical identification exam) for medical students. You see the station's picture, its questions and the official key's answer to each, and some lecture handout pages.
- answers: one for each question, in order. explanation: one to three sentences. Say what the labelled structure is, how to recognise it on the cadaver or slide, and why the tempting wrong options are wrong. It must agree with the key's letter and option text.
- The official key decides the answer. If you think it is wrong, or another option could fairly be argued, still explain the key's answer, and give doubt: the letter you would answer and why. Otherwise doubt is null.
- ${ONE_FACT_RULE} Write a separate sentence for each fact. In a map box use ", " between names of the same kind and "; " between attributes.
- chapter: the one chapter, from the list given, that the station belongs to.
- board: a connection map, or a small at-a-glance table where a map makes no sense (histology, bones), or null.
  - A map traces where the vessel or nerve comes from, what it branches into or drains to, and what it runs beside: two to eight boxes, each with its kind; links name boxes by their place in nodes, from 0. branch: branch of, or drains to. both: connected both ways. beside: runs beside, not connected.
  - A table has two to four columns and one to six rows.
- lecture: zero to two of the handout pages given that show what the station tests, each with shows: what it shows, in a few words. Show no other page.
- Use the handout pages given. Beyond them write only settled textbook fact. This is for an exam: never invent a fact.`;

/** Writes one station: the writer sees its picture, its questions with the key's answers and its candidate handout pages; code sends broken rules back, at most twice. */
export async function writeStation(
  gateway: Gateway,
  input: { number: number; items: SpotItem[]; chapters: string[]; sources: LectureSource[]; photo: Uint8Array; image: (source: string, page: number) => Promise<Uint8Array> },
): Promise<{ written: WrittenStation; problems: string[]; answers: Answer<WrittenStation>[] }> {
  const given = candidatePages(input.sources, input.items);
  const base: Part[] = [
    { type: 'image', data: input.photo, mediaType: 'image/jpeg', needed: true },
    { type: 'text', text: `Station ${input.number}.\n${input.items.map((item) => `Q${item.number} ${item.stem}\nOptions: ${item.options.map((o, i) => `${LETTERS[i]}. ${o}`).join(' / ')}\nKey: ${keyed(item)}`).join('\n')}\n\nChapters: ${input.chapters.join('; ')}` },
  ];
  for (const ref of given) {
    const source = input.sources.find((s) => s.id === ref.source)!;
    const text = source.pages.find((p) => p.page === ref.page)?.text ?? '';
    base.push({ type: 'text', text: `Handout page: source ${ref.source}, page ${ref.page} ("${source.name}"). Text layer: ${text.slice(0, 1500) || '(none)'}` });
    base.push({ type: 'image', data: await input.image(ref.source, ref.page), mediaType: 'image/jpeg' });
  }
  const answers: Answer<WrittenStation>[] = [];
  let written: WrittenStation | undefined;
  let problems: string[] = [];
  for (let attempt = 0; attempt < 3; attempt++) {
    const repair = written ? `Your last answer broke these rules:\n- ${problems.join('\n- ')}\n\nYour last answer:\n${JSON.stringify(written)}\n\nReturn the whole corrected answer.` : 'Write the answer page.';
    const answer = await gateway.generate({ role: 'writer', task: 'spot.write', schema: WrittenStation, system: SYSTEM, content: [...base, { type: 'text', text: repair }] });
    answers.push(answer);
    written = answer.data;
    problems = stationProblems(input.items, written, input.chapters, given);
    if (!problems.length) break;
  }
  const shown = written!.lecture.filter((page) => given.some((g) => g.source === page.source && g.page === page.page));
  return { written: { ...written!, lecture: shown }, problems, answers };
}
