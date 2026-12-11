import type { Answer, Gateway } from '@knowsis/ai';
import type { Flag, Item, LectureFormat } from '@knowsis/core';
import { z } from 'zod';
import prompt from '../../../../prompts/lecture-review/PROMPT.md?raw';
import { ONE_FACT_RULE } from '../one-fact.ts';
import type { Segment } from './transcribe.ts';
import { seconds, stamp } from './youtube.ts';

const ISSUE_TYPES = ['factual_error', 'misspoken', 'unclear', 'oversimplified', 'inconsistent', 'possible_asr_error'] as const;
const Time = z.string().regex(/^\d{1,2}:\d{2}(:\d{2})?$/);

/** The lecture-review prompt's schema, plus the quiz and summary bullets the Lecture screen needs. */
export const LectureAnalysis = z.object({
  title: z.string().min(1),
  overview: z.string().min(1),
  topics: z.array(
    z.object({ start: Time, end: Time, title: z.string().min(1), summary: z.string(), subtopics: z.array(z.object({ time: Time, title: z.string().min(1) })) }),
  ),
  youtube: z.object({ intro: z.string(), chapters: z.array(z.object({ time: Time, title: z.string().min(1) })), hashtags: z.array(z.string()) }),
  issues: z.array(
    z.object({
      time: Time,
      type: z.enum(ISSUE_TYPES),
      severity: z.enum(['high', 'medium', 'low']),
      quote: z.string().min(1),
      problem: z.string().min(1),
      correction: z.string().min(1),
    }),
  ),
  summary: z.array(z.object({ text: z.string().min(1), time: Time })),
  quiz: z.array(
    z.object({
      question: z.string().min(1),
      options: z.array(z.string().min(1)).min(2).max(5),
      answer: z.string().regex(/^[A-E]$/),
      explanation: z.string().min(1),
      start: Time,
      end: Time,
    }),
  ),
  // Defaults to none so a Job stored before the glossary existed still parses.
  glossary: z.array(z.object({ term: z.string().min(1), definition: z.string().min(1), time: Time })).default([]),
});
export type LectureAnalysis = z.infer<typeof LectureAnalysis>;

// The source prompt's own instructions, word for word, so the pipeline and the Skill Pack review the same way.
const INSTRUCTIONS = prompt.slice(prompt.indexOf('## Instructions') + '## Instructions'.length, prompt.indexOf('## Output schema')).trim();

const SYSTEM = `${INSTRUCTIONS}

Also produce, for the Lecture screen:
4. summary: 5-10 bullets, in Thai with English terms, each a key point of the lecture with the time it is taught.
5. quiz: 6-12 multiple-choice questions that test the lecture's key points, each with 4 options, the answer letter, an explanation of at most 30 words, and the start and end time of the stretch that teaches it. Ask only what the lecture itself teaches; the times must come from the transcript.
6. glossary: up to 12 English medical terms the lecturer explains. term is the English term spelled exactly as the transcript writes it. definition is at most 30 words, in Thai with English terms, and says only what the lecturer says, with no outside knowledge. time is the line where the lecturer explains it. Leave out a term the lecturer only mentions, and return an empty list when nothing is explained.
In every field a student reads: ${ONE_FACT_RULE}`;

export const transcriptText = (segments: Segment[]) => segments.map((s) => `[${stamp(s.start)}] ${s.text}`).join('\n');

export async function analyzeLecture(
  gateway: Gateway,
  input: { title: string; segments: Segment[]; context?: string },
): Promise<{ analysis: LectureAnalysis; answer: Answer<LectureAnalysis> }> {
  const duration = input.segments.at(-1)?.end ?? 0;
  const answer = await gateway.generate({
    role: 'writer',
    task: 'lecture.analyze',
    schema: LectureAnalysis,
    system: SYSTEM,
    content: [
      {
        type: 'text',
        text: `File: ${input.title}\nDuration: ${stamp(duration)}\n${input.context ? `Context from the lecturer: ${input.context}\n` : ''}\n<transcript>\n${transcriptText(input.segments)}\n</transcript>`,
      },
    ],
  });
  return { analysis: answer.data, answer };
}

const fold = (text: string) => text.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();
const escapeRe = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/**
 * Whether text says a term as a whole word, maybe plural. Only a Latin letter or digit ends a word, so a term written
 * against Thai counts. An acronym (up to five characters, no lower case) keeps its case, so NO is not "no" and RA is not RAS.
 */
function says(text: string, term: string): boolean {
  const exact = term.trim().normalize('NFKC');
  if (exact.length <= 5 && !/\p{Ll}/u.test(exact)) return new RegExp(`(?<![A-Za-z0-9])${escapeRe(exact)}s?(?![A-Za-z0-9])`, 'u').test(text.normalize('NFKC'));
  return new RegExp(`(?<![a-z0-9])${escapeRe(fold(term))}(?:e?s)?(?![a-z0-9])`, 'u').test(fold(text));
}
// A lecturer names a term and explains it over about a minute, so a glossary entry needs the term said this close to its time.
const NEAR = 60;

/** Moves a time the model wrote to the start of the transcript line nearest it; undefined when none is near. */
export function snap(time: string, segments: Segment[], slack = 30): number | undefined {
  const at = seconds(time);
  if (at === undefined || segments.length === 0) return undefined;
  let best = segments[0]!;
  for (const s of segments) if (Math.abs(s.start - at) < Math.abs(best.start - at)) best = s;
  return Math.abs(best.start - at) <= slack ? best.start : undefined;
}

export interface LectureMeta {
  id: string;
  title: string;
  /** The YouTube link; absent for a file on this computer. */
  url?: string;
  durationSec: number;
  models: Partial<Record<'transcriber' | 'writer', string>>;
  createdAt: string;
}

/**
 * Turns the transcript and the analysis into one Lecture Format file. Every time is snapped to a real transcript
 * line; a quiz item, issue or glossary entry whose time matches no line is left out rather than pointed at the wrong moment,
 * and so is a quiz item whose answer letter names none of its options, and a glossary term the lecturer does not say within a
 * minute of its time.
 */
export function toLectureFormat(meta: LectureMeta, segments: Segment[], analysis: LectureAnalysis): LectureFormat {
  const locator = (start: number, end: number) => ({ kind: 'time' as const, sourceId: meta.id, start, end: Math.max(end, start) });
  const chapters = analysis.youtube.chapters
    .map((c) => ({ start: snap(c.time, segments), title: c.title }))
    .filter((c): c is { start: number; title: string } => c.start !== undefined)
    .sort((a, b) => a.start - b.start);
  const quiz = analysis.quiz.flatMap((q, i) => {
    const start = snap(q.start, segments);
    if (start === undefined || 'ABCDE'.indexOf(q.answer) >= q.options.length) return [];
    const end = Math.max(seconds(q.end) ?? start, start);
    const item: Item = {
      id: `q${i + 1}`,
      origin: 'check',
      stem: q.question,
      options: q.options,
      answer: q.answer,
      explanation: q.explanation,
      citations: [{ locator: locator(start, end) }],
    };
    return [{ item, anchor: { start, end } }];
  });
  // The model's glossary is kept only where the lecture backs it: the time is on the transcript and the term is said there.
  const seen = new Set<string>();
  const glossary = analysis.glossary
    .flatMap((g) => {
      const start = snap(g.time, segments);
      const key = fold(g.term);
      if (start === undefined || !key || seen.has(key)) return [];
      const near = segments.filter((s) => Math.abs(s.start - start) <= NEAR).map((s) => s.text).join(' ');
      if (!says(near, g.term)) return [];
      seen.add(key);
      return [{ term: g.term.trim(), definition: g.definition, start }];
    })
    .sort((a, b) => a.start - b.start);
  const flags: Flag[] = analysis.issues.flatMap((issue, i) => {
    const start = snap(issue.time, segments);
    if (start === undefined) return [];
    return [
      {
        id: `issue-${i + 1}`,
        origin: 'lecture-check' as const,
        severity: issue.severity,
        kind: issue.type,
        message: `“${issue.quote}” · ${issue.problem}`,
        locator: locator(start, start),
        suggestion: issue.correction,
      },
    ];
  });
  return {
    version: 1,
    source: { title: analysis.title || meta.title, ...(meta.url ? { url: meta.url } : {}), durationSec: meta.durationSec, language: 'th' },
    segments,
    chapters: chapters.length ? chapters : [{ start: 0, title: analysis.title || meta.title }],
    summary: {
      overview: analysis.overview,
      bullets: analysis.summary.map((b) => {
        const start = snap(b.time, segments);
        return start === undefined ? { text: b.text } : { text: b.text, start };
      }),
    },
    quiz,
    ...(glossary.length ? { glossary } : {}),
    flags,
    provenance: { models: meta.models, createdAt: meta.createdAt },
  };
}
