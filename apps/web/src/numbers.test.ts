import { describe, expect, it } from 'vitest';
import { numbersLine } from './numbers.ts';

const free = { usd: 0, unpriced: [] as string[] };
const n = (over: Partial<Parameters<typeof numbersLine>[0]> = {}) => ({ ms: 4 * 60_000, checked: 212, flags: 3, cost: { usd: 0.384, unpriced: [] as string[] }, ...over });

describe('the line of numbers on a finished handout', () => {
  it('joins time, claims, Flags and cost', () => {
    expect(numbersLine(n())).toBe('Made in 4 min · 212 claims checked · 3 Flags · about $0.38 at list prices');
  });

  it('rounds the time to the nearest minute and says so under a minute', () => {
    expect(numbersLine(n({ ms: 59_999 }))).toContain('Made in under a minute · ');
    expect(numbersLine(n({ ms: 60_000 }))).toContain('Made in 1 min · ');
    expect(numbersLine(n({ ms: 89_999 }))).toContain('Made in 1 min · ');
    expect(numbersLine(n({ ms: 150_000 }))).toContain('Made in 3 min · ');
  });

  it('leaves the time out when none was kept', () => {
    expect(numbersLine(n({ ms: undefined }))).toBe('212 claims checked · 3 Flags · about $0.38 at list prices');
  });

  it('leaves the claims out for a Job with no Verdicts, as a Lecture is', () => {
    expect(numbersLine(n({ checked: undefined }))).toBe('Made in 4 min · 3 Flags · about $0.38 at list prices');
  });

  it('says claim and Flag in the singular, and no Flags for none', () => {
    expect(numbersLine(n({ checked: 1, flags: 1 }))).toContain('1 claim checked · 1 Flag · ');
    expect(numbersLine(n({ flags: 0 }))).toContain('212 claims checked · no Flags · ');
  });

  it('shows the cost to the cent, and under a cent says so', () => {
    expect(numbersLine(n({ cost: { usd: 12.345, unpriced: [] } }))).toMatch(/about \$12\.35 at list prices$/);
    expect(numbersLine(n({ cost: { usd: 0.004, unpriced: [] } }))).toMatch(/under \$0\.01 at list prices$/);
  });

  it('says no model cost when nothing was paid for', () => {
    expect(numbersLine(n({ cost: free }))).toMatch(/ · no model cost$/);
  });

  it('names the models with no price instead of a wrong sum', () => {
    expect(numbersLine(n({ cost: { usd: 0.5, unpriced: ['openai:a', 'openai:b'] } }))).toMatch(/ · cost unknown for openai:a, openai:b$/);
  });
});
