import { Flag } from '@synapse/core';
import { z } from 'zod';

const Time = z.string().regex(/^\d{2}:\d{2}:\d{2}$/, 'Write times as hh:mm:ss');

/** A correction a person confirmed in a real recording, at the times it was said. */
export const KnownIssue = z.object({ id: z.string().min(1), times: z.array(Time).min(1), kind: Flag.shape.kind, what: z.string().min(1) });
export type KnownIssue = z.infer<typeof KnownIssue>;

/** A mistake a person planted in one Claim of a finished handout, and checked against the handout's own pages. */
export const Seeded = z.object({
  id: z.string().min(1),
  /** The Claim id, as `pnpm --filter @synapse/evals claims` lists them. */
  claim: z.string().min(1),
  /** The Claim's whole new text, with the mistake in it. */
  wrong: z.string().min(1),
  /** What is wrong, for the scorecard. */
  what: z.string().min(1),
  /** Who checked the mistake against the handout's pages. A live run refuses a seeded error nobody checked. */
  checkedBy: z.string(),
});
export type Seeded = z.infer<typeof Seeded>;

export const LectureSet = z.object({
  kind: z.literal('lecture'),
  name: z.string().min(1),
  url: z.url(),
  durationSec: z.number().positive(),
  /** How far, in seconds, a Flag may start from a known issue's time and still count as finding it. */
  toleranceSec: z.number().positive(),
  source: z.string().min(1),
  known: z.array(KnownIssue).min(1),
});
export type LectureSet = z.infer<typeof LectureSet>;

export const SeededSet = z.object({
  kind: z.literal('handout'),
  name: z.string().min(1),
  /** The Job file the Review screen downloads, relative to evals/. */
  jobFile: z.string().min(1),
  source: z.string().min(1),
  seeded: z.array(Seeded).min(1),
});
export type SeededSet = z.infer<typeof SeededSet>;

export const EvalSet = z.discriminatedUnion('kind', [LectureSet, SeededSet]);
export type EvalSet = z.infer<typeof EvalSet>;
