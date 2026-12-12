import { CompanionCannotStop } from '@knowsis/pipelines/companion';
import { afterEach, describe, expect, it } from 'vitest';
import { effectScope } from 'vue';
import { type Transcript, stopTranscription, takeEnd, transcribe, transcription } from './transcription.ts';

const TRANSCRIPT: Transcript = { name: 'NS EP.10', title: 'NS EP.10', durationSec: 180, segments: [{ start: 0, end: 4, text: 'สวัสดีครับ' }] };

/** The Knowsis App's side of one transcription: it reports a step when the test says, and ends when the test says. */
function app() {
  const signals: AbortSignal[] = [];
  let report = (_step: string, _fraction: number) => {};
  let finish = (_: Transcript) => {};
  let fail = (_: unknown) => {};
  const fetch = (said: typeof report, signal: AbortSignal) => {
    signals.push(signal);
    report = said;
    return new Promise<Transcript>((ok, no) => ((finish = ok), (fail = no)));
  };
  return { signals, fetch, report: (step: string, fraction: number) => report(step, fraction), finish: (t: Transcript) => finish(t), fail: (e: unknown) => fail(e) };
}

/** Starts a transcription as a Lecture screen does, then leaves that screen. */
function startAndLeave(fetch: ReturnType<typeof app>['fetch']) {
  const screen = effectScope();
  const run = screen.run(() => transcribe('Asking the Companion to fetch the link…', fetch))!;
  screen.stop();
  return run;
}

// One transcription for the whole tab: each test starts with none.
afterEach(() => void (transcription.value = undefined));

describe('the transcription on this computer', () => {
  it('goes on after the screen that started it is gone, says how far it is, and can still be stopped there', async () => {
    const knowsis = app();
    const run = startAndLeave(knowsis.fetch);
    expect(transcription.value).toMatchObject({ step: 'Asking the Companion to fetch the link…', fraction: 0 });
    knowsis.report('Downloading from Google Drive: 50%', 0.25);
    expect(transcription.value).toMatchObject({ step: 'Downloading from Google Drive: 50%', fraction: 0.25 });
    // A screen opened meanwhile has nothing to take while it runs.
    expect(takeEnd()).toBeUndefined();

    stopTranscription();
    expect(knowsis.signals[0]!.aborted).toBe(true);
    expect(transcription.value).toMatchObject({ step: 'Stopping…' });
    knowsis.fail(knowsis.signals[0]!.reason);
    await run;
    expect(takeEnd()).toEqual({ halted: 'stopped' });
    expect(transcription.value).toBeUndefined();
  });

  it('starts no second transcription while one runs, nor while its end waits for the Lecture screen', async () => {
    const first = app();
    const second = app();
    const run = transcribe('Sending the file to the Companion…', first.fetch);
    void transcribe('Sending the file to the Companion…', second.fetch);
    expect(second.signals).toHaveLength(0);
    first.finish(TRANSCRIPT);
    await run;
    void transcribe('Sending the file to the Companion…', second.fetch);
    expect(second.signals).toHaveLength(0);

    takeEnd();
    void transcribe('Sending the file to the Companion…', second.fetch);
    expect(second.signals).toHaveLength(1);
  });

  it('holds a transcript that comes back while no Lecture screen is shown, unanalysed, and hands it to one screen once', async () => {
    const knowsis = app();
    const run = startAndLeave(knowsis.fetch);
    knowsis.finish(TRANSCRIPT);
    await run;
    expect(transcription.value).toEqual({ ended: { transcript: TRANSCRIPT } });
    expect(takeEnd()).toEqual({ transcript: TRANSCRIPT });
    expect(takeEnd()).toBeUndefined();
  });

  it('ends at once as going on with a Knowsis App that cannot stop, and with its own words when it fails', async () => {
    const old = app();
    const stopped = transcribe('Asking the Companion to fetch the link…', old.fetch);
    stopTranscription();
    old.fail(new CompanionCannotStop());
    await stopped;
    expect(takeEnd()).toEqual({ halted: 'goes on' });

    const failing = app();
    const failed = transcribe('Asking the Companion to fetch the link…', failing.fetch);
    failing.fail(new Error('That video is private.'));
    await failed;
    expect(takeEnd()).toEqual({ error: 'That video is private.' });
  });
});
