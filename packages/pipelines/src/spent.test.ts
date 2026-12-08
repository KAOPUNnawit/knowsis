import { describe, expect, it } from 'vitest';
import { timeStage } from './spent.ts';

type Job = { spent: Partial<Record<'one' | 'two', number>>; note: string };
const start: Job = { spent: {}, note: '' };

describe('timeStage', () => {
  const world = () => {
    let t = 0;
    const saved: Job[] = [];
    return { advance: (ms: number) => void (t += ms), saved, deps: { save: async (j: Job) => void saved.push(j), now: () => new Date(t) } };
  };

  it('stamps the Stage with the time it took', async () => {
    const w = world();
    const job = await timeStage(start, 'one', w.deps, async () => (w.advance(5000), start));
    expect(job.spent).toEqual({ one: 5000 });
  });

  it('puts the time so far on a save made partway, and keeps it when the Stage then throws', async () => {
    const w = world();
    const run = async (d: typeof w.deps) => {
      w.advance(2000);
      await d.save(start);
      w.advance(3000);
      throw new Error('the provider failed');
    };
    await expect(timeStage(start, 'one', w.deps, run)).rejects.toThrow('the provider failed');
    expect(w.saved.map((j) => j.spent)).toEqual([{ one: 2000 }]);
  });

  it('adds a resumed turn to the time already kept', async () => {
    const w = world();
    const job = await timeStage({ ...start, spent: { one: 2000, two: 7 } }, 'one', w.deps, async () => (w.advance(500), { ...start, spent: { one: 2000, two: 7 } }));
    expect(job.spent).toEqual({ one: 2500, two: 7 });
  });
});
