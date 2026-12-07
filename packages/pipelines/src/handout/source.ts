import type { Part } from '@knowsis/ai';
import { z } from 'zod';

/** One page of the lecture PDF: its position (from 1), its text layer and its shape. */
export const PageInfo = z.object({ page: z.number().int().positive(), text: z.string(), landscape: z.boolean() });
export type PageInfo = z.infer<typeof PageInfo>;

export const LectureSource = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  pageCount: z.number().int().positive(),
  pages: z.array(PageInfo),
});
export type LectureSource = z.infer<typeof LectureSource>;

/**
 * How pages are named on the handout. `labels` maps each PDF page to its printed slide number,
 * or to its PDF page number when the slides print none (source 'pages') or that slide's number is unreadable.
 */
export const Numbering = z.object({
  source: z.enum(['slides', 'pages']),
  labels: z.record(z.string(), z.string()),
  unreadable: z.array(z.number().int()),
  doubts: z.array(z.string()),
});
export type Numbering = z.infer<typeof Numbering>;

/** Whether a page's text layer says something. Fewer characters than this is a title, a footer such as "MDCU 2026", or nothing. */
export const hasText = (text: string) => text.trim().length >= 80;

/** A page's picture beside its text, in a request about the pages `among`. When none of them has text, the pictures are all there is to read. */
export const pagePicture = (data: Uint8Array, among: Array<{ text: string }>): Part => ({ type: 'image', data, mediaType: 'image/jpeg', ...(among.some((p) => hasText(p.text)) ? {} : { needed: true as const }) });

/** Whether a source has a run of pages. A plan that names one it lacks would stop every later Stage, so it is refused. */
export const hasPages = (source: LectureSource | undefined, from: number, to: number) => Boolean(source) && from >= 1 && from <= to && to <= source!.pageCount;
export const NO_SUCH_PAGES = 'The planner named pages that the lecture does not have, three times in a row. Continue tries again; if it happens again, pick another planner in AI connections.';

export const labelOf = (numbering: Numbering, page: number) => numbering.labels[String(page)] ?? String(page);

/** "s14", "s14–17", "p. 9" or "p. 9–11", as the handout header and tags print them. */
export function rangeLabel(numbering: Numbering, from: number, to = from): string {
  const prefix = numbering.source === 'slides' ? 's' : 'p. ';
  const a = labelOf(numbering, from);
  const b = labelOf(numbering, to);
  return a === b ? `${prefix}${a}` : `${prefix}${a}–${b}`;
}
