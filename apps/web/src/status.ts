import { factcheckReport } from '@knowsis/factcheck';
import { CASE_STAGES, DECK_STAGES, LECTURE_STAGES, PLAN_WAIT, RUN_STAGES, SPOT_STAGES, STAGES, nextStage, waitingFor } from '@knowsis/pipelines/jobs';
import type { AnyJob } from './job-zip.ts';

/** What a Job is doing now: the first of these that holds, in this order. */
export type JobStatus =
  | { state: 'running'; step: string; fraction?: number }
  /** A turn that failed, with why; or a Job the person stopped (`by`), which stays stopped after a reload. */
  | { state: 'stopped'; reason: string; by?: 'person' }
  | { state: 'waiting'; for: string }
  | { state: 'review'; open: number }
  | { state: 'paused'; done: number; of: number }
  | { state: 'done' };

/** What this tab's runner says of a Job: the step in flight, how far it is, or why it stopped. */
export type Run = { step?: string | undefined; fraction?: number | undefined; error?: string | undefined };

type Of<K extends AnyJob['kind']> = Extract<AnyJob, { kind: K }>;

/** How many Stages each kind of Job has, as the Library counts them. */
export const STAGE_COUNT = { handout: STAGES.length, deck: DECK_STAGES.length, lecture: LECTURE_STAGES.length, case: CASE_STAGES.length, spot: SPOT_STAGES.length } as const;

const flagsOpen = (job: { verdicts: Parameters<typeof factcheckReport>[0]; flags: Parameters<typeof factcheckReport>[1]; reviews: Parameters<typeof factcheckReport>[2] }) =>
  factcheckReport(job.verdicts, job.flags, job.reviews).open;
const stagesLeft = (job: { kind: AnyJob['kind']; done: readonly unknown[] }) => job.done.length < STAGE_COUNT[job.kind];

/** What differs by kind: whether a Stage remains to run, and how many Flags have no Review. */
const KINDS: { [K in AnyJob['kind']]: { remains: (job: Of<K>) => boolean; open: (job: Of<K>) => number } } = {
  // A handout's STAGES end in `review` and `export`, which no runner runs, so `nextStage` says when it is built.
  handout: { remains: (job) => nextStage(job) !== undefined, open: flagsOpen },
  deck: { remains: stagesLeft, open: flagsOpen },
  // A lecture's Flags, the tutor check's too, sit on its Lecture Format.
  lecture: { remains: stagesLeft, open: (job) => (job.lecture?.flags ?? []).filter((f) => !job.reviews.some((r) => r.flagId === f.id)).length },
  case: { remains: stagesLeft, open: flagsOpen },
  spot: { remains: stagesLeft, open: flagsOpen },
};

/** Whether the Job has a Stage left for the Studio to run. */
export const hasStageLeft = (job: AnyJob): boolean => (KINDS[job.kind] as { remains: (job: AnyJob) => boolean }).remains(job);
/** The one rule for a Job the person stopped, for every screen that reads it: the mark holds only while a Stage is left. */
export const stoppedByYou = (job: AnyJob): boolean => Boolean(job.stopped) && hasStageLeft(job);

/** The Stages a runner runs, by kind: a handout's Review and Export are the person's. */
const RUNS: { [K in AnyJob['kind']]: readonly string[] } = { handout: RUN_STAGES, deck: DECK_STAGES, lecture: LECTURE_STAGES, case: CASE_STAGES, spot: SPOT_STAGES };

/**
 * How far a run is through its whole Job, from 0 to 1: each Stage it runs is an equal share, and of the Stage in flight
 * the run counts what its last step reported, or for a handout's pages the share written. A run on a Job with every
 * Stage done, such as a lecture's tutor check, is counted by its own steps.
 */
export function runShare(job: AnyJob, fraction?: number): number {
  const stages = RUNS[job.kind];
  const done = stages.filter((stage) => (job.done as readonly string[]).includes(stage)).length;
  // Its own steps, or else the whole Job, which its last Stage has just finished.
  if (done === stages.length) return fraction ?? 1;
  const writing = job.kind === 'handout' && job.plan && nextStage(job) === 'pages' ? job.pages.filter(Boolean).length / job.plan.topics.length : 0;
  return (done + Math.min(1, Math.max(0, fraction ?? writing))) / stages.length;
}

/** The one status of a Job, from the Job as saved (or as its runner has it) and this tab's run of it. */
export function jobStatus(job: AnyJob, run: Run = {}): JobStatus {
  if (run.step !== undefined) return { state: 'running', step: run.step, fraction: runShare(job, run.fraction) };
  if (run.error) return { state: 'stopped', reason: run.error };
  const kind = KINDS[job.kind] as { remains: (job: AnyJob) => boolean; open: (job: AnyJob) => number };
  if (stoppedByYou(job)) return { state: 'stopped', reason: 'Stopped by you', by: 'person' };
  if (job.kind === 'handout' && waitingFor(job) === PLAN_WAIT) return { state: 'waiting', for: PLAN_WAIT };
  if (kind.remains(job)) return { state: 'paused', done: job.done.length, of: STAGE_COUNT[job.kind] };
  const open = kind.open(job);
  return open ? { state: 'review', open } : { state: 'done' };
}

/** What a Job's status says at the right end of its Recent row, how that reads, and what a screen reader or a notification says of it. */
export function statusWords(status: JobStatus): { note?: string; tone?: string; words: string } {
  switch (status.state) {
    case 'running':
      return { words: status.fraction === undefined ? 'running' : `running, ${Math.round(status.fraction * 100)} percent` };
    case 'stopped':
      return status.by ? { note: 'Stopped', words: status.reason } : { note: 'Stopped', tone: 'bad', words: `Stopped: ${status.reason}` };
    case 'waiting':
      return { note: 'Approve plan', tone: 'warn', words: 'Approve plan' };
    case 'review':
      return { note: `Review ${status.open}`, tone: 'warn', words: `Review ${status.open} open ${status.open === 1 ? 'Flag' : 'Flags'}` };
    case 'paused':
      return { note: `${status.done} of ${status.of}`, words: `${status.done} of ${status.of} Stages done` };
    case 'done':
      return { words: 'done' };
  }
}
