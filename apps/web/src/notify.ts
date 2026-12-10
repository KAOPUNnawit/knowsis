import { ref } from 'vue';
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

/** Tells a person who is looking at another tab that a run of this tab ended: the Job's title, and its status in the Recent list's words. */
export function notifyRunEnded(job: AnyJob, run: Run): void {
  if (!canNotify || permission.value !== 'granted' || !document.hidden) return;
  try {
    const note = new Notification(jobTitle(job), { body: `${JOB_KIND[job.kind]}: ${statusWords(jobStatus(job, run)).words}`, tag: job.id });
    note.onclick = () => {
      window.focus();
      // The router reads `location` when it loads, so it is loaded when asked for, as tests without a page import this module.
      void import('./router.ts').then(({ router }) => router.push(jobTo(job)));
      note.close();
    };
  } catch {
    // A browser that refuses a notification must not break the run.
  }
}
