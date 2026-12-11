import { type Ref, computed, reactive, watch } from 'vue';
import { errorText } from './errors.ts';
import type { AnyJob } from './job-zip.ts';
import { notifyRunEnded } from './notify.ts';
import { runShare } from './status.ts';

const held = new Set<string>();

/** Acquires an exclusive lock without waiting: Web Locks across tabs, or an in-memory set when Web Locks is absent. */
export async function tryLock<T>(name: string, run: () => Promise<T>): Promise<{ locked: true } | { locked: false; value: T }> {
  if (globalThis.navigator?.locks) {
    return navigator.locks.request(name, { ifAvailable: true }, async (lock) => (lock ? { locked: false as const, value: await run() } : { locked: true as const }));
  }
  if (held.has(name)) return { locked: true };
  held.add(name);
  try {
    return { locked: false, value: await run() };
  } finally {
    held.delete(name);
  }
}

/**
 * A deck, lecture, case or spot test this tab is making or has made, by Job id: its kind, its Job (unset while a new Job's files
 * are read), what it is doing and how far (`step` is unset once the turn ends), and why its last turn stopped (a new turn starts
 * without it). Gone after a restart.
 */
const runs = reactive<Record<string, { kind: string; job?: unknown; step?: string | undefined; fraction?: number | undefined; error?: string }>>({});

/** A new Job's run from its first step, while its files are read, so a screen opened meanwhile finds it with `inHand`. */
export function newRun(id: string, kind: string, step: string) {
  runs[id] = { kind, step, fraction: 0 };
  return runs[id]!;
}
/** The id of a new Job of this kind whose files this tab is still reading. */
export const inHand = (kind: string) => Object.keys(runs).find((id) => runs[id]!.kind === kind && runs[id]!.step !== undefined && !runs[id]!.job);

/**
 * Keeps a screen on the run of the Job it shows, whichever screen started it: its step, its Job as it runs, and why it stopped.
 * `read` names a new Job the screen shows while its files are read, and then that Job.
 */
export function followRun<J extends { id: string }>(
  job: Ref<J | undefined>,
  busy: Ref<string | undefined>,
  progress: Ref<number>,
  error: Ref<string | undefined>,
  read: () => string | undefined = () => undefined,
) {
  const run = computed(() => {
    const id = read() ?? job.value?.id;
    return id === undefined ? undefined : runs[id];
  });
  watch(
    [run, () => run.value?.step, () => run.value?.fraction, () => run.value?.job],
    ([run]) => {
      busy.value = run?.step;
      if (!run) return;
      // A new Job's files are read before it has Stages; after that the bar is the whole Job's.
      progress.value = run.job ? runShare(run.job as AnyJob, run.fraction) : (run.fraction ?? 0);
      // A run that has ended keeps its last Job, which may have changed since, so the screen keeps the Job it loaded.
      if (run.step === undefined) error.value = run.error ?? error.value;
      else if (run.job) job.value = run.job as J;
    },
    { flush: 'sync' },
  );
}

/**
 * Runs a Job under its Web Lock from its last saved state, so neither a second click nor another tab repeats a Stage. Why a
 * turn stopped stays on its run. `stage` names the Stage a Job runs next: the step as each Stage begins, until the Stage
 * says more, as a Stage's first step can come only after its first model call.
 */
export async function runOnce<J extends { id: string; kind: string; done: readonly string[] }>(
  id: string,
  store: { list: () => Promise<J[]>; save: (job: J) => Promise<void> },
  run: (job: J, report: { save: (job: J) => Promise<void>; progress: (step: string, fraction: number) => void }) => Promise<J>,
  stage: (job: J) => string | undefined = () => undefined,
): Promise<void> {
  const attempt = await tryLock(`knowsis-job-${id}`, async () => {
    const job = (await store.list()).find((j) => j.id === id);
    if (!job) throw new Error('This is no longer saved in this browser.');
    runs[id] = { kind: job.kind, job, step: stage(job) ?? 'Starting…', fraction: 0 };
    try {
      runs[id].job = await run(job, {
        save: async (j) => {
          const before = (runs[id]!.job as J).done.length;
          runs[id]!.job = j;
          // A Stage has ended: the next one starts from none of it done, under its own name. After the last, the Job is whole.
          if (j.done.length > before) Object.assign(runs[id]!, { step: stage(j) ?? runs[id]!.step, fraction: undefined });
          await store.save(j);
        },
        progress: (step, fraction) => Object.assign(runs[id]!, { step, fraction }),
      });
    } catch (e) {
      runs[id]!.error = errorText(e, 'The run');
    } finally {
      runs[id]!.step = undefined;
      notifyRunEnded(runs[id]!.job as AnyJob, runs[id]!);
    }
  });
  if (attempt.locked) throw new Error('This is already running in another tab of Knowsis.');
}

/** The run records above, for a screen that only looks. */
export const tabRuns: Readonly<typeof runs> = runs;
