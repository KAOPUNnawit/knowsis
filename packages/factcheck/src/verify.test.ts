import { type Answer, GatewayError, type GenerateRequest, type Problem, recordedGateway } from '@knowsis/ai';
import type { Claim, Review } from '@knowsis/core';
import { describe, expect, it } from 'vitest';
import { type CheckedVerdict, doseFlag, factcheckReport, isStandIn, verdictFlag, verifyClaims } from './verify.ts';

const cite = (page: number) => ({ locator: { kind: 'page' as const, sourceId: 'src', page } });
const claims: Claim[] = [
  { id: 't1.s1.b1', text: 'Deficiency of ⟨porphobilinogen deaminase⟩, so ALA and porphobilinogen accumulate.', citations: [cite(31)], outsideKnowledge: false },
  { id: 't1.s1.b2', text: 'Lead inhibits ⟨ALA synthase⟩.', citations: [cite(34)], outsideKnowledge: false },
];
const outside: Claim[] = [{ id: 't1.x', text: 'not porphyria cutanea tarda, which blisters sun-exposed skin.', citations: [], outsideKnowledge: true }];
const pages = [{ page: 31, text: 'AIP: PBG deaminase deficiency', image: new Uint8Array([1]) }, { page: 34, text: 'Lead inhibits ALA dehydratase and ferrochelatase' }];

describe('blind verifier', () => {
  it('sends the verifier only the claims and the evidence they cite', async () => {
    const gateway = recordedGateway({
      'factcheck.evidence': [{ verdicts: [{ claim: 't1.s1.b1', verdict: 'supported', rationale: 'Page 31 says so.', quote: 'PBG deaminase deficiency', fix: null }] }],
      'factcheck.outside': [{ verdicts: [{ claim: 't1.x', verdict: 'supported', rationale: 'Settled.', quote: null, fix: null }] }],
    });
    await verifyClaims(gateway, { groups: [{ claims, pages }], outside });
    expect(gateway.calls.map((c) => c.role)).toEqual(['verifier', 'verifier']);
    const sent = JSON.stringify(gateway.calls.map((c) => ({ system: c.system, content: c.content.filter((p) => p.type === 'text') })));
    for (const writerOnly of ['writing one page', 'tape target', 'Your last page', 'acKey', 'Lecture outline', 'draft']) expect(sent).not.toContain(writerOnly);
    const evidence = gateway.calls[0]!;
    expect(evidence.content.filter((p) => p.type === 'image')).toHaveLength(1);
    expect(JSON.stringify(evidence.content)).toContain('claim t1.s1.b2 (cites PDF page 34): Lead inhibits');
    const textbook = gateway.calls[1]!;
    expect(textbook.system).toContain('settled textbook fact');
    expect(textbook.content.filter((p) => p.type === 'image')).toHaveLength(0);
  });

  it('needs the picture of evidence that has no text, such as a spot-test station', async () => {
    const gateway = recordedGateway({ 'factcheck.evidence': [{ verdicts: [] }] });
    const image = new Uint8Array([1]);
    await verifyClaims(gateway, { groups: [{ claims, pages: [{ page: 1, text: '', image }, { page: 2, text: 'Neck vessels', image }] }], outside: [] });
    expect(gateway.calls[0]!.content.flatMap((p) => (p.type === 'image' ? [p.needed] : []))).toEqual([true, undefined]);
  });

  it('reads a Verdict whose id the verifier wrote as "claim t1.s1.b1" or in backticks', async () => {
    const gateway = recordedGateway({
      'factcheck.evidence': [{ verdicts: [
        { claim: 'claim t1.s1.b1', verdict: 'supported', rationale: 'Page 31 says so.', quote: null, fix: null },
        { claim: '`t1.s1.b2`:', verdict: 'contradicted', rationale: 'Page 34 names ALA dehydratase.', quote: null, fix: 'Lead inhibits ⟨ALA dehydratase⟩.' },
      ] }],
    });
    const { verdicts } = await verifyClaims(gateway, { groups: [{ claims, pages }], outside: [] });
    expect(verdicts.map((v) => [v.claimId, v.verdict])).toEqual([['t1.s1.b1', 'supported'], ['t1.s1.b2', 'contradicted']]);
  });

  it('keeps the most severe Verdict when the verifier answers one claim twice', async () => {
    const gateway = recordedGateway({
      'factcheck.evidence': [{ verdicts: [
        { claim: 'claim t1.s1.b1', verdict: 'supported', rationale: 'Page 31 says so.', quote: null, fix: null },
        { claim: 't1.s1.b1', verdict: 'contradicted', rationale: 'Page 31 names another enzyme.', quote: null, fix: 'Deficiency of ⟨PBG deaminase⟩.' },
      ] }],
    });
    const { verdicts } = await verifyClaims(gateway, { groups: [{ claims: claims.slice(0, 1), pages }], outside: [] });
    expect(verdicts[0]).toMatchObject({ claimId: 't1.s1.b1', verdict: 'contradicted' });
  });

  it('reads a Verdict for a claim whose own id starts with "claim"', async () => {
    const own: Claim = { ...claims[0]!, id: 'claim.say' };
    const gateway = recordedGateway({
      'factcheck.evidence': [{ verdicts: [{ claim: 'claim.say', verdict: 'contradicted', rationale: 'The page says otherwise.', quote: null, fix: null }] }],
    });
    const { verdicts } = await verifyClaims(gateway, { groups: [{ claims: [own], pages }], outside: [] });
    expect(verdicts[0]).toMatchObject({ claimId: 'claim.say', verdict: 'contradicted' });
  });

  it('marks a claim the verifier skipped as uncertain', async () => {
    const gateway = recordedGateway({ 'factcheck.evidence': [{ verdicts: [] }] });
    const { verdicts } = await verifyClaims(gateway, { groups: [{ claims: claims.slice(0, 1), pages }], outside: [] });
    expect(verdicts[0]).toMatchObject({ claimId: 't1.s1.b1', verdict: 'uncertain' });
  });

  it('uses the case rule set and evidence labels without redundant PDF page hints', async () => {
    const gateway = recordedGateway({
      'factcheck.evidence': [{ verdicts: [{ claim: 'q2.o.0', verdict: 'supported', rationale: 'Stated on page.', quote: null, fix: null }] }],
    });
    const caseClaim: Claim = { id: 'q2.o.0', text: 'Question: Cause? Answer: Embolism', citations: [cite(1)], outsideKnowledge: false };
    await verifyClaims(gateway, {
      groups: [{ claims: [caseClaim], pages: [{ page: 1, label: 'Web page https://example.org/ali', text: 'Arterial embolism.' }] }],
      outside: [],
      rules: 'case',
    });
    const call = gateway.calls[0]!;
    expect(call.system).toContain('The evidence is labelled:');
    const text = JSON.stringify(call.content);
    expect(text).toContain('Evidence: Web page https://example.org/ali.');
    expect(text).not.toContain('cites PDF page 1');
  });
});

describe('a Claim a fallback wrote (ADR 0004)', () => {
  const ids = (req: GenerateRequest<unknown>) => [...JSON.stringify(req.content).matchAll(/- claim ([\w.-]+)/g)].map((m) => m[1]!);
  const supported = (req: GenerateRequest<unknown>) => ({ verdicts: ids(req).map((claim) => ({ claim, verdict: 'supported', rationale: 'The page states it.', quote: null, fix: null })) });
  // The second bullet and the outside line came from a fallback writer of the verifier's family.
  const avoid = (claim: Claim) => (claim.id === 't1.s1.b1' ? undefined : ['gemini']);

  it('is sent in its own request that names the families its verifier must not come from', async () => {
    const gateway = recordedGateway({ 'factcheck.evidence': supported, 'factcheck.outside': supported });
    await verifyClaims(gateway, { groups: [{ claims, pages }], outside, avoid });
    expect(gateway.calls.map((c) => [c.task, c.avoid, ids(c)])).toEqual([
      ['factcheck.evidence', undefined, ['t1.s1.b1']],
      ['factcheck.evidence', ['gemini'], ['t1.s1.b2']],
      ['factcheck.outside', ['gemini'], ['t1.x']],
    ]);
    expect(gateway.calls.map((c) => 'avoid' in c)).toEqual([false, true, true]);
  });

  it.each<Problem>(['same-family', 'refused'])('gets a stand-in that makes a high Flag, and is asked again, when the gateway answers %s', async (problem) => {
    const gateway = recordedGateway({
      'factcheck.evidence': (req) => {
        if (req.avoid) throw new GatewayError(problem, 'No model of another family.', 'anthropic');
        return supported(req);
      },
    });
    const finished: Array<{ verdicts: CheckedVerdict[]; answer?: Answer<unknown> }> = [];
    const { verdicts, answers } = await verifyClaims(gateway, { groups: [{ claims, pages }], outside: [], avoid }, (_, __, f) => void finished.push(f));
    expect(verdicts.map((v) => [v.claimId, v.verdict, isStandIn(v)])).toEqual([['t1.s1.b1', 'supported', false], ['t1.s1.b2', 'uncertain', true]]);
    expect(finished.map((f) => Boolean(f.answer))).toEqual([true, false]);
    expect(answers).toHaveLength(1);
    const flag = verdictFlag(verdicts[1]!, claims[1]!, 'Topic 1');
    expect(flag).toMatchObject({ severity: 'high', kind: 'uncertain', message: 'Topic 1: No model from another family could check this; a person must.' });
    // The stand-in is no check: the report counts it apart and names no model for it.
    expect(factcheckReport(verdicts, [flag!], [])).toMatchObject({ checked: 1, supported: 1, uncertain: 0, unchecked: 1, openHigh: 1, model: 'google:gemini-4-carbon' });
  });

  it('still stops on a refusal of a Claim no fallback wrote', async () => {
    const gateway = recordedGateway({
      'factcheck.evidence': () => {
        throw new GatewayError('refused', 'Declined.', 'google');
      },
    });
    await expect(verifyClaims(gateway, { groups: [{ claims, pages }], outside: [] })).rejects.toMatchObject({ problem: 'refused' });
  });

  it.each<Problem>(['rate-limit', 'missing-key'])('stops on %s for a Claim a fallback wrote, as for any other, with no stand-in', async (problem) => {
    const gateway = recordedGateway({
      'factcheck.evidence': (req) => {
        if (req.avoid) throw new GatewayError(problem, 'Try again later.', 'anthropic');
        return supported(req);
      },
    });
    const finished: CheckedVerdict[] = [];
    await expect(verifyClaims(gateway, { groups: [{ claims, pages }], outside: [], avoid }, (_, __, f) => void finished.push(...f.verdicts))).rejects.toMatchObject({ problem });
    expect(finished.map((v) => v.claimId)).toEqual(['t1.s1.b1']);
  });
});

describe('Flags', () => {
  const verdict = (v: CheckedVerdict['verdict'], fix: string | null = null): CheckedVerdict => ({ claimId: 't1.s1.b2', verdict: v, model: 'google:gemini-4-carbon', rationale: 'Page 34 names ALA dehydratase.', quote: 'Lead inhibits ALA dehydratase', fix });

  it.each([
    ['contradicted', 'high'],
    ['unsupported', 'medium'],
    ['uncertain', 'medium'],
  ] as const)('a %s Verdict makes a %s Flag', (kind, severity) => {
    expect(verdictFlag(verdict(kind), claims[1]!, 'Topic 1')).toMatchObject({ severity, kind, origin: 'verifier', claimId: 't1.s1.b2', locator: cite(34).locator });
  });

  it('makes no Flag for a supported claim and carries the suggested fix', () => {
    expect(verdictFlag(verdict('supported'), claims[1]!, 'Topic 1')).toBeUndefined();
    expect(verdictFlag(verdict('contradicted', 'Lead inhibits ⟨ALA dehydratase⟩.'), claims[1]!, 'Topic 1')?.suggestion).toBe('Lead inhibits ⟨ALA dehydratase⟩.');
  });

  it('flags any drug dose in an outside-knowledge line, but not in the lecture’s own bullets', () => {
    const usmle: Claim = { id: 't2.u', text: 'Treat acute attacks with hemin 4 mg/kg daily.', citations: [], outsideKnowledge: true };
    expect(doseFlag(usmle, 'Topic 2, [USMLE] line')).toMatchObject({ severity: 'high', origin: 'rule' });
    expect(doseFlag({ ...usmle, outsideKnowledge: false, citations: [cite(9)] }, 'Topic 2')).toBeUndefined();
  });

  it.each(['Replace KCl 40 mEq IV slowly.', 'Give sodium bicarbonate 1 mmol/kg.', 'Fentanyl 1 ug/kg.', 'Epoprostenol 2 ng/kg/min.'])(
    'flags a dose in any dosing unit: %s',
    (text) => expect(doseFlag({ id: 't2.u', text, citations: [], outsideKnowledge: true }, 'Topic 2')).toBeDefined(),
  );

  it('counts claims checked, Verdicts and the Flags still open', () => {
    const verdicts = [verdict('supported'), verdict('contradicted'), verdict('uncertain')];
    const flags = verdicts.flatMap((v, i) => verdictFlag({ ...v, claimId: `c${i}` }, { ...claims[1]!, id: `c${i}` }, 'Topic 1') ?? []);
    const reviews: Review[] = [{ flagId: flags[1]!.id, decision: 'approve', reviewer: 'tutor', at: '2026-12-05T09:00:00.000Z' }];
    expect(factcheckReport(verdicts, flags, reviews)).toEqual({
      checked: 3, supported: 1, contradicted: 1, unsupported: 0, uncertain: 1, unchecked: 0, flags: 2, open: 1, openHigh: 1, model: 'google:gemini-4-carbon',
    });
  });
});
