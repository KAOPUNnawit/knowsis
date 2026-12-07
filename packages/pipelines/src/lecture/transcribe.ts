import type { Answer, Gateway } from '@knowsis/ai';
import { z } from 'zod';

export const Segment = z.object({ start: z.number().nonnegative(), end: z.number().nonnegative(), text: z.string() });
export type Segment = z.infer<typeof Segment>;

const Transcript = z.object({ segments: z.array(Segment) });

// A looping model repeats a phrase back to back ("แคลเซียมแคลเซียมแคลเซียมแคลเซียม"). Four or more copies become one,
// with the detector's own pattern (lecture_notes/asr.py, collapse_repeats).
const REPEATED = /(.{2,40}?)(?:[\s,]*\1){3,}/gu;

/** Fifteen-minute windows keep each transcript well inside the model's output limit. */
export const WINDOW = 15 * 60;

export function windows(duration: number): Array<{ start: number; end: number }> {
  const out = [];
  for (let start = 0; start < duration; start += WINDOW) out.push({ start, end: Math.min(duration, start + WINDOW) });
  return out;
}

const SYSTEM = `You transcribe recorded medical lectures and tutoring sessions, usually in Thai with English technical terms.
Write exactly what is said, as spoken: Thai in Thai script, English terms in English (Latin script) with their usual spelling. Do not translate, summarise, correct or tidy the speech.
Return segments of one sentence or short phrase each, in order, with start and end times in seconds from the start of the part you are given.
Leave out silence and music. If a stretch is unintelligible, write [unclear].`;

/**
 * Transcribes one window of a YouTube video with the transcriber Role. Times come back relative to the window and are
 * moved to the whole video's timeline here; a looping model's repeated lines are dropped and repeated phrases collapsed.
 */
export async function transcribeWindow(
  gateway: Gateway,
  input: { url: string; window: { start: number; end: number }; hints?: string },
): Promise<{ segments: Segment[]; answer: Answer<z.infer<typeof Transcript>> }> {
  const { start, end } = input.window;
  const answer = await gateway.generate({
    role: 'transcriber',
    task: 'lecture.transcribe',
    schema: Transcript,
    system: SYSTEM,
    content: [
      { type: 'video', url: input.url, start, end, audioOnly: true },
      { type: 'text', text: `This part runs ${Math.round(end - start)} seconds.${input.hints ? ` Terms that may come up, for spelling only (write one only where it is said): ${input.hints}.` : ''} Transcribe it.` },
    ],
  });
  const length = end - start;
  // A model that reports times on the whole video's timeline gives values past the window's length. A line before the
  // window's start can only be window time, so the window takes whichever timeline more of its lines can only fit, and one
  // line a model runs past the window's end does not move the rest.
  const past = answer.data.segments.filter((s) => s.start > length + 5).length;
  const absolute = past > answer.data.segments.filter((s) => s.start < start).length;
  const segments: Segment[] = [];
  for (const s of answer.data.segments) {
    const text = s.text.replace(REPEATED, '$1').trim();
    if (!text || text === segments.at(-1)?.text) continue;
    const at = absolute ? s.start : start + s.start;
    const to = absolute ? s.end : start + s.end;
    segments.push({ start: Math.min(at, end), end: Math.min(Math.max(to, at), end), text });
  }
  return { segments, answer };
}
