import { ref } from 'vue';
import type { RouteLocationRaw } from 'vue-router';
import { JOB_KIND, jobTitle, jobTo } from './jobs.ts';
import type { AnyJob } from './job-zip.ts';
import { type Run, jobStatus, statusWords } from './status.ts';

/** Whether a page can show a notification itself: Android Chrome throws on `new Notification` and needs a service worker. */
export const canNotify = typeof window !== 'undefined' && 'Notification' in window && !/Android/i.test(navigator.userAgent);

export const permission = ref<NotificationPermission | undefined>(canNotify ? Notification.permission : undefined);

/** Asks the browser for permission. Only the button's click calls this. */
export async function askToNotify(): Promise<void> {
  permission.value = await Notification.requestPermission();
}

type Note = { title: string; body: string; tag: string; to: RouteLocationRaw };

/** One notification, to a person who asked and is looking at another tab. Pressing it brings the tab forward and opens `to`. */
function tell(make: () => Note): void {
  if (!canNotify || permission.value !== 'granted' || !document.hidden) return;
  // Nothing here may break the run that ended: not a Job too odd to describe, not a browser that refuses.
  try {
    const { title, body, tag, to } = make();
    const note = new Notification(title, { body: body.slice(0, 200), tag });
    note.onclick = () => {
      window.focus();
      // The router reads `location` when it loads, so it is loaded when asked for, as tests without a page import this module.
      void import('./router.ts').then(({ router }) => router.push(to));
      note.close();
    };
  } catch {
    // No notification, and the run stands as it ended.
  }
}

/** A run of this tab ended: the Job's title, and its status in the Recent list's words. */
export function notifyRunEnded(job: AnyJob, run: Run): void {
  tell(() => ({ title: jobTitle(job), body: `${JOB_KIND[job.kind]}: ${statusWords(jobStatus(job, run)).words}`, tag: job.id, to: jobTo(job) }));
}

const BLOCK = { waiting: 'waiting for plan approval', review: 'ready for Review', stopped: 'stopped', done: 'done', paused: 'part-way', running: 'running' } as const;

/** A queued block's turn ended: one notification for the block, not one per handout, counting its Jobs by where they stand. It opens the Library, where plans are approved. */
export function notifyBlockEnded(block: string, jobs: readonly { job: AnyJob; run: Run }[]): void {
  tell(() => {
    const count = new Map<string, number>();
    for (const { job, run } of jobs) {
      const words = BLOCK[jobStatus(job, run).state];
      count.set(words, (count.get(words) ?? 0) + 1);
    }
    return { title: `Block of ${jobs.length} handout${jobs.length === 1 ? '' : 's'}`, body: [...count].map(([words, n]) => `${n} ${words}`).join(', '), tag: block, to: '/library' };
  });
}
