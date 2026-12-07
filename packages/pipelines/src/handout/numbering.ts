import type { Answer, Gateway, Part } from '@knowsis/ai';
import { z } from 'zod';
import type { LectureSource, Numbering } from './source.ts';

export const SlideNumbers = z.object({
  pages: z.array(z.object({ page: z.number().int(), printed: z.string().nullable() })),
});
export type SlideNumbers = z.infer<typeof SlideNumbers>;

const SYSTEM = `You read printed slide numbers off lecture slide images.
For each image, report the slide number exactly as it is printed on the slide, usually in a corner or the footer.
If the slide prints no number, or you cannot read it, return null for that page.
Never guess, never count pages, never fill a gap: a deck with hidden slides skips numbers, and that gap must stay.
Ignore numbers that are not the slide number, such as dates, years, figure numbers or references.`;

const BATCH = 10;

/**
 * Stage 0: read the printed slide numbers from the page images with the vision Role, then decide the numbering
 * source by looking at the readings, never from the text layer alone.
 */
export async function readNumbering(
  gateway: Gateway,
  source: LectureSource,
  image: (page: number) => Promise<Uint8Array>,
): Promise<{ numbering: Numbering; answers: Answer<SlideNumbers>[] }> {
  const printed = new Map<number, string | null>();
  const answers: Answer<SlideNumbers>[] = [];
  for (let start = 1; start <= source.pageCount; start += BATCH) {
    const pages = Array.from({ length: Math.min(BATCH, source.pageCount - start + 1) }, (_, i) => start + i);
    const content: Part[] = [];
    for (const page of pages) {
      content.push({ type: 'text', text: `PDF page ${page}:` }, { type: 'image', data: await image(page), mediaType: 'image/jpeg', needed: true });
    }
    content.push({ type: 'text', text: `Return one entry for each of PDF pages ${pages[0]}–${pages.at(-1)}.` });
    const answer = await gateway.generate({ role: 'vision', task: 'handout.numbers', schema: SlideNumbers, system: SYSTEM, content });
    answers.push(answer);
    for (const { page, printed: value } of answer.data.pages) {
      if (pages.includes(page)) printed.set(page, value?.trim() || null);
    }
  }
  return { numbering: decideNumbering(source.pageCount, printed), answers };
}

/** Pure decision from the readings, so it is testable without a model. */
export function decideNumbering(pageCount: number, printed: ReadonlyMap<number, string | null>): Numbering {
  const all = Array.from({ length: pageCount }, (_, i) => i + 1);
  const read = all.filter((page) => printed.get(page));
  // Title pages usually print no number, so judge the deck by the pages after the first.
  const rest = all.length > 1 ? all.slice(1) : all;
  const slides = rest.filter((page) => printed.get(page)).length >= Math.ceil(rest.length / 2);
  if (!slides) {
    return { source: 'pages', labels: Object.fromEntries(all.map((p) => [String(p), String(p)])), unreadable: [], doubts: [] };
  }
  const labels = Object.fromEntries(all.map((p) => [String(p), printed.get(p) ?? String(p)]));
  const doubts: string[] = [];
  let previous: { page: number; value: number } | undefined;
  for (const page of read) {
    const value = Number(printed.get(page));
    if (!Number.isFinite(value)) continue;
    if (previous && value <= previous.value) {
      doubts.push(`PDF page ${page} reads slide ${value}, which does not come after slide ${previous.value} on PDF page ${previous.page}. Check both.`);
    }
    previous = { page, value };
  }
  return { source: 'slides', labels, unreadable: all.filter((p) => !printed.get(p)), doubts };
}
