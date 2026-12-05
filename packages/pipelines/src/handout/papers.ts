import type { Answer, Gateway, Part } from '@synapse/ai';
import { z } from 'zod';
import type { Topic } from './plan.ts';
import type { LectureSource } from './source.ts';

/** A past-paper or answer-key file the person uploaded, with its text layer per page. */
export const PaperFile = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  /** The folder path the file came from, when known: the AC drive keeps the class year in it (MDCU72). */
  path: z.string(),
  /** AC72, or AC73–79 for a compiled recall; null when neither the name nor the path gives a year. */
  year: z.string().regex(/^AC\d{2}(–\d{2})?$/).nullable(),
  kind: z.enum(['paper', 'key']),
  pages: z.array(z.object({ page: z.number().int().positive(), text: z.string() })),
});
export type PaperFile = z.infer<typeof PaperFile>;

/** An AC Item in the pool: original wording, every year it appeared, and the official key's answer if a key gave one. */
export const PoolItem = z.object({
  id: z.string().min(1),
  topic: z.number().int().positive(),
  stem: z.string().min(1),
  options: z.array(z.string().min(1)).nullable(),
  gloss: z.string().nullable(),
  years: z.array(z.string().regex(/^AC\d{2}(–\d{2})?$/)).min(1),
  keyAnswer: z.string().nullable(),
  sources: z.array(z.object({ file: z.string(), number: z.string() })).min(1),
});
export type PoolItem = z.infer<typeof PoolItem>;

export const PaperReport = z.object({
  read: z.array(z.object({ file: z.string(), year: z.string().nullable(), kind: z.enum(['paper', 'key']), kept: z.number().int() })),
  skipped: z.array(z.object({ file: z.string(), reason: z.string() })),
  dropped: z.array(z.object({ file: z.string(), number: z.string(), reason: z.string() })),
  merged: z.number().int(),
});
export type PaperReport = z.infer<typeof PaperReport>;

/** Reads the class year from a file's name or folder, the way the AC drive names them (MDCU72, md70, AC 81). */
export function paperYear(name: string, path = ''): string | null {
  const text = `${path} ${name}`;
  const range = /(?:AC|MDCU|md)\s?(\d{2})\s?[-–]\s?(\d{2})\b/i.exec(text);
  if (range) return `AC${range[1]}–${range[2]}`;
  const single = /(?:MDCU|AC|\bmd)\s?-?(\d{2})(?!\d)/i.exec(text);
  return single ? `AC${single[1]}` : null;
}

export const paperKind = (name: string): PaperFile['kind'] => (/key|เฉลย|\bans(wers?)?\b/i.test(name) ? 'key' : 'paper');

// Only whitespace may differ between an item and its file; everything else must match character for character.
const squash = (text: string) => text.replace(/\s+/g, '').normalize('NFC');
export const appearsIn = (needle: string, haystack: string) => squash(haystack).includes(squash(needle));

export const ExtractedItems = z.object({
  items: z.array(
    z.object({
      number: z.string().min(1),
      stem: z.string().min(1),
      options: z.array(z.string().min(1)).nullable(),
      topic: z.number().int(),
      answer: z.string().nullable(),
      gloss: z.string().nullable(),
    }),
  ),
});
type Extracted = z.infer<typeof ExtractedItems>['items'][number];

const SYSTEM = `You read one past-paper (AC) file for a lecture handout and pick out the items that test something this lecture teaches.
- Keep an item only when the lecture's topics answer it. Put it on the topic whose content answers it, by topic number.
- Copy the item's number, stem and options exactly as the file writes them, character for character, including Thai, typos and odd spacing. Never improve, translate or complete an item. Give the options without their letters.
- For a Thai stem, add a short English gloss; otherwise gloss is null.
- answer: only when this file itself marks the answer (an answer-key file: a highlighted, circled or written answer). Give the letter, or the short answer for an open question. Otherwise null. Never answer from your own knowledge here.
- Return no items when the file has none on this lecture.`;

/** The numbered outline a past paper is read against: each handout topic with the start of its pages' text. */
export function topicOutline(topics: Topic[], source: LectureSource): string {
  return topics
    .map((t, i) => {
      const words = source.pages
        .filter((p) => p.page >= t.from && p.page <= t.to)
        .map((p) => p.text)
        .join(' ')
        .slice(0, 400);
      return `${i + 1}. ${t.title}: ${words}`;
    })
    .join('\n');
}

/** Problems with one extracted item, checked against the file's own text. */
export function checkExtracted(item: Extracted, file: PaperFile, topicCount: number): string | undefined {
  const text = file.pages.map((p) => p.text).join('\n');
  if (!appearsIn(item.stem, text)) return 'the stem is not word for word in the file';
  const missing = item.options?.find((o) => !appearsIn(o, text));
  if (missing) return `the option "${missing}" is not word for word in the file`;
  if (item.topic < 1 || item.topic > topicCount) return `topic ${item.topic} is not in the plan`;
  return undefined;
}

/** Reads one file: the model picks the items, code keeps only those whose wording matches the file. */
export async function readPaper(
  gateway: Gateway,
  input: {
    file: PaperFile;
    /** The numbered list items are placed on: handout topics, or a deck's concept cards. */
    outline: string;
    topicCount: number;
    image: (page: number) => Promise<Uint8Array>;
    task?: string;
  },
): Promise<{ kept: Extracted[]; dropped: Array<{ number: string; reason: string }>; answers: Answer<z.infer<typeof ExtractedItems>>[] }> {
  const { file } = input;
  const task = input.task ?? 'handout.papers';
  const content: Part[] = [{ type: 'text', text: `Lecture topics:\n${input.outline}` }];
  for (const page of file.pages) {
    content.push({ type: 'text', text: `--- ${file.name}, page ${page.page} ---\n${page.text || '(no text layer)'}` });
    // Keys mark answers by highlighting, and scanned papers have no text: both need the page image.
    if (file.kind === 'key' || page.text.length < 80) content.push({ type: 'image', data: await input.image(page.page), mediaType: 'image/jpeg' });
  }
  content.push({ type: 'text', text: `File: ${file.name} (${file.kind === 'key' ? 'answer key' : 'past paper'}). Return the items on this lecture.` });
  const answers = [];
  const first = await gateway.generate({ role: 'planner', task, schema: ExtractedItems, system: SYSTEM, content });
  answers.push(first);
  const kept: Extracted[] = [];
  let wrong: Array<{ item: Extracted; reason: string }> = [];
  for (const item of first.data.items) {
    const reason = checkExtracted(item, file, input.topicCount);
    if (reason) wrong.push({ item, reason });
    else kept.push(item);
  }
  if (wrong.length) {
    const retry = await gateway.generate({
      role: 'planner',
      task,
      schema: ExtractedItems,
      system: SYSTEM,
      content: [
        ...content,
        {
          type: 'text',
          text: `These items do not match the file word for word:\n${wrong.map((w) => `- item ${w.item.number}: ${w.reason}`).join('\n')}\nReturn just these items again, copied exactly from the file, or leave out any you cannot copy exactly.`,
        },
      ],
    });
    answers.push(retry);
    const again = retry.data.items.filter((item) => !checkExtracted(item, file, input.topicCount) && !kept.some((k) => k.number === item.number));
    kept.push(...again);
    wrong = wrong.filter((w) => !again.some((a) => a.number === w.item.number));
  }
  return { kept, dropped: wrong.map((w) => ({ number: w.item.number, reason: w.reason })), answers };
}

const similar = (a: string, b: string) => {
  const words = (t: string) => new Set(t.toLowerCase().normalize('NFC').split(/[^\p{L}\p{N}]+/u).filter(Boolean));
  const x = words(a);
  const y = words(b);
  const shared = [...x].filter((w) => y.has(w)).length;
  return shared / Math.max(x.size, y.size, 1);
};

const yearOrder = (y: string) => Number(y.slice(2, 4));

/**
 * Builds the pool: a key's answers attach to the same item from its year's paper, and identical or near-identical
 * items from different years merge into one that lists every year.
 */
export function buildPool(read: Array<{ file: PaperFile; items: Extracted[] }>): { pool: PoolItem[]; merged: number } {
  const pool: PoolItem[] = [];
  let merged = 0;
  // Papers first, so a key's copy of an item lands on the paper's copy.
  const ordered = [...read].sort((a, b) => Number(a.file.kind === 'key') - Number(b.file.kind === 'key'));
  for (const { file, items } of ordered) {
    for (const item of items) {
      const twin = pool.find((p) => p.topic === item.topic && similar(p.stem, item.stem) >= 0.85);
      const answer = file.kind === 'key' ? item.answer?.trim() || null : null;
      if (!twin) {
        pool.push({
          id: `ac-${pool.length + 1}`,
          topic: item.topic,
          stem: item.stem,
          options: item.options,
          gloss: item.gloss,
          years: [file.year!],
          keyAnswer: answer,
          sources: [{ file: file.name, number: item.number }],
        });
        continue;
      }
      if (!twin.years.includes(file.year!)) {
        twin.years = [...twin.years, file.year!].sort((a, b) => yearOrder(a) - yearOrder(b));
        merged++;
      }
      // Keep the most complete options.
      if ((item.options?.length ?? 0) > (twin.options?.length ?? 0)) twin.options = item.options;
      twin.keyAnswer = twin.keyAnswer ?? answer;
      twin.sources.push({ file: file.name, number: item.number });
    }
  }
  return { pool, merged };
}

/** A page holds up to four items: keep those asked in more years, then the newest. */
export function capPerTopic(pool: PoolItem[], limit = 4): { kept: PoolItem[]; excluded: PoolItem[] } {
  const kept: PoolItem[] = [];
  const excluded: PoolItem[] = [];
  const topics = [...new Set(pool.map((p) => p.topic))];
  for (const topic of topics) {
    const ranked = pool
      .filter((p) => p.topic === topic)
      .sort((a, b) => b.years.length - a.years.length || yearOrder(b.years.at(-1)!) - yearOrder(a.years.at(-1)!));
    kept.push(...ranked.slice(0, limit));
    excluded.push(...ranked.slice(limit));
  }
  return { kept: kept.sort((a, b) => a.topic - b.topic), excluded };
}
