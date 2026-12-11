import { Flag, JobEvent, Review } from '@knowsis/core';
import { CheckedVerdict, standInFlagsHigh } from '@knowsis/factcheck';
import { z } from 'zod';
import { LectureSource } from '../handout/source.ts';
import { stoppedField } from '../halt.ts';
import { spentField } from '../spent.ts';
import { SpotStation } from './station.ts';
import { WrittenStation } from './write.ts';

// A spot-test Job as it is saved, apart from the Stage code in job.ts: a list of Jobs reads it without loading the
// runners (#361).

/** The spot-test Pipeline's Stages, in order: each station's answer page, then the blind fact-check. */
export const SPOT_STAGES = ['write', 'factcheck'] as const;
export type SpotStage = (typeof SPOT_STAGES)[number];

/** A rule a station still breaks, or why it is left out. `station` is its number in the key. */
export const SpotIssue = z.object({ station: z.number().int().positive(), message: z.string().min(1) });

export const SpotJob = z.object({
  id: z.string().min(1),
  kind: z.literal('spot'),
  createdAt: z.iso.datetime(),
  /** "Mock spot 82", and the course the footer names. */
  title: z.string().min(1),
  course: z.string().min(1),
  /** The table of specification's chapters, which each station goes under. */
  chapters: z.array(z.string().min(1)).min(1),
  /** The key's stations in its order. `number` is the place in the key, which counts a page that could not be read. */
  stations: z.array(SpotStation.extend({ number: z.number().int().positive() })).min(1),
  /** The lecture handouts. */
  sources: z.array(LectureSource),
  done: z.array(z.enum(SPOT_STAGES)),
  /** Milliseconds of work per Stage, added up across turns; waiting for a person is not in it. A Job saved before this has none. */
  spent: spentField(SPOT_STAGES),
  stopped: stoppedField,
  /** One entry per station; null until written, so a reload resumes mid-Stage. */
  written: z.array(WrittenStation.nullable()),
  verdicts: z.array(CheckedVerdict).default([]),
  flags: z.array(Flag).default([]),
  reviews: z.array(Review).default([]),
  issues: z.array(SpotIssue).default([]),
  log: z.array(JobEvent).default([]),
}).overwrite(standInFlagsHigh);
export type SpotJob = z.infer<typeof SpotJob>;
