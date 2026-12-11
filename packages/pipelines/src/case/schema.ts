import { OpenedPage } from '@knowsis/ai/contract';
import { Flag, JobEvent, Review } from '@knowsis/core';
import { CheckedVerdict, standInFlagsHigh } from '@knowsis/factcheck';
import { z } from 'zod';
import { WebUrl } from '../handout/schema.ts';
import { LectureSource } from '../handout/source.ts';
import { stoppedField } from '../halt.ts';
import { spentField } from '../spent.ts';
import { CasePlan, WrittenFlow, WrittenSlide } from './write.ts';

// A case Job as it is saved, apart from the Stage code in job.ts: a list of Jobs reads it without loading the runners
// (#361).

/** The case Pipeline's Stages, in order: web pages to open, the slide plan, the flowchart, each slide, then the blind fact-check. */
export const CASE_STAGES = ['web', 'plan', 'flow', 'slides', 'factcheck'] as const;
export type CaseStage = (typeof CASE_STAGES)[number];

/** A rule a written flowchart or slide still breaks after the writer's repairs. `slide` is its id, or "flow". */
export const CaseIssue = z.object({ slide: z.string().min(1), severity: z.enum(['high', 'medium']), message: z.string().min(1) });

export const CaseJob = z.object({
  id: z.string().min(1),
  kind: z.literal('case'),
  createdAt: z.iso.datetime(),
  course: z.string().min(1),
  text: z.string().min(1),
  /** The course's assigned questions and pasted rules, and the minutes each person has, when the course gives them. */
  questions: z.string().optional(),
  rules: z.string().optional(),
  minutes: z.number().positive().optional(),
  /** The course files. The id "case" is the case's own. */
  sources: z.array(LectureSource).min(1),
  done: z.array(z.enum(CASE_STAGES)),
  /** Milliseconds of work per Stage, added up across turns; waiting for a person is not in it. A Job saved before this has none. */
  spent: spentField(CASE_STAGES),
  stopped: stoppedField,
  /** The web pages a provider's fetch tool returned text for. A slide may cite a web page only if it is here. */
  opened: z.array(OpenedPage).default([]),
  plan: CasePlan.optional(),
  flow: WrittenFlow.optional(),
  /** One entry per planned slide; null until written, so a reload resumes mid-Stage. */
  slides: z.array(WrittenSlide.nullable()).default([]),
  verdicts: z.array(CheckedVerdict).default([]),
  flags: z.array(Flag).default([]),
  reviews: z.array(Review).default([]),
  issues: z.array(CaseIssue).default([]),
  log: z.array(JobEvent).default([]),
  /** Where the case site went live (with a trailing slash): sets per-slide QR codes. Non-http(s) URLs are dropped on parse. */
  published: z.object({ url: WebUrl, at: z.iso.datetime() }).optional().catch(undefined),
}).overwrite(standInFlagsHigh);
export type CaseJob = z.infer<typeof CaseJob>;
