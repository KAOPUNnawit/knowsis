import type { HandoutJob } from '@knowsis/pipelines/jobs';
import { reactive } from 'vue';

// What the history reads of a handout's run, apart from the runner (handouts.ts), which brings the Stage code and
// more than a list of Jobs needs (#361).

/**
 * A handout this tab is making or has made, by Job id: its Job (unset while the lecture is read), what it is doing and how far
 * (`step` is unset once the turn ends), and why its last turn stopped (a new turn starts without it). Gone after a restart.
 */
export const live = reactive<
  Record<string, { job?: HandoutJob; step?: string | undefined; fraction?: number | undefined; error?: string | undefined; halt?: AbortController; why?: 'pause' | 'stop' }>
>({});

/** The Job as the runner has it while it runs this Job, else as saved. */
export const current = (saved: HandoutJob): HandoutJob => (live[saved.id]?.step !== undefined && live[saved.id]!.job) || saved;
