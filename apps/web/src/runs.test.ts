import { describe, expect, it, vi } from 'vitest';

vi.mock('./notify.ts', () => ({ notifyRunEnded: () => undefined }));
const { haltRun, halting, halts, runOnce, tabRuns } = await import('./runs.ts');

type Job = { id: string; kind: string; done: string[]; stopped?: string };

/**
 * A store of one Job, and a run that waits for its signal and then rejects as a Pipeline does on a halt. With `ending`,
 * the halted run rejects only once `end()` is called, as a run in a provider's rate-limit wait or in the Build Stage does.
 */
function world(job: Job, ending = false) {
  const saved: Job[] = [];
  const store = { list: async () => [saved.at(-1) ?? job], save: async (j: Job) => void saved.push(JSON.parse(JSON.stringify(j)) as Job) };
  const signals: AbortSignal[] = [];
  let end = () => {};
  const ended = ending ? new Promise<void>((go) => (end = go)) : Promise.resolve();
  const run = async (j: Job, report: { signal?: AbortSignal }) => {
    signals.push(report.signal!);
    await new Promise((_, halted) => report.signal!.addEventListener('abort', () => void ended.then(() => halted(report.signal!.reason))));
    return j;
  };
  return { saved, store, signals, run, end: () => end() };
}

describe('Pause and Stop on a run of this tab', () => {
  it('Pause ends the run with no error and no mark, and nothing is saved after it', async () => {
    const { saved, store, signals, run } = world({ id: 'd-1', kind: 'deck', done: [] });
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
    const { saved, store, signals, run } = world({ id: 'd-2', kind: 'deck', done: ['plan'] });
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
    const { saved, store, signals, run } = world({ id: 'd-3', kind: 'deck', done: [], stopped: '2026-12-11T10:00:00.000Z' });
    const turn = runOnce('d-3', store, run);
    await vi.waitFor(() => expect(signals).toHaveLength(1));
    expect(saved).toEqual([{ id: 'd-3', kind: 'deck', done: [] }]);
    haltRun('d-3', 'pause');
    await turn;
  });

  it('does nothing to a Job this tab is not running', () => {
    expect(halts('none')).toBe(false);
    expect(halting('none')).toEqual({ running: false });
    expect(() => haltRun('none', 'stop')).not.toThrow();
  });

  it("a Stop that ends a run of a Job with no Stage left, such as a lecture's handout check, marks nothing", async () => {
    const { saved, store, signals, run } = world({ id: 'l-1', kind: 'lecture', done: ['transcribe', 'analyze'] });
    const turn = runOnce('l-1', store, run);
    await vi.waitFor(() => expect(signals).toHaveLength(1));
    haltRun('l-1', 'stop');
    await turn;
    expect(saved).toEqual([]);
    expect(tabRuns['l-1']!.error).toBeUndefined();
    expect(halting('l-1')).toEqual({ running: false, why: 'stop' });
  });

  it('a Stop pressed while a Pause is still ending wins: the run ends stopped and the Job is marked', async () => {
    const { saved, store, signals, run, end } = world({ id: 'd-4', kind: 'deck', done: ['plan'] }, true);
    const turn = runOnce('d-4', store, run);
    await vi.waitFor(() => expect(signals).toHaveLength(1));
    haltRun('d-4', 'pause');
    haltRun('d-4', 'stop');
    end();
    await turn;
    expect(saved).toHaveLength(1);
    expect(saved[0]!.stopped).toMatch(/^\d{4}-\d\d-\d\dT/);
  });

  it('says while a run ends which press ends it, keeps a Stop over a later Pause, and says once it has ended how it ended', async () => {
    const { store, signals, run, end } = world({ id: 'd-5', kind: 'deck', done: [] }, true);
    const turn = runOnce('d-5', store, run);
    await vi.waitFor(() => expect(signals).toHaveLength(1));
    expect(halting('d-5')).toEqual({ running: true });
    haltRun('d-5', 'pause');
    expect(halting('d-5')).toEqual({ running: true, why: 'pause' });
    haltRun('d-5', 'stop');
    haltRun('d-5', 'pause');
    expect(halting('d-5')).toEqual({ running: true, why: 'stop' });
    end();
    await turn;
    expect(halting('d-5')).toEqual({ running: false, why: 'stop' });
  });

  it('a run that finishes in spite of a press says no halt, and a new run starts with none', async () => {
    const { store } = world({ id: 'd-6', kind: 'deck', done: [] });
    let finish = () => {};
    const done = new Promise<void>((go) => (finish = go));
    const turn = runOnce('d-6', store, async (j: Job) => (await done, { ...j, done: ['plan'] }));
    await vi.waitFor(() => expect(halts('d-6')).toBe(true));
    haltRun('d-6', 'pause');
    finish();
    await turn;
    expect(halting('d-6')).toEqual({ running: false });
  });
});
