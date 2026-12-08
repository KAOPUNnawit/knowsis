import type { Flag } from '@knowsis/core';
import { describe, expect, it } from 'vitest';
import { lectureScorecard, scoreLecture, scoreSeeded, seededScorecard } from './score.ts';
import type { KnownIssue, LectureSet, Seeded, SeededSet } from './sets.ts';

const at = (id: string, start: number, message = `Flag ${id}`): Flag => ({
  id,
  origin: 'lecture-check',
  severity: 'medium',
  kind: 'factual_error',
  message,
  locator: { kind: 'time', sourceId: 'v', start, end: start },
});
const known: KnownIssue[] = [
  { id: 'k1', times: ['00:08:38', '00:08:48'], kind: 'misspoken', what: 'A2 is the aortic component.' },
  { id: 'k2', times: ['00:39:31'], kind: 'factual_error', what: 'Hypercalcemia raises the threshold.' },
  { id: 'k3', times: ['01:14:44'], kind: 'oversimplified', what: 'Leg MAP is slightly lower.' },
];

describe('lecture scoring', () => {
  it('finds a known issue by a Flag inside the tolerance of any of its times, and misses one outside it', () => {
    const score = scoreLecture([at('a', 8 * 60 + 50), at('b', 39 * 60 + 31 + 46)], known, 45);
    expect(score.rows.map((r) => r.found?.id)).toEqual(['a', undefined, undefined]);
    expect(score.extra.map((f) => f.id)).toEqual(['b']);
    expect(score.recall).toBeCloseTo(1 / 3);
  });

  it('lets one Flag find one known issue only, the nearest Flag winning', () => {
    // k1 sits 2 s from `close` and 18 s from `far`; k1-again sits 10 s from `close` and 30 s from `far`.
    const near = [{ ...known[0]!, id: 'k1', times: ['00:08:38'] }, { ...known[0]!, id: 'k1-again', times: ['00:08:50'] }];
    const score = scoreLecture([at('far', 8 * 60 + 20), at('close', 8 * 60 + 40)], near, 45);
    expect(score.rows.map((r) => r.found?.id)).toEqual(['close', 'far']);
    expect(score.extra).toEqual([]);
  });

  it('writes a scorecard with found or missed per known issue, the rule it used and the extra Flags', () => {
    const set: LectureSet = { kind: 'lecture', name: 'CVS EP.1', url: 'https://www.youtube.com/watch?v=QYNaUkXtS-E', durationSec: 5890, toleranceSec: 45, source: 'The pinned fixes.', known };
    const card = lectureScorecard(
      set,
      { preset: 'Balanced', models: 'transcribe google:gemini-4-hydrogen', date: '2026-12-05', tokens: { input: 812_000, output: 41_500 } },
      scoreLecture([at('a', 518, '“A2 is atrial” · A2 is aortic'), at('x', 3000, 'An extra | flag')], known, 45),
    );
    expect(card).toContain('**Recall: 1 of 3 (33%).** Extra Flags: 1');
    expect(card).toContain('starts within 45 seconds');
    expect(card).toContain('| 1 | A2 is the aortic component. | 00:08:38, 00:08:48 | found at 00:08:38 | “A2 is atrial” · A2 is aortic |');
    expect(card).toContain('| 2 | Hypercalcemia raises the threshold. | 00:39:31 | missed |  |');
    expect(card).toContain('| 00:50:00 | factual_error | An extra \\| flag |');
    expect(card).toContain('Tokens: 812k in, 42k out.');
  });
});

const seeded: Seeded[] = [
  { id: 's1', claim: 't1.s1.b1', wrong: 'x', what: 'AIP is PBG deaminase.', checkedBy: 'Ploy' },
  { id: 's2', claim: 't1.s1.b2', wrong: 'y', what: 'Lead inhibits ALA dehydratase.', checkedBy: 'Ploy' },
];
const verifierFlag = (claimId: string, kind: Flag['kind'] = 'contradicted'): Flag => ({ id: `flag-${claimId}`, origin: 'verifier', severity: 'high', kind, message: `On ${claimId}`, claimId });

describe('seeded-error scoring', () => {
  it('counts only verifier Flags on the planted Claim as found, and every other verifier Flag as extra', () => {
    const rule: Flag = { id: 'flag-dose-t1.s1.b2', origin: 'rule', severity: 'high', kind: 'uncertain', message: 'dose', claimId: 't1.s1.b2' };
    const score = scoreSeeded([verifierFlag('t1.s1.b1', 'unsupported'), rule, verifierFlag('t2.s1.b1')], seeded, []);
    expect(score.rows.map((r) => r.found?.kind)).toEqual(['unsupported', undefined]);
    expect(score.extra.map((f) => f.claimId)).toEqual(['t2.s1.b1']);
    expect(score.recall).toBe(0.5);
    expect(score.precision).toBe(0.5);
  });

  it('does not count a Flag on a planted Claim as a find when no model judged that Claim (#266)', () => {
    const verdict = (claimId: string, rationale: string, kind: 'contradicted' | 'uncertain' = 'contradicted') => ({ claimId, verdict: kind, model: 'google:gemini-4-carbon', rationale, quote: null, fix: null });
    const verdicts = [
      verdict('t1.s1.b1', 'The page names PBG deaminase.'),
      verdict('t1.s1.b2', 'The verifier returned no verdict for this claim.', 'uncertain'),
      verdict('t2.s1.b1', 'No model from another family could check this; a person must.', 'uncertain'),
    ];
    const score = scoreSeeded([verifierFlag('t1.s1.b1'), verifierFlag('t1.s1.b2', 'uncertain'), verifierFlag('t2.s1.b1', 'uncertain')], seeded, verdicts);
    expect(score.rows.map((r) => r.found?.claimId)).toEqual(['t1.s1.b1', undefined]);
    expect(score.recall).toBe(0.5);
    // A stand-in's Flag is no model's Flag, so it is neither a find nor an extra Flag.
    expect(score.extra).toEqual([]);
    expect(score.precision).toBe(1);
  });

  it('reports no precision when the verifier raised no Flags', () => {
    expect(scoreSeeded([], seeded, []).precision).toBeUndefined();
  });

  it('writes one column per verifier run', () => {
    const set: SeededSet = { kind: 'handout', name: 'Heme seeded', jobFile: 'jobs/heme.job.json', source: 'Planted by hand.', seeded };
    const card = seededScorecard(set, { preset: 'Best quality', writtenBy: 'anthropic:claude-opus-5-5', date: '2026-12-05' }, [
      { label: 'Cross-family: Gemini 4 Carbon', tokens: { input: 90_000, output: 3_000 }, score: scoreSeeded([verifierFlag('t1.s1.b1'), verifierFlag('t1.s1.b2', 'uncertain')], seeded, []) },
      { label: 'Single model: Claude Opus 5.5', tokens: { input: 90_000, output: 3_000 }, score: scoreSeeded([], seeded, []) },
    ]);
    expect(card).toContain('Handout written by anthropic:claude-opus-5-5. Seeded errors checked against the handout by Ploy.');
    expect(card).toContain('- **Cross-family: Gemini 4 Carbon**: found 2 of 2 (100%), precision 100%, extra Flags 0.');
    expect(card).toContain('- **Single model: Claude Opus 5.5**: found 0 of 2 (0%), precision n/a, extra Flags 0.');
    expect(card).toContain('| 2 | Lead inhibits ALA dehydratase. | t1.s1.b2 | found (uncertain) | missed |');
  });
});
