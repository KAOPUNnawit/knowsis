import { describe, expect, it, vi } from 'vitest';

vi.mock('./notify.ts', () => ({ notifyRunEnded: () => undefined }));
const { haltRun, halts, runOnce, tabRuns } = await import('./runs.ts');

type Job = { id: string; kind: string; stopped?: string };

/** A store of one Job, and a run that waits for its signal and then rejects as a Pipeline does on a halt. */
function world(job: Job) {
  const saved: Job[] = [];
  const store = { list: async () => [saved.at(-1) ?? job], save: async (j: Job) => void saved.push(structuredClone(j)) };
  const signals: AbortSignal[] = [];
  const run = async (j: Job, report: { signal?: AbortSignal }) => {
    signals.push(report.signal!);
    await new Promise((_, halted) => report.signal!.addEventListener('abort', () => halted(report.signal!.reason)));
    return j;
  };
  return { saved, store, signals, run };
}

describe('Pause and Stop on a run of this tab', () => {
  it('Pause ends the run with no error and no mark, and nothing is saved after it', async () => {
    const { saved, store, signals, run } = world({ id: 'd-1', kind: 'deck' });
    const turn = runOnce('d-1', store, run);
    await vi.waitFor(() => expect(signals).toHaveLength(1));
    expect(halts('d-1')).toBe(true);
    haltRun('d-1', 'pause');
    await turn;
    expect(signals[0]!.aborted).toBe(true);
    expect(tabRuns['d-1']).toMatchObject({ step: undefined });
    expect(tabRuns['d-1']!.error).toBeUndefined();
    expect(halts('d-1')).toBe(false);
    expect(saved).toEqual([]);
  });

  it('Stop ends the run the same way and saves the Job marked stopped by the person', async () => {
    const { saved, store, signals, run } = world({ id: 'd-2', kind: 'deck' });
    const turn = runOnce('d-2', store, run);
    await vi.waitFor(() => expect(signals).toHaveLength(1));
    haltRun('d-2', 'stop');
    await turn;
    expect(tabRuns['d-2']!.error).toBeUndefined();
    expect(saved).toHaveLength(1);
    expect(saved[0]!.stopped).toMatch(/^\d{4}-\d\d-\d\dT/);
    expect((tabRuns['d-2']!.job as Job).stopped).toBe(saved[0]!.stopped);
  });

  it('a run the person starts again clears the mark before its first Stage', async () => {
    const { saved, store, signals, run } = world({ id: 'd-3', kind: 'deck', stopped: '2026-12-11T10:00:00.000Z' });
    const turn = runOnce('d-3', store, run);
    await vi.waitFor(() => expect(signals).toHaveLength(1));
    expect(saved).toEqual([{ id: 'd-3', kind: 'deck' }]);
    haltRun('d-3', 'pause');
    await turn;
  });

  it('does nothing to a Job this tab is not running', () => {
    expect(halts('none')).toBe(false);
    expect(() => haltRun('none', 'stop')).not.toThrow();
  });
});
