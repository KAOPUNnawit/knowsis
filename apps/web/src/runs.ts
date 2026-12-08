import { type Ref, computed, reactive, watch } from 'vue';
import { errorText } from './errors.ts';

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
 * A deck, lecture, case or spot test this tab is running or has run, by Job id: its Job, what it is doing and how far (`step` is
 * unset once the turn ends), and why its last turn stopped (a new turn starts without it). Gone after a restart.
 */
const runs = reactive<Record<string, { job: unknown; step?: string | undefined; fraction: number; error?: string }>>({});

/** Keeps a screen on the run of the Job it shows, whichever screen started it: its step, its Job as it runs, and why it stopped. */
export function followRun<J extends { id: string }>(job: Ref<J | undefined>, busy: Ref<string | undefined>, progress: Ref<number>, error: Ref<string | undefined>) {
  const run = computed(() => job.value && runs[job.value.id]);
  watch(
    [run, () => run.value?.step, () => run.value?.fraction, () => run.value?.job],
    ([run]) => {
      busy.value = run?.step;
      if (!run) return;
      progress.value = run.fraction;
      // A run that has ended keeps its last Job, which may have changed since, so the screen keeps the Job it loaded.
      if (run.step === undefined) error.value = run.error;
      else job.value = run.job as J;
    },
    { flush: 'sync' },
  );
}

/** Runs a Job under its Web Lock from its last saved state, so neither a second click nor another tab repeats a Stage. Why a turn stopped stays on its run. */
export async function runOnce<J extends { id: string }>(
  id: string,
  store: { list: () => Promise<J[]>; save: (job: J) => Promise<void> },
  run: (job: J, report: { save: (job: J) => Promise<void>; progress: (step: string, fraction: number) => void }) => Promise<J>,
): Promise<void> {
  const attempt = await tryLock(`knowsis-job-${id}`, async () => {
    const job = (await store.list()).find((j) => j.id === id);
    if (!job) throw new Error('This is no longer saved in this browser.');
    runs[id] = { job, step: 'Starting…', fraction: 0 };
    try {
      runs[id].job = await run(job, {
        save: async (j) => {
          runs[id]!.job = j;
          await store.save(j);
        },
        progress: (step, fraction) => Object.assign(runs[id]!, { step, fraction }),
      });
    } catch (e) {
      runs[id]!.error = errorText(e, 'The run');
    } finally {
      runs[id]!.step = undefined;
    }
  });
  if (attempt.locked) throw new Error('This is already running in another tab of Knowsis.');
}
