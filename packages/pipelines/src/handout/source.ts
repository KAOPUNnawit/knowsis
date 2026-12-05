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

export const labelOf = (numbering: Numbering, page: number) => numbering.labels[String(page)] ?? String(page);

/** "s14", "s14–17", "p. 9" or "p. 9–11", as the handout header and tags print them. */
export function rangeLabel(numbering: Numbering, from: number, to = from): string {
  const prefix = numbering.source === 'slides' ? 's' : 'p. ';
  const a = labelOf(numbering, from);
  const b = labelOf(numbering, to);
  return a === b ? `${prefix}${a}` : `${prefix}${a}–${b}`;
}
