import type { Answer, Gateway } from '@synapse/ai';
import { describeChoice } from '@synapse/ai/catalog';
import { Flag, JobEvent, Review } from '@synapse/core';
import { z } from 'zod';
import { readNumbering } from './numbering.ts';
import { TopicPlan, planTopics } from './plan.ts';
import { LectureSource, Numbering } from './source.ts';

/** The eight Stages of Handout Pro Max, in order. A Stage runs only when every Stage before it is done. */
export const STAGES = ['inventory', 'plan', 'papers', 'pages', 'build', 'factcheck', 'review', 'export'] as const;
export type Stage = (typeof STAGES)[number];

/** The handout template's nine subject accents; no subject means neutral slate. */
export const SUBJECTS = ['cvs', 'gi', 'resp', 'ns', 'renal', 'endo', 'msk', 'repro', 'immuno'] as const;
export const Subject = z.enum(SUBJECTS);
export type Subject = z.infer<typeof Subject>;

export const HandoutJob = z.object({
  id: z.string().min(1),
  kind: z.literal('handout'),
  title: z.string().min(1),
  createdAt: z.iso.datetime(),
  subject: Subject.optional(),
  source: LectureSource,
  done: z.array(z.enum(STAGES)),
  numbering: Numbering.optional(),
  plan: TopicPlan.optional(),
  /** Rule checks that still fail after the model's repairs; shown to the person and kept as Flags later. */
  problems: z.array(z.string()).default([]),
  log: z.array(JobEvent).default([]),
  flags: z.array(Flag).default([]),
  reviews: z.array(Review).default([]),
});
export type HandoutJob = z.infer<typeof HandoutJob>;

export interface HandoutDeps {
  gateway: Gateway;
  pdf: () => Promise<Uint8Array>;
  image: (page: number) => Promise<Uint8Array>;
  save: (job: HandoutJob) => Promise<void>;
  now?: () => Date;
}

export function newHandoutJob(id: string, source: LectureSource, options: { subject?: Subject; now?: Date } = {}): HandoutJob {
  const title = source.name.replace(/\.pdf$/i, '').replace(/[_]+/g, ' ').trim() || 'Lecture';
  const createdAt = (options.now ?? new Date()).toISOString();
  return HandoutJob.parse({ id, kind: 'handout', title, createdAt, subject: options.subject, source, done: [] });
}

/** Turns gateway Answers into log lines, so the Job shows every model that answered and every fallback. */
export function logAnswers(stage: Stage, answers: Answer<unknown>[], now: Date): JobEvent[] {
  return answers.flatMap((answer) => {
    const at = now.toISOString();
    const call: JobEvent = {
      at,
      stage,
      kind: 'call',
      message: `${describeChoice(answer.model)} answered`,
      model: `${answer.model.provider}:${answer.model.model}`,
      tokens: answer.usage,
    };
    if (!answer.fellBack) return [call];
    const why = answer.fellBack.by === 'provider' ? 'the provider retried it on' : 'Synapse retried it on';
    const fallback: JobEvent = {
      at,
      stage,
      kind: 'fallback',
      message: `${describeChoice(answer.fellBack.from)} declined; ${why} ${describeChoice(answer.model)}.`,
      model: `${answer.model.provider}:${answer.model.model}`,
    };
    return [fallback, call];
  });
}

type Runner = (job: HandoutJob, deps: HandoutDeps) => Promise<HandoutJob>;

const RUNNERS: Partial<Record<Stage, Runner>> = {
  async inventory(job, deps) {
    const { numbering, answers } = await readNumbering(deps.gateway, job.source, deps.image);
    return { ...job, numbering, log: [...job.log, ...logAnswers('inventory', answers, deps.now?.() ?? new Date())] };
  },
  async plan(job, deps) {
    if (!job.numbering) throw new Error('The topic plan needs the numbering from Stage 0.');
    const { plan, problems, answers } = await planTopics(deps.gateway, {
      source: job.source,
      numbering: job.numbering,
      pdf: await deps.pdf(),
      image: deps.image,
    });
    return { ...job, plan, problems, log: [...job.log, ...logAnswers('plan', answers, deps.now?.() ?? new Date())] };
  },
};

/** The next Stage to run, or undefined when every Stage that exists so far is done. */
export function nextStage(job: HandoutJob): Stage | undefined {
  return STAGES.find((stage) => !job.done.includes(stage) && RUNNERS[stage]);
}

/**
 * Runs the Job's remaining Stages in order and saves after each one, so a closed tab resumes at the next Stage.
 * Stops after `until` when given.
 */
export async function runHandout(job: HandoutJob, deps: HandoutDeps, until?: Stage): Promise<HandoutJob> {
  let current = job;
  for (let stage = nextStage(current); stage; stage = nextStage(current)) {
    current = await RUNNERS[stage]!(current, deps);
    current = { ...current, done: [...current.done, stage] };
    await deps.save(current);
    if (stage === until) break;
  }
  return current;
}
