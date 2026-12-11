import { describe, expect, it } from 'vitest';
import type { SpotJob } from './spot/schema.ts';
import { unresolved } from './references.ts';

describe('unresolved', () => {
  // An import runs this on the page's own thread, on whatever a ZIP holds, so its time must grow with the Job and no faster (#369).
  it('reads a Job of 20,000 files and 100,000 references to the last of them in well under five seconds', () => {
    const sources = Array.from({ length: 20_000 }, (_, i) => ({ id: `f${i}` }));
    const lecture = Array.from({ length: 100_000 }, () => ({ source: 'f19999', page: 1, shows: 'x' }));
    const job = { kind: 'spot', sources, written: [{ lecture }] } as unknown as SpotJob;
    const start = performance.now();
    expect(unresolved(job)).toBeUndefined();
    expect(performance.now() - start).toBeLessThan(5000);
  }, 120_000);
});
