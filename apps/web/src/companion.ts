import type { Segment } from '@knowsis/pipelines';
import { COMPANION, runCompanionJob } from '@knowsis/pipelines/companion';
import { reactive } from 'vue';

export interface Capabilities {
  gpus: string[];
  /** null when no speech-to-text backend is installed. */
  auto: string | null;
  whisperCpp: string[];
  /** Browsers whose sign-in the Companion can borrow to fetch a link; absent on a Companion that cannot fetch links. */
  cookieBrowsers?: string[];
}

export const local = reactive<{ checked: boolean; version?: string; capabilities?: Capabilities }>({ checked: false });

/** Asks the Companion whether it is running; quietly answers Knowsis Web when nothing listens. */
export async function detectCompanion(): Promise<void> {
  const was = local.version;
  try {
    const health = await fetch(`${COMPANION}/health`, { signal: AbortSignal.timeout(1500) });
    if (!health.ok) throw new Error(String(health.status));
    const body = (await health.json()) as { version: string };
    local.version = body.version;
    local.capabilities = (await (await fetch(`${COMPANION}/capabilities`)).json()) as Capabilities;
  } catch {
    delete local.version;
    delete local.capabilities;
  } finally {
    local.checked = true;
  }
  // The ChatGPT plan is the Companion's: read when one answers, and read again, which forgets it, when that one is gone.
  // The check ends once it is read, so a person signed in with ChatGPT is not asked to connect an AI meanwhile (#411).
  if (local.version || was) await import('./chatgpt.ts').then(({ readPlan }) => readPlan()).catch(() => undefined);
}

/** Sends a lecture file to the Companion's local speech-to-text and waits for its segments. */
export async function transcribeFile(file: File, onProgress: (fraction: number, message: string) => void, signal?: AbortSignal): Promise<Segment[]> {
  const form = new FormData();
  form.append('file', file);
  return (await runCompanionJob(form, onProgress, { start: 'The Companion could not start: ', fail: 'Local transcription failed: ' }, signal)).segments;
}

/**
 * Asks the Companion to fetch a lecture link (Drive, MDCU E-Learning, HLS, a media file or YouTube) and transcribe it.
 * `browser` names the browser whose sign-in the Companion may use; the cookies never leave it. A failure carries the
 * Companion's own plain sentence, which the screen shows as it is.
 */
export async function transcribeLink(link: string, browser: string | undefined, onProgress: (fraction: number, message: string) => void, signal?: AbortSignal) {
  const form = new FormData();
  form.append('link', link);
  if (browser) form.append('browser', browser);
  const { segments, title, durationSec } = await runCompanionJob(form, onProgress, undefined, signal);
  return { segments, title: title ?? undefined, durationSec: durationSec ?? undefined };
}

/** The browsers most people use, in the order the Lecture screen offers them. */
const COMMON_BROWSERS = ['chrome', 'firefox', 'safari'];

/** A Companion's browsers in two lists: the common ones it can read, and its others, which sit behind "Other browsers…". */
export function splitBrowsers(all: string[] = []): { common: string[]; others: string[] } {
  return { common: COMMON_BROWSERS.filter((b) => all.includes(b)), others: all.filter((b) => !COMMON_BROWSERS.includes(b)) };
}
