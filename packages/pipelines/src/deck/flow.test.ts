import { type GenerateRequest, recordedGateway } from '@knowsis/ai';
import { checkPublishGate, type Review } from '@knowsis/core';
import { describe, expect, it } from 'vitest';
import flowApp from '../../../engines/src/deck/flow-app.js?raw';
import { GOOGLE, bestCloud, checking, claimsIn, supportedIn } from '../cloud.fixture.ts';
import type { LectureSource } from '../handout/source.ts';
import { checkCards, writeCards } from './cards.ts';
import { applyDeckReview, deckClaims, deckRawText, flowRuleFlags } from './factcheck.ts';
import { type DeckFlow, DeckFlow as DeckFlowSchema, type ModelDeckFlow, checkDeckFlow, cutoffInSlide, isSafeFlowId } from './flow.ts';
import { type DeckDeps, type DeckJob, DeckJob as DeckJobSchema, deckDoc, newDeckJob, runDeck } from './job.ts';
import { JOINS_FACTS } from '../one-fact.ts';

const SLIDE_TEXT = 'Pure-tone audiogram: Bone conduction normal when BC ≤ 25 dB HL. Air-bone gap ≥ 10 dB indicates mixed loss; < 10 dB indicates sensorineural loss.';

const audioSource: LectureSource = {
  id: 'aud',
  name: 'Sound slides.pdf',
  pageCount: 2,
  pages: [
    { page: 1, text: 'Hearing overview', landscape: true },
    { page: 2, text: SLIDE_TEXT, landscape: true },
  ],
};

const validModelFlow = (): ModelDeckFlow => ({
  id: 'audiogram',
  title: 'Reading a pure-tone audiogram',
  page: 2,
  nodes: [
    { id: 'q1', label: 'Bone conduction normal?', kind: 'start', note: 'BC tests cochlea and CN VIII.' },
    { id: 'q2', label: 'Air-bone gap present?', kind: 'decision', note: 'Compare AC and BC thresholds.' },
    { id: 'norm', label: 'Normal or conductive', kind: 'outcome', note: 'Check AC next.' },
    { id: 'mix', label: 'Mixed hearing loss', kind: 'outcome', note: 'Both outer/middle and inner ear affected.' },
    { id: 'snhl', label: 'Sensorineural hearing loss', kind: 'outcome', note: 'Inner ear or CN VIII affected.' },
  ],
  edges: [
    { from: 'q1', to: 'norm', label: 'yes', cutoff: 'BC ≤ 25 dB HL' },
    { from: 'q1', to: 'q2', label: 'no', cutoff: 'BC ≤ 25 dB' },
    { from: 'q2', to: 'mix', label: 'gap present', cutoff: '≥ 10 dB' },
    { from: 'q2', to: 'snhl', label: 'no gap', cutoff: '< 10 dB' },
  ],
  cases: [
    { id: 'case_snhl', label: 'Sensorineural (p.2)', vignette: 'BC 42 dB HL, AC 43 dB HL.', path: ['q1', 'q2', 'snhl'], expected: 'snhl', cite: 'Sound slides p.2' },
    { id: 'case_mix', label: 'Mixed (p.2)', vignette: 'BC 30 dB HL, AC 58 dB HL.', path: ['q1', 'q2', 'mix'], expected: 'mix', cite: 'Sound slides p.2' },
  ],
});

const validFlow = (): DeckFlow => ({
  id: 'audiogram',
  title: 'Reading a pure-tone audiogram',
  cite: { kind: 'page', sourceId: 'aud', page: 2 },
  nodes: validModelFlow().nodes.map(({ note, ...n }) => ({ ...n, ...(note ? { note } : {}) })),
  edges: validModelFlow().edges.map(({ label, cutoff, ...e }) => ({ ...e, ...(label ? { label } : {}), ...(cutoff ? { cutoff } : {}) })),
  cases: validModelFlow().cases.map(({ cite, ...c }) => ({ ...c, ...(cite ? { cite } : {}) })),
});

const verifier = (verdicts: Record<string, { verdict: string; fix?: string }>) => (request: GenerateRequest<unknown>) => {
  const text = request.content.flatMap((p) => (p.type === 'text' ? [p.text] : [])).join('\n');
  const ids = [...text.matchAll(/^- claim ([^\s:]+)/gm)].map((m) => m[1]!);
  return {
    verdicts: ids.map((id) => ({
      claim: id,
      verdict: verdicts[id]?.verdict ?? 'supported',
      rationale: 'Checked against cited slide.',
      quote: null,
      fix: verdicts[id]?.fix ?? null,
    })),
  };
};

describe('DeckFlow schema and id safety', () => {
  it('accepts safe lowercase slugs and rejects Object.prototype keys, hyphens, and HTML', () => {
    for (const ok of ['audiogram', 'nmj_1', 'q1', 'a0_b1']) expect(isSafeFlowId(ok), ok).toBe(true);
    for (const bad of ['constructor', '__proto__', 'prototype', 'toString', 'valueOf', 'hasOwnProperty', 'bad-id', 'Upper', '<img src=x>', '', '_lead']) {
      expect(isSafeFlowId(bad), bad).toBe(false);
    }
    expect(DeckFlowSchema.safeParse(validFlow()).success).toBe(true);
    expect(DeckFlowSchema.safeParse({ ...validFlow(), id: 'constructor' }).success).toBe(false);
    expect(DeckFlowSchema.safeParse({ ...validFlow(), nodes: [{ id: '__proto__', label: 'x', kind: 'start' }, { id: 'ok', label: 'y', kind: 'outcome' }] }).success).toBe(false);
  });

  it('keeps saved DeckJobs without flows parsing identically', () => {
    const legacy = newDeckJob('j1', [audioSource], { course: 'NS I', brand: 'Peer support 82' });
    const parsed = DeckJobSchema.parse(legacy);
    expect(parsed.flows).toBeUndefined();
  });
});

describe('checkDeckFlow (flowtest)', () => {
  it('passes a valid flowchart whose cut-offs match the cited slide and cases reach their expected outcomes', () => {
    expect(checkDeckFlow(validFlow(), SLIDE_TEXT)).toEqual([]);
    expect(cutoffInSlide('BC <= 25 dB HL', SLIDE_TEXT)).toBe(true);
    expect(cutoffInSlide('< 1', 'Threshold < 10 dB')).toBe(false);
    expect(cutoffInSlide('< 7', 'pH < 7.35')).toBe(false);
    expect(cutoffInSlide('>= 1', 'Gap >= 1.5 mEq/L')).toBe(false);
    expect(cutoffInSlide('= 45', 'PaCO2 <= 45 mmHg')).toBe(false);
    expect(cutoffInSlide('35', 'pH < 7.35')).toBe(false);
    expect(cutoffInSlide('   ', '')).toBe(false);
    expect(cutoffInSlide('   ', 'pH < 7.35')).toBe(false);
    expect(cutoffInSlide('< 7.35', 'pH < 7.35')).toBe(true);
    expect(cutoffInSlide('pH < 7.35', 'pH < 7.35.')).toBe(true);
    expect(cutoffInSlide('= 45', 'PaCO2 = 45 mmHg')).toBe(true);
    expect(cutoffInSlide('PaCO2 ≤ 45 mmHg', 'PaCO2 <= 45 mmHg')).toBe(true);
  });

  it('rejects broken edges, cycles, wrong case ends, missing slide cut-offs, and prototype-key ids', () => {
    const broken = validFlow();
    broken.id = 'constructor';
    broken.edges.push({ from: 'q2', to: 'missing_node', label: 'oops', cutoff: 'BC ≤ 99 dB' });
    broken.edges.push({ from: 'q2', to: 'q1', label: 'back' });
    broken.cases[0]!.path = ['q2', 'snhl'];
    broken.cases[1]!.expected = 'norm';
    broken.cases.push({ id: 'bad_end', label: 'Stops at decision', vignette: 'Test', path: ['q1', 'q2'], expected: 'q2' });

    const problems = checkDeckFlow(broken, SLIDE_TEXT);
    const messages = problems.map((p) => p.message).join('\n');
    expect(messages).toContain('cannot be a reserved prototype key');
    expect(messages).toContain('references unknown node "missing_node"');
    expect(messages).toContain('cut-off "BC ≤ 99 dB"');
    expect(problems.some((p) => p.kind === 'unsupported' && p.message.includes('BC ≤ 99 dB'))).toBe(true);
    expect(messages).toContain('contains a cycle');
    expect(messages).toContain('not a start node');
    expect(messages).toContain('path ends at "mix", expected "norm"');
    expect(messages).toContain('not an outcome node');
  });
});

const cardWithFlow = {
  title: 'Pure-tone audiogram',
  lines: ['> {{Bone conduction}} tests cochlea; {{air conduction}} tests whole path', '- Gap >= 10 dB → {{mixed}} loss', '---', '@flow:audiogram'],
  figures: [{ page: 2, caption: 'Audiogram decision chart' }],
};

describe('deck cards and pipeline wiring with flowcharts', () => {
  const section = { id: 'S', short: 'Sound', title: 'Pure-tone audiometry', kind: 'Lecture' as const, blurb: 'Reading audiograms.', source: 'aud', from: 1, to: 2 };

  it('accepts @flow:<id> when a matching valid flow exists, and sends broken flowcharts back for repair', async () => {
    expect(checkCards([cardWithFlow], section, [validModelFlow()], audioSource)).toEqual([]);

    const brokenFlow = validModelFlow();
    brokenFlow.edges[0]!.cutoff = 'BC ≤ 80 dB';
    const gateway = recordedGateway({
      'deck.cards': [
        { cards: [cardWithFlow], flows: [brokenFlow] },
        { cards: [cardWithFlow], flows: [validModelFlow()] },
      ],
    });
    const result = await writeCards(gateway, { section, source: audioSource, image: async () => new Uint8Array([1]) });
    expect(result.problems).toEqual([]);
    expect(result.flows).toHaveLength(1);
    expect(result.flows[0]!.cite).toEqual({ kind: 'page', sourceId: 'aud', page: 2 });
    expect(JSON.stringify(gateway.calls[1]!.content)).toContain('BC ≤ 80 dB');
  });

  it('flags " · " between facts in a box, its note, an edge label, a cut-off and a vignette, each read on its own', () => {
    const joined = (edit: (f: ModelDeckFlow) => void) => {
      const flow = validModelFlow();
      edit(flow);
      return checkCards([cardWithFlow], section, [flow], audioSource).filter((p) => p.includes(JOINS_FACTS));
    };
    expect(joined((f) => (f.nodes[0]!.label = 'Bone conduction normal? · Air-bone gap present?'))).toEqual([expect.stringContaining('Flowchart "audiogram": the box q1 joins facts')]);
    expect(joined((f) => (f.nodes[1]!.note = 'Compare AC and BC thresholds · Check AC next.'))).toEqual([expect.stringContaining('Flowchart "audiogram": the note of box q2 joins facts')]);
    expect(joined((f) => (f.edges[2]!.label = 'gap present · no gap'))).toEqual([expect.stringContaining('Flowchart "audiogram": the label of edge q2 -> mix joins facts')]);
    expect(joined((f) => (f.edges[2]!.cutoff = '≥ 10 dB · < 10 dB'))).toEqual([expect.stringContaining('Flowchart "audiogram": the cut-off of edge q2 -> mix joins facts')]);
    expect(joined((f) => (f.cases[0]!.vignette = 'BC 42 dB HL · AC 43 dB HL.'))).toEqual([expect.stringContaining('Flowchart "audiogram": the vignette of case case_snhl joins facts')]);
    // The Engine joins a label and its cut-off with " · " when it draws them; the check reads the two fields apart.
    expect(validModelFlow().edges[0]).toMatchObject({ label: 'yes', cutoff: 'BC ≤ 25 dB HL' });
    expect(joined(() => {})).toEqual([]);
  });

  it('reads no name: a " · " in a flowchart title or a case label is not a problem', () => {
    const flow = { ...validModelFlow(), title: 'Audiogram · pure tone' };
    flow.cases[0] = { ...flow.cases[0]!, label: 'Sensorineural · p.2' };
    expect(checkCards([cardWithFlow], section, [flow], audioSource)).toEqual([]);
  });

  it('threads flows into DeckJob and DeckDoc, and omits flows when a deck has none', () => {
    const job: DeckJob = {
      ...newDeckJob('f2', [audioSource], { course: 'NS I', brand: 'Peer support 82' }),
      plan: { sections: [section] },
      cards: [[{ ...cardWithFlow, id: 'S-C1' }]],
      flows: [validFlow()],
    };
    const doc = deckDoc(job, (s, p) => `img/${s}-${p}.jpg`);
    expect(doc.flows).toHaveLength(1);
    expect(doc.flows![0]).toMatchObject({ id: 'audiogram', cite: 'Sound slides.pdf, p.2' });

    const plainDoc = deckDoc({ ...job, flows: undefined }, (s, p) => `img/${s}-${p}.jpg`);
    expect(plainDoc.flows).toBeUndefined();
  });

  it('drops schema-invalid flows after 3 failed repair attempts so DeckJob still parses on reload while blocking publish', async () => {
    const badIdFlow: ModelDeckFlow = { ...validModelFlow(), id: 'abg-flow' };
    const shortPathFlow: ModelDeckFlow = {
      ...validModelFlow(),
      id: 'bad_flow',
      cases: [{ id: 'c1', label: 'Short', vignette: 'Test', path: ['q1'], expected: 'q1' }],
    };
    const badCard = {
      ...cardWithFlow,
      lines: ['> {{Bone conduction}} tests cochlea; {{air conduction}} tests whole path', '- Gap >= 10 dB → {{mixed}} loss', '---', '@flow:bad_flow'],
    };
    const reply = { cards: [badCard], flows: [badIdFlow, shortPathFlow] };
    const gateway = recordedGateway({ 'deck.cards': [reply, reply, reply] });
    const start: DeckJob = {
      ...newDeckJob('f3', [audioSource], { course: 'NS I', brand: 'Peer support 82' }),
      done: ['plan'],
      plan: { sections: [section] },
      cards: [null],
    };
    const saved: DeckJob[] = [];
    const done = await runDeck(
      start,
      { gateway, pdf: async () => new Uint8Array([1]), image: async () => new Uint8Array([2]), save: async (j) => { saved.push(j); } },
      'cards',
    );
    expect(saved.length).toBeGreaterThan(0);
    expect(DeckJobSchema.safeParse(done).success).toBe(true);
    expect(done.flows).toBeUndefined();
    expect(done.issues.length).toBeGreaterThan(0);
    const flags = flowRuleFlags(done);
    expect(flags.some((f) => f.id === 'flag-flow-missing-S-C1-bad_flow' && f.severity === 'high')).toBe(true);
    expect(checkPublishGate(flags, []).ok).toBe(false);
  });
});

describe('deck fact-check with flowcharts', () => {
  const section = { id: 'S', short: 'Sound', title: 'Pure-tone audiometry', kind: 'Lecture' as const, blurb: 'Reading audiograms.', source: 'aud', from: 1, to: 2 };
  const baseJob = (flows?: DeckFlow[]): DeckJob => ({
    ...newDeckJob('fc1', [audioSource], { course: 'NS I', brand: 'Peer support 82' }),
    done: ['plan', 'cards', 'papers', 'answers', 'layers'],
    plan: { sections: [section] },
    cards: [[{
      id: 'S-C1',
      title: 'Pure-tone audiogram',
      lines: ['> {{Bone conduction}} tests cochlea; {{air conduction}} tests whole path', '- Gap >= 10 dB → {{mixed}} loss', '---', ...(flows ? ['@flow:audiogram'] : [])],
      figures: [{ page: 2, caption: 'Audiogram decision chart' }],
    }]],
    ...(flows ? { flows } : {}),
  });

  it('turns every flowchart field into separate writeable Claims, strips suggestion on non-writeable edge/outcome Flags, and writes back cleanly', async () => {
    const flow = validFlow();
    delete flow.nodes[2]!.note;
    const job = baseJob([flow]);
    const claims = deckClaims(job);
    const flowClaims = claims.filter((c) => c.claim.id.startsWith('S-C1.f'));
    // 5 node labels (fn) + 4 node notes (fnn; norm has none) + 4 edges (fe) + 2 case vignettes (fcv) + 2 case outcomes (fce)
    expect(flowClaims).toHaveLength(5 + 4 + 4 + 2 + 2);
    for (const c of flowClaims) {
      expect(c.claim.citations).toEqual([{ locator: { kind: 'page', sourceId: 'aud', page: 2 } }]);
      expect(c.claim.outsideKnowledge).toBe(false);
      expect(c.units).toEqual(['plan', 'S.cards']);
    }
    expect(flowClaims.find((c) => c.claim.id === 'S-C1.fn.audiogram.snhl')!.claim.text).toBe('Sensorineural hearing loss (flowchart “Reading a pure-tone audiogram”, outcome box)');
    expect(flowClaims.find((c) => c.claim.id === 'S-C1.fnn.audiogram.snhl')!.claim.text).toBe('Inner ear or CN VIII affected. (flowchart “Reading a pure-tone audiogram”, note on box “Sensorineural hearing loss”)');
    expect(flowClaims.find((c) => c.claim.id === 'S-C1.fnn.audiogram.norm')).toBeUndefined();
    expect(flowClaims.find((c) => c.claim.id === 'S-C1.fe.audiogram.1')!.claim.text).toContain('BC ≤ 25 dB HL');
    expect(flowClaims.find((c) => c.claim.id === 'S-C1.fcv.audiogram.case_snhl')!.claim.text).toBe('BC 42 dB HL, AC 43 dB HL. (flowchart “Reading a pure-tone audiogram”, case “Sensorineural (p.2)”)');
    expect(flowClaims.find((c) => c.claim.id === 'S-C1.fce.audiogram.case_snhl')!.claim.text).toContain('Sensorineural hearing loss');

    expect(deckRawText(job, 'S-C1.fn.audiogram.snhl')).toBe('Sensorineural hearing loss');
    expect(deckRawText(job, 'S-C1.fnn.audiogram.snhl')).toBe('Inner ear or CN VIII affected.');
    expect(deckRawText(job, 'S-C1.fcv.audiogram.case_snhl')).toBe('BC 42 dB HL, AC 43 dB HL.');
    expect(deckRawText(job, 'S-C1.fe.audiogram.1')).toBeUndefined();
    expect(deckRawText(job, 'S-C1.fce.audiogram.case_snhl')).toBeUndefined();

    const gateway = recordedGateway({
      'factcheck.evidence': verifier({
        'S-C1.fn.audiogram.snhl': { verdict: 'contradicted', fix: 'Sensorineural loss (cochlea/CN VIII) (flowchart “Reading a pure-tone audiogram”, outcome box)' },
        'S-C1.fnn.audiogram.snhl': { verdict: 'contradicted', fix: 'Cochlea or CN VIII lesion. (flowchart “Reading a pure-tone audiogram”, note on box “Sensorineural hearing loss”)' },
        'S-C1.fcv.audiogram.case_snhl': { verdict: 'contradicted', fix: 'BC 40 dB HL, AC 42 dB HL. (flowchart “Reading a pure-tone audiogram”, case “Sensorineural (p.2)”)' },
        'S-C1.fe.audiogram.1': { verdict: 'contradicted', fix: 'Bone conduction normal? → Normal or conductive when yes · BC ≤ 20 dB HL' },
        'S-C1.fce.audiogram.case_snhl': { verdict: 'contradicted', fix: 'Case “Sensorineural (p.2)”: BC 42 dB HL, AC 43 dB HL. → Mixed hearing loss' },
      }),
    });
    const checked = await runDeck(job, { gateway, pdf: async () => new Uint8Array([1]), image: async () => new Uint8Array([2]), save: async () => {} });
    expect(checked.flags.map((f) => [f.id, f.severity])).toEqual([
      ['flag-S-C1.fn.audiogram.snhl', 'high'],
      ['flag-S-C1.fnn.audiogram.snhl', 'high'],
      ['flag-S-C1.fe.audiogram.1', 'high'],
      ['flag-S-C1.fcv.audiogram.case_snhl', 'high'],
      ['flag-S-C1.fce.audiogram.case_snhl', 'high'],
    ]);
    const feFlag = checked.flags.find((f) => f.id === 'flag-S-C1.fe.audiogram.1')!;
    expect(feFlag.suggestion).toBeUndefined();
    expect(feFlag.message).toContain('Suggested wording: Bone conduction normal? → Normal or conductive when yes · BC ≤ 20 dB HL');
    const fceFlag = checked.flags.find((f) => f.id === 'flag-S-C1.fce.audiogram.case_snhl')!;
    expect(fceFlag.suggestion).toBeUndefined();
    expect(fceFlag.message).toContain('Suggested wording: Case “Sensorineural (p.2)”');
    expect(checkPublishGate(checked.flags, checked.reviews).ok).toBe(false);

    const approve = (flagId: string): Review => ({ flagId, decision: 'approve', reviewer: 'Tutor', at: '2026-12-07T00:00:00.000Z' });
    let updated = applyDeckReview(checked, approve('flag-S-C1.fn.audiogram.snhl'));
    expect(updated.flows![0]!.nodes.find((n) => n.id === 'snhl')).toEqual({
      id: 'snhl',
      label: 'Sensorineural loss (cochlea/CN VIII)',
      kind: 'outcome',
      note: 'Inner ear or CN VIII affected.',
    });
    updated = applyDeckReview(updated, approve('flag-S-C1.fnn.audiogram.snhl'));
    expect(updated.flows![0]!.nodes.find((n) => n.id === 'snhl')).toEqual({
      id: 'snhl',
      label: 'Sensorineural loss (cochlea/CN VIII)',
      kind: 'outcome',
      note: 'Cochlea or CN VIII lesion.',
    });
    updated = applyDeckReview(updated, approve('flag-S-C1.fcv.audiogram.case_snhl'));
    expect(updated.flows![0]!.cases.find((c) => c.id === 'case_snhl')!.vignette).toBe('BC 40 dB HL, AC 42 dB HL.');
    updated = applyDeckReview(updated, approve('flag-S-C1.fe.audiogram.1'));
    updated = applyDeckReview(updated, approve('flag-S-C1.fce.audiogram.case_snhl'));
    expect(checkPublishGate(updated.flags, updated.reviews).ok).toBe(true);
  });

  it('raises high-severity rule Flags blocking publish when flowtest fails, and leaves non-flowchart decks unchanged', async () => {
    const broken = validFlow();
    broken.edges[0]!.cutoff = 'BC ≤ 77 dB';
    broken.cases[0]!.expected = 'mix';
    const job = baseJob([broken]);
    const ruleFlags = flowRuleFlags(job);
    expect(ruleFlags.length).toBe(2);
    expect(ruleFlags.every((f) => f.origin === 'rule' && f.severity === 'high')).toBe(true);
    expect(checkPublishGate(ruleFlags, []).ok).toBe(false);

    const noFlow = baseJob();
    expect(flowRuleFlags(noFlow)).toEqual([]);
    expect(deckClaims(noFlow).some((c) => c.claim.id.includes('.f'))).toBe(false);
  });
});

describe('deck flowcharts a fallback writer wrote (#181)', () => {
  const at = (id: string, from: number, to: number) => ({ id, short: 'Sound', title: 'Pure-tone audiometry', kind: 'Lecture' as const, blurb: 'Reading audiograms.', source: 'aud', from, to });
  // Page 3 repeats the audiogram slide, so a second section can draw the flowchart from a slide of its own.
  const source: LectureSource = { ...audioSource, pageCount: 3, pages: [...audioSource.pages, { page: 3, text: SLIDE_TEXT, landscape: true }] };
  // Section T's cards writer draws the flowchart from page 3; `placesT` says whether T's card places it.
  const reply = (sections: Array<ReturnType<typeof at>>, placesT = true) => (body: string) =>
    checking(body) ? supportedIn(body)
    : body.includes('You plan a question-first peer-tutoring deck') ? { sections }
    : body.includes('Section T, Lecture') ? { cards: [{ ...cardWithFlow, lines: placesT ? cardWithFlow.lines : cardWithFlow.lines.slice(0, 2), figures: [{ page: 3, caption: 'Audiogram decision chart' }] }], flows: [{ ...validModelFlow(), page: 3 }] }
    : { cards: [cardWithFlow], flows: [validModelFlow()] };
  /**
   * The plan and the cards through the real gateway, Claude declining what `declines` picks; then the fact-check, with no
   * answers or layers. A `planned` deck starts with its plan in place and no plan writer logged. `flow` is every flowchart Claim.
   */
  const run = async (sections: Array<ReturnType<typeof at>>, declines: (body: string) => boolean, { placesT = true, planned = false, answer = reply(sections, placesT) } = {}) => {
    const { gateway, sent } = bestCloud(answer, declines);
    const deps: DeckDeps = { gateway, pdf: async () => new Uint8Array([1]), image: async () => new Uint8Array([2]), save: async () => {} };
    const fresh = newDeckJob('f4', [source], { course: 'NS I', brand: 'Peer support 82' });
    const carded = await runDeck(planned ? { ...fresh, done: ['plan'], plan: { sections }, cards: sections.map(() => null) } : fresh, deps, 'cards');
    const job = await runDeck({ ...carded, done: [...carded.done, 'papers', 'answers', 'layers'], answers: sections.map(() => []), layers: sections.map(() => null) }, deps);
    return { sent, job, flow: deckClaims(job).map((c) => c.claim.id).filter((id) => /\.f(?:n|nn|e|cv|ce)\./.test(id)) };
  };
  const checkedBy = (job: DeckJob, ids: string[]) => Object.fromEntries(job.verdicts.filter((v) => ids.includes(v.claimId)).map((v) => [v.claimId, v.model]));
  const toGoogle = (sent: Array<{ host: string; body: string }>) => sent.filter((s) => s.host === GOOGLE).flatMap((s) => claimsIn(s.body));

  it.each([
    ['plan', 'You plan a question-first peer-tutoring deck', 'plan'],
    ['cards', 'You write the concept cards', 'S.cards'],
  ])('has the flowchart written from the %s Gemini wrote checked by no model', async (_, prompt, unit) => {
    const { sent, job, flow } = await run([at('S', 1, 2)], (body) => body.includes(prompt));
    expect(job.log.filter((e) => e.kind === 'fallback').map((e) => e.unit)).toEqual([unit]);
    expect(flow).toHaveLength(18);
    expect(checkedBy(job, flow)).toEqual(Object.fromEntries(flow.map((id) => [id, 'none'])));
    expect(toGoogle(sent).filter((id) => flow.includes(id))).toEqual([]);
  });

  it('has the flowchart Gemini wrote for section T checked by no model, though section S’s card names that flowchart’s id first', async () => {
    // Both card writers name their flowchart "audiogram"; Claude declines section T's cards, so Gemini writes them and T's flowchart.
    const { sent, job, flow } = await run([at('S', 1, 2), at('T', 3, 3)], (body) => body.includes('You write the concept cards') && body.includes('Section T, Lecture'));
    expect(job.log.filter((e) => e.kind === 'fallback').map((e) => e.unit)).toEqual(['T.cards']);
    expect(job.flows!.map((f) => f.cite.page)).toEqual([2, 3]);
    expect(flow).toHaveLength(36);
    expect(checkedBy(job, flow)).toEqual(Object.fromEntries(flow.map((id) => [id, 'none'])));
    expect(toGoogle(sent).filter((id) => flow.includes(id))).toEqual([]);
    expect(checkPublishGate(job.flags, job.reviews).ok).toBe(false);
  });

  /** The slide each card's flowchart cites, as the deck's flowchart widget finds it from the card's `@flow:` line. */
  const shown = (job: DeckJob) => {
    const doc = deckDoc(job, (s, p) => `img/${s}-${p}.jpg`);
    const win: Record<string, unknown> = { PRINT: true, DECK_FLOWS: doc.flows };
    new Function('window', flowApp)(win);
    const chart = (win.FLOWS as { printHtml: (id: string) => string }).printHtml;
    return Object.fromEntries(doc.sections.flatMap((s) => s.items.flatMap((item) => (item.t === 'c' ? item.lines : []).flatMap((line) => {
      const id = /^@flow:(\w+)$/.exec(line)?.[1];
      return id ? [[item.id, /<span>([^<]*)<\/span>/.exec(chart(id))?.[1]]] : [];
    }))));
  };
  /** How many flowchart Claims the verifier got, by the section their label names, the page they cite and the pages of evidence sent with them. */
  const flowChecks = (job: DeckJob, sent: Array<{ body: string }>) => {
    const section = new Map(deckClaims(job).map((c) => [c.claim.id, c.label.split(',')[0]]));
    const seen: Record<string, number> = {};
    for (const { body } of sent.filter((s) => checking(s.body))) {
      const evidence = [...body.matchAll(/Evidence: PDF page (\d+)/g)].map((m) => m[1]).join(' and ');
      for (const [, id, page] of body.matchAll(/- claim ([\w.-]+\.f(?:n|nn|e|cv|ce)\.[\w.-]+) \(cites PDF page (\d+)\)/g)) {
        const key = `${section.get(id!)}: cites page ${page}, sent with pages ${evidence}`;
        seen[key] = (seen[key] ?? 0) + 1;
      }
    }
    return seen;
  };

  it.each([
    ['in plan order', ['S', 'T']],
    ['when T is planned first', ['T', 'S']],
  ])('keeps both flowcharts when sections S and T name theirs alike (%s), shows each on its own card and checks each against its own pages', async (_, order) => {
    const sections = order.map((id) => (id === 'S' ? at('S', 1, 2) : at('T', 3, 3)));
    const { sent, job } = await run(sections, () => false);
    expect(job.flows!.map((f) => f.cite.page).sort()).toEqual([2, 3]);
    expect(shown(job)).toEqual({ 'S-C1': 'Sound slides.pdf, p.2', 'T-C1': 'Sound slides.pdf, p.3' });
    expect(flowChecks(job, sent)).toEqual({ 'Section S: cites page 2, sent with pages 1 and 2': 18, 'Section T: cites page 3, sent with pages 3': 18 });
    expect(job.issues).toEqual([]);
    expect(job.flags).toEqual([]);
  });

  it('gives section T’s flowchart an id of its own, apart from every id T drew and short enough for the deck to load again', async () => {
    // Both sections name a flowchart with the longest id allowed, and T draws a second one under a shorter form of it.
    const long = 'a'.repeat(41);
    const drawn = (id: string, page: number) => ({ ...validModelFlow(), id, page });
    const placed = (id: string, page: number) => ({ ...cardWithFlow, lines: [...cardWithFlow.lines.slice(0, 3), `@flow:${id}`], figures: [{ page, caption: 'Audiogram decision chart' }] });
    const answer = (body: string) =>
      checking(body) ? supportedIn(body)
      : body.includes('Section T, Lecture') ? { cards: [placed(long, 3)], flows: [drawn(long, 3), drawn(`${long.slice(0, 36)}_2`, 3)] }
      : { cards: [placed(long, 2)], flows: [drawn(long, 2)] };
    const { sent, job, flow } = await run([at('S', 1, 2), at('T', 3, 3)], () => false, { planned: true, answer });
    expect(DeckJobSchema.safeParse(JSON.parse(JSON.stringify(job))).success).toBe(true);
    expect(shown(job)).toEqual({ 'S-C1': 'Sound slides.pdf, p.2', 'T-C1': 'Sound slides.pdf, p.3' });
    expect(new Set(flow).size).toBe(54);
    expect(flowChecks(job, sent)).toEqual({ 'Section S: cites page 2, sent with pages 1 and 2': 18, 'Section T: cites page 3, sent with pages 3': 36 });
  });

  it.each([
    ['alone', [at('S', 1, 3)], [2, 3], { 'S-C1': 'Sound slides.pdf, p.2' }, [['audiogram', 2], ['audiogram_2', 3]], { 'Section S: cites page 2, sent with pages 1 and 2 and 3': 18, 'Section S: cites page 3, sent with pages 1 and 2 and 3': 18 }, 'Section S: Flowchart "audiogram_2" was drawn under the same id as flowchart "audiogram" in this section, so it has an id of its own and no card shows it.'],
    ['after section S drew that id', [at('S', 1, 2), at('T', 3, 3)], [3, 3], { 'S-C1': 'Sound slides.pdf, p.2', 'T-C1': 'Sound slides.pdf, p.3' }, [['audiogram', 2], ['audiogram_2', 3], ['audiogram_3', 3]], { 'Section S: cites page 2, sent with pages 1 and 2': 18, 'Section T: cites page 3, sent with pages 3': 36 }, 'Section T: Flowchart "audiogram_3" was drawn under the same id as flowchart "audiogram_2" in this section, so it has an id of its own and no card shows it.'],
  ] as const)('stores two flowcharts the last section draws under one id in every reply apart, so no two flowcharts or Claims share an id (%s)', async (_, sections, pages, cards, stored, checks, flag) => {
    // The last section's writer draws the audiogram flowchart twice, from the pages given, and places "@flow:audiogram" once.
    const last = sections.at(-1)!.id;
    const answer = (body: string) =>
      checking(body) ? supportedIn(body)
      : body.includes(`Section ${last}, Lecture`) ? { cards: [{ ...cardWithFlow, figures: [{ page: pages[0], caption: 'Audiogram decision chart' }] }], flows: pages.map((page) => ({ ...validModelFlow(), page })) }
      : { cards: [cardWithFlow], flows: [validModelFlow()] };
    const { sent, job } = await run([...sections], () => false, { planned: true, answer });
    expect(job.flows!.map((f) => [f.id, f.cite.page])).toEqual(stored);
    expect(shown(job)).toEqual(cards);
    const ids = deckClaims(job).map((c) => c.claim.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(flowChecks(job, sent)).toEqual(checks);
    expect(job.flags.map((f) => [f.severity, f.message])).toEqual([['medium', flag]]);
    expect(checkPublishGate(job.flags, job.reviews).ok).toBe(true);
  });

  it.each([
    ['in plan order', ['S', 'T'], 'audiogram_2'],
    ['when T is planned first', ['T', 'S'], 'audiogram'],
  ])('shows section S’s flowchart on no card of section T whose line names it, and keeps its Claims with S (%s)', async (_, order, line) => {
    // Section T's card places "@flow:audiogram" through every repair, though T draws no flowchart.
    const sections = order.map((id) => (id === 'S' ? at('S', 1, 2) : at('T', 3, 3)));
    const answer = (body: string) =>
      checking(body) ? supportedIn(body)
      : body.includes('Section T, Lecture') ? { cards: [{ ...cardWithFlow, figures: [{ page: 3, caption: 'Audiogram decision chart' }] }] }
      : { cards: [cardWithFlow], flows: [validModelFlow()] };
    const { sent, job } = await run(sections, () => false, { planned: true, answer });
    expect(shown(job)).toEqual({ 'S-C1': 'Sound slides.pdf, p.2', 'T-C1': undefined });
    expect(flowChecks(job, sent)).toEqual({ 'Section S: cites page 2, sent with pages 1 and 2': 18 });
    expect(job.issues).toEqual([{ stage: 'cards', section: 'T', message: `card 1 ("Pure-tone audiogram") places "@flow:${line}", but a card has no flow widget. Remove that line.` }]);
    expect(job.flags.filter((f) => f.severity === 'high').map((f) => f.message)).toEqual([`Card T-C1 places "@flow:${line}", but no flowchart with id "${line}" exists in this deck.`]);
    expect(checkPublishGate(job.flags, job.reviews).ok).toBe(false);
  });

  it('leaves a section T line that places none of T’s flowcharts naming none, though T’s own flowchart moves', async () => {
    // T draws "audiogram", whose id S has, and places it and "@flow:audiogram_2", which T never draws, through every repair.
    const answer = (body: string) =>
      checking(body) ? supportedIn(body)
      : body.includes('Section T, Lecture') ? { cards: [{ ...cardWithFlow, lines: [...cardWithFlow.lines, '@flow:audiogram_2'], figures: [{ page: 3, caption: 'Audiogram decision chart' }] }], flows: [{ ...validModelFlow(), page: 3 }] }
      : { cards: [cardWithFlow], flows: [validModelFlow()] };
    const { job } = await run([at('S', 1, 2), at('T', 3, 3)], () => false, { planned: true, answer });
    expect(job.flows!.map((f) => [f.id, f.cite.page])).toEqual([['audiogram', 2], ['audiogram_3', 3]]);
    expect(job.issues).toEqual([{ stage: 'cards', section: 'T', message: 'card 1 ("Pure-tone audiogram") places "@flow:audiogram_2", which matches no flowchart in this section.' }]);
    expect(job.flags.filter((f) => f.severity === 'high').map((f) => f.message)).toEqual(['Card T-C1 places "@flow:audiogram_2", but no flowchart with id "audiogram_2" exists in this deck.']);
  });

  it('names section T’s flowchart by the id it is stored under in the cards issue that lasts through every repair', async () => {
    // T's flowchart moves to "audiogram_2", and every reply keeps a cut-off its slide lacks.
    const lacking = { ...validModelFlow(), page: 3, edges: validModelFlow().edges.map((e, k) => (k === 2 ? { ...e, cutoff: '≥ 99 dB' } : e)) };
    const answer = (body: string) =>
      checking(body) ? supportedIn(body)
      : body.includes('Section T, Lecture') ? { cards: [{ ...cardWithFlow, figures: [{ page: 3, caption: 'Audiogram decision chart' }] }], flows: [lacking] }
      : { cards: [cardWithFlow], flows: [validModelFlow()] };
    const { job } = await run([at('S', 1, 2), at('T', 3, 3)], () => false, { planned: true, answer });
    const lacks = 'Flowchart "audiogram_2": cut-off "≥ 99 dB" on edge "q2 -> mix" does not appear in cited slide p.3 text.';
    expect(job.issues).toEqual([{ stage: 'cards', section: 'T', message: lacks }]);
    expect(job.flags.map((f) => [f.severity, f.message])).toEqual([['medium', `Section T: ${lacks}`], ['high', lacks]]);
  });

  // Section T draws its flowchart but places it on no card, and gives it the id of the one S's card places; the deck keeps
  // both (#267). The plan is in place, so the cards' writers alone decide who may check either flowchart.
  const unplaced = { placesT: false, planned: true };
  it.each([
    ['T', (body: string) => body.includes('Section T, Lecture'), 'T.cards'],
    ['S', (body: string) => !body.includes('Section T, Lecture'), 'S.cards'],
  ])('has the flowchart section T placed on no card checked by no model, and flagged high, when Gemini wrote section %s’s cards', async (_, section, unit) => {
    const { sent, job, flow } = await run([at('S', 1, 2), at('T', 3, 3)], (body) => body.includes('You write the concept cards') && section(body), unplaced);
    expect(job.log.filter((e) => e.kind === 'fallback').map((e) => e.unit)).toEqual([unit]);
    expect(job.flows!.map((f) => f.cite.page)).toEqual([2, 3]);
    expect(flow).toHaveLength(36);
    expect(checkedBy(job, flow)).toEqual(Object.fromEntries(flow.map((id) => [id, 'none'])));
    expect(Object.fromEntries(job.flags.filter((f) => flow.includes(f.claimId!)).map((f) => [f.claimId, f.severity]))).toEqual(Object.fromEntries(flow.map((id) => [id, 'high'])));
    expect(sent.flatMap((s) => claimsIn(s.body)).filter((id) => flow.includes(id))).toEqual([]);
    expect(checkPublishGate(job.flags, job.reviews).ok).toBe(false);
  });

  it('sends the flowchart section T placed on no card to the Preset’s verifier, as before, when no fallback wrote any part', async () => {
    const { sent, job, flow } = await run([at('S', 1, 2), at('T', 3, 3)], () => false, unplaced);
    expect(job.log.filter((e) => e.kind === 'fallback')).toEqual([]);
    expect(job.flows!.map((f) => f.cite.page)).toEqual([2, 3]);
    expect(flowChecks(job, sent)).toEqual({ 'Section S: cites page 2, sent with pages 1 and 2': 18, 'Section T: cites page 3, sent with pages 3': 18 });
    expect(checkedBy(job, flow)).toEqual(Object.fromEntries(flow.map((id) => [id, 'google:gemini-4-carbon'])));
    expect(toGoogle(sent).filter((id) => flow.includes(id))).toEqual(flow);
    expect(checkPublishGate(job.flags, job.reviews).ok).toBe(true);
  });
});
