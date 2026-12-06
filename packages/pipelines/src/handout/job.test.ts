import { describe, expect, it } from 'vitest';
import { HandoutJob, newHandoutJob } from './job.ts';

const source = { id: 'h-1', name: 'heme.pdf', pageCount: 1, pages: [{ page: 1, text: 'Heme', landscape: true }] };
const saved = () => JSON.parse(JSON.stringify(newHandoutJob('h-1', source)));

describe('the batch id of a handout Job', () => {
  it('is absent from a Job saved before batches, which still opens', () => {
    expect(saved()).not.toHaveProperty('batch');
    expect(HandoutJob.parse(saved()).batch).toBeUndefined();
  });

  it('is kept by a Job that has one, and an empty one is refused', () => {
    expect(HandoutJob.parse({ ...saved(), batch: 'b-mxaj015c' }).batch).toBe('b-mxaj015c');
    expect(HandoutJob.safeParse({ ...saved(), batch: '' }).error?.issues[0]?.path).toEqual(['batch']);
  });
});
