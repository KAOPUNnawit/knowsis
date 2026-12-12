import type { Segment } from '@knowsis/pipelines';
import { CompanionCannotStop } from '@knowsis/pipelines/companion';
import { shallowRef } from 'vue';

/** What the Knowsis App sent back, with what the lecture's Job is made from. */
export type Transcript = { name: string; title?: string; durationSec: number; segments: Segment[] };
/** How a transcription ended: with its transcript, after a Stop (ended at the Knowsis App, or going on there), or why it failed. */
export type Ended = { transcript: Transcript } | { halted: 'stopped' | 'goes on' } | { error: string };

/**
 * The one transcription the Knowsis App runs for the Lecture screen. While it runs: its step, how far it is through the
 * lecture's Job, and its Stop. Once it has ended: how, until a Lecture screen takes that. It outlives the screen that
 * started it, so a transcript that comes back while no Lecture screen is shown waits there, and nothing analyses it.
 */
export const transcription = shallowRef<{ step: string; fraction: number; halt: AbortController } | { ended: Ended }>();

/** Starts a transcription on this computer, unless one runs or its end still waits. */
export async function transcribe(step: string, fetch: (report: (step: string, fraction: number) => void, signal: AbortSignal) => Promise<Transcript>): Promise<void> {
  if (transcription.value) return;
  const halt = new AbortController();
  transcription.value = { step, fraction: 0, halt };
  let ended: Ended;
  try {
    ended = { transcript: await fetch((step, fraction) => (transcription.value = { step, fraction, halt }), halt.signal) };
  } catch (e) {
    ended = e instanceof CompanionCannotStop ? { halted: 'goes on' } : halt.signal.aborted ? { halted: 'stopped' } : { error: e instanceof Error ? e.message : String(e) };
  }
  transcription.value = { ended };
}

/** Stop: the Knowsis App ends the transcription at the end of its current step, and until then it is stopping. */
export function stopTranscription(): void {
  const now = transcription.value;
  if (!now || 'ended' in now) return;
  now.halt.abort();
  transcription.value = { ...now, step: 'Stopping…' };
}

/** How the transcription ended, for the Lecture screen in view; from then on it is that screen's. */
export function takeEnd(): Ended | undefined {
  const now = transcription.value;
  if (!now || !('ended' in now)) return undefined;
  transcription.value = undefined;
  return now.ended;
}
