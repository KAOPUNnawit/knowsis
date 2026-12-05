import type { Segment } from '@synapse/pipelines';
import { reactive } from 'vue';

// Synapse Local: the Companion answers on this computer. Synapse Web: it does not.
export const COMPANION = 'http://127.0.0.1:8780';

export interface Capabilities {
  gpus: string[];
  auto: string;
  whisperCpp: string[];
  /** Browsers whose sign-in the Companion can borrow to fetch a link; absent on a Companion that cannot fetch links. */
  cookieBrowsers?: string[];
}

export const local = reactive<{ checked: boolean; version?: string; capabilities?: Capabilities }>({ checked: false });

/** Asks the Companion whether it is running; quietly answers Synapse Web when nothing listens. */
export async function detectCompanion(): Promise<void> {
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
}

interface JobStatus {
  status: string;
  progress: number;
  message: string;
  segments: Segment[];
  title: string | null;
  durationSec: number | null;
}

/** Starts a transcription job and polls it to the end. `said` prefixes the Companion's own words when it fails to start or fails mid-job. */
async function runJob(form: FormData, onProgress: (fraction: number, message: string) => void, said = { start: '', fail: '' }): Promise<JobStatus> {
  const started = await fetch(`${COMPANION}/transcribe`, { method: 'POST', body: form });
  if (!started.ok) throw new Error(`${said.start}${(await started.json()).detail ?? started.status}`);
  const { id } = (await started.json()) as { id: string };
  for (;;) {
    await new Promise((done) => setTimeout(done, 1000));
    const status = (await (await fetch(`${COMPANION}/transcribe/${id}`)).json()) as JobStatus;
    onProgress(status.progress, status.message);
    if (status.status === 'done') return status;
    if (status.status === 'error') throw new Error(`${said.fail}${status.message}`);
  }
}

/** Sends a lecture file to the Companion's local speech-to-text and waits for its segments. */
export async function transcribeFile(file: File, onProgress: (fraction: number, message: string) => void): Promise<Segment[]> {
  const form = new FormData();
  form.append('file', file);
  return (await runJob(form, onProgress, { start: 'The Companion could not start: ', fail: 'Local transcription failed: ' })).segments;
}

/**
 * Asks the Companion to fetch a lecture link (Drive, MDCU E-Learning, HLS, a media file or YouTube) and transcribe it.
 * `browser` names the browser whose sign-in the Companion may use; the cookies never leave it. A failure carries the
 * Companion's own plain sentence, which the screen shows as it is.
 */
export async function transcribeLink(link: string, browser: string | undefined, onProgress: (fraction: number, message: string) => void) {
  const form = new FormData();
  form.append('link', link);
  if (browser) form.append('browser', browser);
  const { segments, title, durationSec } = await runJob(form, onProgress);
  return { segments, title: title ?? undefined, durationSec: durationSec ?? undefined };
}
