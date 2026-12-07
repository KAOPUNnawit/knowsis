import { recordedGateway } from '@knowsis/ai';
import type { Claim, Review } from '@knowsis/core';
import { describe, expect, it } from 'vitest';
import { type CheckedVerdict, doseFlag, factcheckReport, verdictFlag, verifyClaims } from './verify.ts';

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

  // As for the writer: a title or a footer such as "MDCU 2026" is not text to check against.
  it.each([
    ['spot-test stations', ['', 'Neck vessels'], [true, true]],
    ['a footer only', ['MDCU 2026'], [true]],
    ['a title beside a page of text', ['Heme metabolism', 'ALA synthase is rate limiting in heme synthesis, and drugs that use cytochrome P450 induce it.'], [undefined, undefined]],
  ])('needs the pictures of evidence with no text, such as %s', async (_, texts, needed) => {
    const gateway = recordedGateway({ 'factcheck.evidence': [{ verdicts: [] }] });
    const image = new Uint8Array([1]);
    await verifyClaims(gateway, { groups: [{ claims, pages: texts.map((text, i) => ({ page: i + 1, text, image })) }], outside: [] });
    expect(gateway.calls[0]!.content.flatMap((p) => (p.type === 'image' ? [p.needed] : []))).toEqual(needed);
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
      checked: 3, supported: 1, contradicted: 1, unsupported: 0, uncertain: 1, flags: 2, open: 1, openHigh: 1, model: 'google:gemini-4-carbon',
    });
  });
});
