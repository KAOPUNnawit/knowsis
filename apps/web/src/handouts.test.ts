import type { Flag, Review } from '@knowsis/core';
import { type HandoutJob, newHandoutJob } from '@knowsis/pipelines';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const store = new Map<string, HandoutJob>();
const heldLocks = new Set<string>();
const runCalls: Array<{ id: string; done: HandoutJob['done']; until?: string | undefined }> = [];
let runImpl: (job: HandoutJob, save: (j: HandoutJob) => Promise<void>, until?: string) => Promise<HandoutJob>;

const put = async (j: HandoutJob) => {
  store.set(j.id, JSON.parse(JSON.stringify(j)));
};

vi.mock('./jobs.ts', () => ({
  saveJob: put,
  updateJob: put,
  loadJob: async (id: string) => {
    const j = store.get(id);
    return j ? (JSON.parse(JSON.stringify(j)) as HandoutJob) : undefined;
  },
  listJobs: async () => [...store.values()].map((j) => JSON.parse(JSON.stringify(j)) as HandoutJob),
  fileBytes: async () => new Uint8Array(),
  fileUrl: async () => undefined,
  putFile: async () => undefined,
}));

vi.mock('./ai.ts', () => ({ gateway: async () => ({}) }));
vi.mock('./measure.ts', () => ({ measureHandout: async () => ({ overflow: [], diagramErrors: [] }) }));
vi.mock('./pdf.ts', () => ({ renderPdf: async () => [] }));
vi.mock('./papers.ts', () => ({ readPaperFiles: async () => [] }));

vi.mock('@knowsis/pipelines', async (actual) => {
  const real = await actual<typeof import('@knowsis/pipelines')>();
  return {
    ...real,
    runHandout: async (job: HandoutJob, deps: { save: (j: HandoutJob) => Promise<void> }, until?: string) => {
      runCalls.push({ id: job.id, done: [...job.done], until });
      return runImpl(job, deps.save, until);
    },
  };
});

const { approveJobPlan, live, runBatch, runJob } = await import('./handouts.ts');

const makeJob = (id: string, overrides: Partial<HandoutJob> = {}): HandoutJob => ({
  ...newHandoutJob(id, { id, name: `${id}.pdf`, pageCount: 1, pages: [{ page: 1, text: 'Slide 1', landscape: true }] }, { batch: 'b-1' }),
  ...overrides,
});

const CHECKED: HandoutJob['done'] = ['inventory', 'plan', 'papers', 'pages', 'build', 'factcheck'];

function stubWebLocks() {
  vi.stubGlobal('navigator', {
    locks: {
      request: async <T>(name: string, opts: { ifAvailable?: boolean }, cb: (lock: { name: string } | null) => Promise<T>) => {
        if (opts.ifAvailable && heldLocks.has(name)) return cb(null);
        heldLocks.add(name);
        try {
          return await cb({ name });
        } finally {
          heldLocks.delete(name);
        }
      },
    },
  });
}

describe('per-Job lock and fresh IndexedDB reads in handouts.ts', () => {
  beforeEach(() => {
    store.clear();
    heldLocks.clear();
    runCalls.length = 0;
    for (const k of Object.keys(live)) delete live[k];
    stubWebLocks();
    runImpl = async (job, save, until) => {
      const done: HandoutJob['done'] = until === 'plan' ? ['inventory', 'plan'] : CHECKED;
      const next = { ...job, done };
      await save(next);
      return next;
    };
  });

  afterEach(() => vi.unstubAllGlobals());

  it('refuses a second concurrent runner on the same Job and makes zero model calls', async () => {
    store.set('h-1', makeJob('h-1', { done: [] }));
    let release!: () => void;
    const gate = new Promise<void>((ok) => (release = ok));
    runImpl = async (job, save) => {
      await gate;
      const next = { ...job, done: CHECKED };
      await save(next);
      return next;
    };

    const first = runJob('h-1');
    await vi.waitFor(() => expect(runCalls).toHaveLength(1));
    expect(heldLocks.has('knowsis-job-h-1')).toBe(true);

    const second = await runJob('h-1');
    expect(second.status).toBe('locked');
    expect(runCalls).toHaveLength(1);

    release();
    expect((await first).status).toBe('done');
    expect(heldLocks.has('knowsis-job-h-1')).toBe(false);
  });

  it('reads the fresh Job inside the lock and skips running when IndexedDB is already done', async () => {
    store.set('h-done', makeJob('h-done', { done: CHECKED }));
    const shown: HandoutJob[] = [];
    const res = await runJob('h-done', { show: (j) => shown.push(j) });
    expect(res.status).toBe('skipped');
    expect(runCalls).toHaveLength(0);
    expect(shown[0]?.done).toEqual(CHECKED);
  });

  it('runBatch skips a Job currently locked by another runner and still plans the next queued Job', async () => {
    store.set('h-1', makeJob('h-1', { createdAt: '2026-12-06T01:00:00.000Z', done: ['inventory', 'plan', 'papers'] }));
    store.set('h-2', makeJob('h-2', { createdAt: '2026-12-06T02:00:00.000Z', done: [] }));
    heldLocks.add('knowsis-job-h-1');

    const ok = await runBatch('b-1');
    expect(ok).toBe(true);
    expect(runCalls).toEqual([{ id: 'h-2', done: [], until: 'plan' }]);
    expect(store.get('h-2')?.done).toEqual(['inventory', 'plan']);
  });

  it('approveJobPlan approves a waiting plan, ignores a stale reviewed Job, and refuses a locked Job', async () => {
    const waiting = makeJob('h-wait', { done: ['inventory', 'plan'] });
    store.set('h-wait', waiting);
    expect(await approveJobPlan('h-wait')).toBe('approved');
    expect(store.get('h-wait')?.log.some((e) => e.stage === 'plan' && e.kind === 'note')).toBe(true);
    // Approving a second time is a no-op.
    expect(await approveJobPlan('h-wait')).toBe('stale');

    const flag: Flag = { id: 'f-1', origin: 'verifier', severity: 'high', kind: 'contradicted', message: 'Wrong.' };
    const review: Review = { flagId: 'f-1', decision: 'reject', reviewer: 'Tutor Ploy', at: '2026-12-06T05:00:00.000Z' };
    const reviewed = makeJob('h-rev', { done: CHECKED, flags: [flag], reviews: [review] });
    store.set('h-rev', reviewed);
    expect(await approveJobPlan('h-rev')).toBe('stale');
    expect(store.get('h-rev')?.reviews).toHaveLength(1);
    expect(store.get('h-rev')?.done).toEqual(CHECKED);

    store.set('h-lock', makeJob('h-lock', { done: ['inventory', 'plan'] }));
    heldLocks.add('knowsis-job-h-lock');
    expect(await approveJobPlan('h-lock')).toBe('locked');
    expect(store.get('h-lock')?.log).toHaveLength(0);
  });
});
