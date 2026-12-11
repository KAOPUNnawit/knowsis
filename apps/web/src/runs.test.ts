import { describe, expect, it } from 'vitest';
import { runOnce, tabRuns } from './runs.ts';

type Job = { id: string; kind: string; done: string[] };
const STAGES = ['plan', 'write', 'check'];
const name = (job: Job) => {
  const next = STAGES.find((s) => !job.done.includes(s));
  return next && `Stage ${next}…`;
};

describe('a run of a Job', () => {
  it('names each Stage as it starts, and starts its share from none, until the Stage says more', async () => {
    const seen: Array<[string | undefined, number | undefined]> = [];
    const look = () => seen.push([tabRuns.r1!.step, tabRuns.r1!.fraction]);
    let saved: Job = { id: 'r1', kind: 'deck', done: [] };
    await runOnce(
      'r1',
      { list: async () => [saved], save: async (job) => void (saved = job) },
      async (job, report) => {
        look();
        report.progress('Writing part 2 of 2', 0.5);
        look();
        // A save inside a Stage keeps its step.
        await report.save({ ...job });
        look();
        await report.save({ ...job, done: ['plan', 'write'] });
        look();
        // The last Stage ends with nothing named after it, and the screen counts the Job whole.
        await report.save({ ...job, done: STAGES });
        look();
        return saved;
      },
      name,
    );
    expect(seen).toEqual([
      ['Stage plan…', 0],
      ['Writing part 2 of 2', 0.5],
      ['Writing part 2 of 2', 0.5],
      ['Stage check…', undefined],
      ['Stage check…', undefined],
    ]);
    expect(tabRuns.r1!.step).toBeUndefined();
  });

  it('starts as before when the screen names no Stage', async () => {
    let step: string | undefined;
    await runOnce('r2', { list: async () => [{ id: 'r2', kind: 'lecture', done: [] }], save: async () => undefined }, async (job) => ((step = tabRuns.r2!.step), job));
    expect(step).toBe('Starting…');
  });
});
