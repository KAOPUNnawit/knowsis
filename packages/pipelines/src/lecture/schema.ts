import { JobEvent, LectureFormat, Review } from '@knowsis/core';
import { CheckedVerdict } from '@knowsis/factcheck';
import { z } from 'zod';
import { stoppedField } from '../halt.ts';
import { spentField } from '../spent.ts';
import { LectureAnalysis } from './analyze.ts';
import { Segment } from './transcribe.ts';

// A Lecture Job as it is saved, with its tutor check, apart from the Stage code in job.ts and check.ts: a list of Jobs
// reads it without loading the runners (#361).

/** A statement of fact the tutor made, where it is on the recording, and the handout pages that cover it. No page means the handout does not cover it. */
export const Statement = z.object({
  id: z.string().min(1),
  start: z.number().nonnegative(),
  end: z.number().nonnegative(),
  quote: z.string().min(1),
  text: z.string().min(1),
  pages: z.array(z.number().int().positive()),
});
export type Statement = z.infer<typeof Statement>;

/** The tutor check kept on a Lecture Job, so a reload resumes with the statements listed and the Verdicts already given. */
export const LectureCheck = z.object({
  /** The handout's source, so a check against another handout starts over. */
  sourceId: z.string().min(1).optional(),
  statements: z.array(Statement),
  verdicts: z.array(CheckedVerdict),
});
export type LectureCheck = z.infer<typeof LectureCheck>;

export const LECTURE_STAGES = ['transcribe', 'analyze'] as const;

export const LectureJob = z.object({
  id: z.string().min(1),
  kind: z.literal('lecture'),
  createdAt: z.iso.datetime(),
  /** A public YouTube video, or a file on this computer transcribed by the Companion (the Knowsis App). */
  source: z.enum(['youtube', 'file']).default('youtube'),
  /** The YouTube link, or the file's name. */
  url: z.string().min(1),
  videoId: z.string().optional(),
  title: z.string().min(1),
  channel: z.string().optional(),
  durationSec: z.number().positive(),
  /** The Handout Job whose key terms spell the transcript, kept here so a resumed Job sends the same hints. */
  handout: z.object({ id: z.string().min(1), title: z.string().min(1), terms: z.array(z.string().min(1)) }).optional(),
  done: z.array(z.enum(LECTURE_STAGES)),
  /** Milliseconds of work per Stage, added up across turns; waiting for a person is not in it. A Job saved before this has none. */
  spent: spentField(LECTURE_STAGES),
  stopped: stoppedField,
  /** Transcribed windows so far, so a reload resumes mid-transcript. */
  windowsDone: z.number().int().nonnegative().default(0),
  segments: z.array(Segment).default([]),
  analysis: LectureAnalysis.optional(),
  lecture: LectureFormat.optional(),
  /** The session checked against the linked handout (see checkAgainstHandout); absent until that check runs. */
  check: LectureCheck.optional(),
  reviews: z.array(Review).default([]),
  log: z.array(JobEvent).default([]),
});
export type LectureJob = z.infer<typeof LectureJob>;
