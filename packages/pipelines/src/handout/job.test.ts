import type { Flag, Review } from '@knowsis/core';
import { describe, expect, it } from 'vitest';
import { HandoutJob, PLAN_WAIT, approvePlan, newHandoutJob, waitingFor } from './job.ts';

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
    expect(newHandoutJob('h-1', source, { batch: 'b-1' }).batch).toBe('b-1');
  });
});

describe('what a Job waits for a person to do', () => {
  const job = (done: HandoutJob['done']): HandoutJob => ({ ...newHandoutJob('h-1', source, { batch: 'b-1' }), done });
  const flag = (id: string): Flag => ({ id, origin: 'verifier', severity: 'high', kind: 'contradicted', message: 'Slide 2 says otherwise.' });
  const review = (flagId: string): Review => ({ flagId, decision: 'approve', reviewer: 'Tutor Ploy', at: '2026-12-05T10:00:00.000Z' });
  const checked = ['inventory', 'plan', 'papers', 'pages', 'build', 'factcheck'] as const;

  it('is nothing before the topic plan, where a runner goes on', () => {
    expect(waitingFor(job([]))).toBeUndefined();
    expect(waitingFor(job(['inventory']))).toBeUndefined();
  });

  it('is the approval of the topic plan, until a person gives it or the past-paper Stage has run', () => {
    expect(waitingFor(job(['inventory', 'plan']))).toBe(PLAN_WAIT);
    const approved = approvePlan(job(['inventory', 'plan']));
    expect(approved.log.at(-1)).toMatchObject({ stage: 'plan', kind: 'note' });
    expect(waitingFor(approved)).toBeUndefined();
    expect(waitingFor(job(['inventory', 'plan', 'papers']))).toBeUndefined();
  });

  it('is the Review of its own Flags once every Stage that runs by itself is done, then the publish', () => {
    const flagged = { ...job([...checked]), flags: [flag('a'), flag('b')] };
    expect(waitingFor(flagged)).toBe('review 2 flags');
    expect(waitingFor({ ...flagged, reviews: [review('a')] })).toBe('review 1 flag');
    expect(waitingFor({ ...flagged, reviews: [review('a'), review('b')] })).toBe('publish it');
    expect(waitingFor(job([...checked]))).toBe('publish it');
  });
});
