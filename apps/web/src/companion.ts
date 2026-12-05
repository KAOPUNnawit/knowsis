import type { Segment } from '@synapse/pipelines';
import { reactive } from 'vue';

// Synapse Local: the Companion answers on this computer. Synapse Web: it does not.
export const COMPANION = 'http://127.0.0.1:8780';

export interface Capabilities {
  gpus: string[];
  auto: string;
  whisperCpp: string[];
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

/** Sends a lecture file to the Companion's local speech-to-text and waits for its segments. */
export async function transcribeFile(file: File, onProgress: (fraction: number, message: string) => void): Promise<Segment[]> {
  const form = new FormData();
  form.append('file', file);
  const started = await fetch(`${COMPANION}/transcribe`, { method: 'POST', body: form });
  if (!started.ok) throw new Error(`The Companion could not start: ${(await started.json()).detail ?? started.status}`);
  const { id } = (await started.json()) as { id: string };
  for (;;) {
    await new Promise((done) => setTimeout(done, 1000));
    const status = (await (await fetch(`${COMPANION}/transcribe/${id}`)).json()) as {
      status: string;
      progress: number;
      message: string;
      segments: Segment[];
    };
    onProgress(status.progress, status.message);
    if (status.status === 'done') return status.segments;
    if (status.status === 'error') throw new Error(`Local transcription failed: ${status.message}`);
  }
}
