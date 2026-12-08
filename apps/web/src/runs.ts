import { type Ref, reactive, watch } from 'vue';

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

/** The decks, lectures, cases and spot tests this tab is running, by Job id. */
const runs = reactive<Record<string, { job: unknown; step: string; fraction: number }>>({});

/** Keeps a screen on the run of the Job it shows, so one opened again mid-run finds the run it left. */
export function followRun<J extends { id: string }>(job: Ref<J | undefined>, busy: Ref<string | undefined>, progress: Ref<number>) {
  watch(
    () => {
      const run = job.value && runs[job.value.id];
      return run && { ...run };
    },
    (run) => {
      busy.value = run?.step;
      if (!run) return;
      progress.value = run.fraction;
      job.value = run.job as J;
    },
    { flush: 'sync' },
  );
}

/** Runs a Job under its Web Lock from its last saved state, so neither a second click nor another tab repeats a Stage. */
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
    } finally {
      delete runs[id];
    }
  });
  if (attempt.locked) throw new Error('This is already running in another tab of Knowsis.');
}

/** The decks, lectures, cases and spot tests this tab is running, for a screen that only looks. */
export const tabRuns: Readonly<Record<string, { step: string; fraction: number }>> = runs;
