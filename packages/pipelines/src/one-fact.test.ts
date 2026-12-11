import { describe, expect, it } from 'vitest';
import { ONE_FACT_RULE, dotProblems, joinsFacts } from './one-fact.ts';
import { RULE_AS_WRITTEN } from './one-fact.fixture.ts';

// The forms #330 names: a product and a compound unit pass, the spaced dot between facts does not.
const NOTATION = 'Write a product or a compound unit with × or an unspaced dot, as in "HR × SV" or "mg·kg⁻¹".';

describe('one fact per line', () => {
  it('passes a product written with × and a compound unit with an unspaced dot, and still refuses the spaced dot', () => {
    expect(joinsFacts('CO = HR × SV')).toBe(false);
    expect(joinsFacts('mg·kg⁻¹')).toBe(false);
    expect(joinsFacts('CO = HR · SV')).toBe(true);
  });

  it('tells the writer the form that passes, in the rule and in each problem', () => {
    expect(ONE_FACT_RULE).toBe(RULE_AS_WRITTEN);
    expect(ONE_FACT_RULE).toContain(NOTATION);
    expect(dotProblems([{ where: 'The line', text: 'CO = HR · SV' }, { where: 'The unit', text: 'mg·kg⁻¹' }], 'split it')).toEqual([
      `The line joins facts with " · ": "CO = HR · SV". One fact per line; split it. ${NOTATION}`,
    ]);
  });
});
