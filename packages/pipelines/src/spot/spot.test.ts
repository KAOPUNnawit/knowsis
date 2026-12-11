import { type GenerateRequest, recordedGateway } from '@knowsis/ai';
import { checkPublishGate, type Review } from '@knowsis/core';
import { renderSpotTest } from '@knowsis/engines';
import { describe, expect, it } from 'vitest';
import { GOOGLE, bestCloud, checking, claimsIn, supportedIn } from '../cloud.fixture.ts';
import type { LectureSource } from '../handout/source.ts';
import { applySpotReview } from './factcheck.ts';
import { expectRule } from '../one-fact.fixture.ts';
import { unresolved } from '../references.ts';
import { type SpotDeps, SpotJob, newSpotJob, runSpot, spotDoc } from './job.ts';
import type { SpotStation } from './station.ts';
import { type WrittenStation, candidatePages, stationProblems } from './write.ts';

const file = (id: string, name: string, pages: string[]): LectureSource => ({ id, name, pageCount: pages.length, pages: pages.map((text, i) => ({ page: i + 1, text, landscape: true })) });
const tissue = file('tissue', 'Nervous tissue.pdf', ['Outline of the course', 'Neurons: the axon hillock has no Nissl bodies', 'Glia: astrocytes and oligodendrocytes']);
const ear = file('ear', 'Ear.pdf', ['The spiral organ rests on the basilar membrane', 'The tympanic membrane and the malleus']);

// Station 2 of the key could not be read, and station 4 marks no answer.
const KEY: SpotStation[] = [
  { page: 2, items: [{ number: '1', stem: 'Identify axon hillock', options: ['A', 'B', 'C', 'D'], answer: 'A' }, { number: '2', stem: 'Identify the cell at B', options: ['Astrocyte', 'Neuron', 'Microglia'], answer: 'A' }] },
  { page: 4, items: [{ number: '5', stem: 'Name the organ at A', options: ['Spiral organ', 'Macula', 'Crista'], answer: 'A' }] },
  { page: 5, items: [{ number: '6', stem: 'Identify B', options: ['A', 'B'], answer: null }] },
];
const job = (): SpotJob =>
  newSpotJob('spot-1', { title: 'Mock spot 82', course: 'NS I', chapters: ['Nervous tissue', 'Ear'], stations: KEY, unread: [3], sources: [tissue, ear], now: new Date('2026-12-07T00:00:00Z') });

const GOOD: Record<number, WrittenStation> = {
  1: {
    chapter: 'Nervous tissue',
    answers: [
      { explanation: 'A marks the axon hillock, the pale cone where the axon leaves the cell body. It has no Nissl bodies.', doubt: null },
      { explanation: 'Astrocytes are star-shaped glia. Neurons are larger, and microglia are small and dark.', doubt: null },
    ],
    board: { kind: 'table', title: 'Reading a Nissl stain', columns: ['Part', 'Nissl bodies'], rows: [['Soma', 'many'], ['Axon hillock', 'none']] },
    lecture: [{ source: 'tissue', page: 2, shows: 'Neuron with its axon hillock' }],
  },
  3: {
    chapter: 'Ear',
    answers: [{ explanation: 'The spiral organ sits on the basilar membrane of the cochlea.', doubt: { answer: 'B', reason: 'The label could also be read as the macula.' } }],
    board: { kind: 'map', title: 'Hearing', nodes: [{ name: 'Spiral organ', kind: 'structure' }, { name: 'Cochlear nerve', kind: 'nerve' }], links: [{ from: 0, to: 1, type: 'branch' }] },
    lecture: [{ source: 'ear', page: 1, shows: 'The spiral organ' }],
  },
};
describe('one fact per line on a station', () => {
  const items = KEY[0]!.items;
  const given = [{ source: 'tissue', page: 2 }];
  const problemsOf = (w: WrittenStation) => stationProblems(items, w, ['Nervous tissue', 'Ear'], given).filter((p) => p.includes(' · '));
  it('flags " · " in explanations, map boxes and table cells and passes the split text', () => {
    expect(problemsOf(GOOD[1]!)).toEqual([]);
    expect(problemsOf(GOOD[3]!.board ? { ...GOOD[1]!, board: GOOD[3]!.board } : GOOD[1]!)).toEqual([]);
    const explained = problemsOf({ ...GOOD[1]!, answers: [{ explanation: 'Pale cone · no Nissl bodies.', doubt: null }, GOOD[1]!.answers[1]!] });
    expect(explained).toEqual(['Q1: the explanation joins facts with " · ": "Pale cone · no Nissl bodies.". One fact per line; write a separate sentence for each fact. Write a product or a compound unit with × or an unspaced dot, as in "HR × SV" or "mg·kg⁻¹".']);
    const cell = problemsOf({ ...GOOD[1]!, board: { kind: 'table', title: 'T', columns: ['Part', 'Nissl'], rows: [['Soma · hillock', 'many']] } });
    expect(cell).toHaveLength(1);
    expect(cell[0]).toContain('A table cell joins facts with " · "');
    expect(cell[0]).toContain('give each fact its own cell or row');
    const box = problemsOf({ ...GOOD[3]!, board: { kind: 'map', title: 'H', nodes: [{ name: 'Spiral organ · cochlea', kind: 'structure' }, { name: 'Nerve', kind: 'nerve' }], links: [{ from: 0, to: 1, type: 'branch' }] } });
    expect(box).toHaveLength(1);
    expect(box[0]).toContain('A map box joins facts with " · "');
    expect(box[0]).toContain('use ", " between names of the same kind and "; " between attributes');
  });
});

const textOf = (request: GenerateRequest<unknown>) => request.content.flatMap((p) => (p.type === 'text' ? [p.text] : [])).join('\n');
const stationOf = (request: GenerateRequest<unknown>) => Number(/^Station (\d+)\./m.exec(textOf(request))![1]);

type Verdict = { verdict: string; rationale: string; quote: null; fix: string | null };
const SUPPORTED: Verdict = { verdict: 'supported', rationale: 'The page says so.', quote: null, fix: null };
const claimIds = (request: GenerateRequest<unknown>) => [...textOf(request).matchAll(/^- claim ([^\s:]+)/gm)].map((m) => m[1]!);

/** `verdicts` gives a line's Verdict; null leaves the line out of the verifier's answer. */
function deps(write: (station: number, request: GenerateRequest<unknown>) => WrittenStation = (n) => GOOD[n]!, verdicts: Record<string, Verdict | null> = {}) {
  const gateway = recordedGateway({
    'spot.write': (request) => write(stationOf(request), request),
    'factcheck.evidence': (request) => ({ verdicts: claimIds(request).flatMap((claim) => (verdicts[claim] === null ? [] : [{ claim, ...(verdicts[claim] ?? SUPPORTED) }])) }),
  });
  const saved: SpotJob[] = [];
  const d: SpotDeps = { gateway, photo: async (page) => new Uint8Array([page]), image: async () => new Uint8Array([9]), save: async (j) => void saved.push(j), now: () => new Date('2026-12-07T01:00:00Z') };
  return { d, gateway, saved };
}

describe('spot-test Pipeline: the explanations', () => {
  it('numbers stations by their place in the key and leaves out what it cannot print, saying why', async () => {
    const start = job();
    expect(start.stations.map((s) => s.number)).toEqual([1, 3]);
    const { d } = deps();
    const done = await runSpot(start, d, 'write');
    expect(done.flags.filter((f) => f.kind === 'layout').map((f) => f.message)).toEqual([
      'Station 2: Page 3 of the key could not be read for certain, so this station is left out.',
      'Station 4: The key marks no single answer to one of its questions, so this station is left out.',
    ]);
  });

  it('keeps the time of each Stage, and a Job saved before that still opens', async () => {
    let t = Date.parse('2026-12-08T09:00:00Z');
    const { d, gateway } = deps();
    const ticking: SpotDeps = { ...d, gateway: { ...gateway, generate: async (r: never) => ((t += 1000), gateway.generate(r)) }, now: () => new Date(t) };
    const done = await runSpot(job(), ticking);
    const asked = (task: string) => gateway.calls.filter((c) => c.task === task).length;
    expect(done.spent).toEqual({ write: 1000 * asked('spot.write'), factcheck: 1000 * asked('factcheck.evidence') });
    expect(asked('spot.write')).toBeGreaterThan(0);
    expect(asked('factcheck.evidence')).toBeGreaterThan(0);
    const { spent: _, ...before } = done;
    expect(SpotJob.parse(before).spent).toEqual({});
  });

  it('tells the station writer the one-fact rule', async () => {
    const { d, gateway } = deps();
    await runSpot(job(), d, 'write');
    expectRule(gateway.calls, 'spot.write');
  });

  it('refuses a key with no station it can print', () => {
    expect(() => newSpotJob('spot-2', { title: 'T', course: 'C', chapters: ['Ear'], stations: [KEY[2]!], unread: [], sources: [] })).toThrow('No station of this key can be printed');
  });

  it("gives the writer the station's picture, the key's answers and the handout pages that share its words", async () => {
    expect(candidatePages([tissue, ear], KEY[1]!.items)).toEqual([{ source: 'ear', page: 1 }]);
    expect(candidatePages([tissue, ear], [{ number: '9', stem: 'Identify it', options: ['Vagus', 'Phrenic'], answer: 'A' }])).toEqual([]);
    const { d, gateway } = deps();
    await runSpot(job(), d, 'write');
    const first = gateway.calls[0]!;
    expect(first.content[0]).toEqual({ type: 'image', data: new Uint8Array([2]), mediaType: 'image/jpeg', needed: true });
    expect(textOf(first)).toContain('Q1 Identify axon hillock\nOptions: A. A / B. B / C. C / D. D\nKey: A');
    expect(textOf(first)).toContain('Key: A · Astrocyte');
    expect(textOf(first)).toContain('Handout page: source tissue, page 2 ("Nervous tissue.pdf")');
    expect(textOf(first)).not.toContain('source ear');
  });

  it('cites only handouts the Job holds, so the Job imports again once exported (#369)', async () => {
    const done = await runSpot(job(), deps().d);
    expect(done.written.flatMap((w) => w?.lecture ?? []).map((ref) => ref.source)).toEqual(['tissue', 'ear']);
    expect(unresolved(done)).toBeUndefined();
  });

  it("prints the key's questions and answers with the explanations, the table or map and the handout page each shows", async () => {
    const { d } = deps();
    const doc = spotDoc(await runSpot(job(), d, 'write'));
    expect(doc.stations.map((s) => [s.number, s.chapter, s.id])).toEqual([[1, 'Nervous tissue', 'key-2'], [3, 'Ear', 'key-4']]);
    expect(doc.stations[1]!.questions[0]).toMatchObject({ number: 5, answer: 'A', explanation: GOOD[3]!.answers[0]!.explanation });
    const html = renderSpotTest(doc, (id) => `data:image/jpeg;base64,${id}`);
    expect(html).toContain('Station 3 / 3');
    expect(html).toContain('<b>Nervous tissue · p.2</b> — Neuron with its axon hillock');
    expect(html).toContain('<th>Nissl bodies</th>');
    expect(html).toContain('n0 --&gt; n1');
  });

  it('sends broken rules back to the writer and keeps a corrected answer', async () => {
    let tries = 0;
    const { d, gateway } = deps((n) => {
      if (n !== 1 || tries++ > 0) return GOOD[n]!;
      return { ...GOOD[1]!, chapter: 'Neuroanatomy', answers: GOOD[1]!.answers.slice(0, 1), lecture: [{ source: 'ear', page: 2, shows: 'Malleus' }] };
    });
    const done = await runSpot(job(), d, 'write');
    const repair = textOf(gateway.calls[1]!);
    expect(repair).toContain('It gives 1 answers for 2 questions.');
    expect(repair).toContain('"Neuroanatomy" is not one of the chapters.');
    expect(repair).toContain('It shows ear page 2, which was not among the handout pages given, so that page is left out.');
    expect(done.written[0]).toEqual(GOOD[1]);
    expect(done.issues.filter((i) => i.station === 1)).toEqual([]);
  });

  it('turns rules still broken after two repairs into Flags', async () => {
    const { d, gateway } = deps((n) => (n === 1 ? { ...GOOD[1]!, board: { kind: 'map', title: 'Map', nodes: [{ name: 'Alone', kind: 'nerve' }], links: [] } } : GOOD[n]!));
    const done = await runSpot(job(), d, 'write');
    expect(gateway.calls.filter((c) => stationOf(c) === 1)).toHaveLength(3);
    expect(done.flags.map((f) => f.message)).toContain('Station 1: The map has 1 boxes. Use two to eight, or a table.');
  });

  it('never prints a handout page the writer was not given, even when it keeps choosing one', async () => {
    const { d } = deps((n) => (n === 1 ? { ...GOOD[1]!, lecture: [{ source: 'gone', page: 7, shows: 'Nothing' }, GOOD[1]!.lecture[0]!] } : GOOD[n]!));
    const done = await runSpot(job(), d, 'write');
    expect(spotDoc(done).stations[0]!.lecture.map((l) => l.id)).toEqual(['tissue-2']);
    expect(done.flags.map((f) => f.message)).toContain('Station 1: It shows gone page 7, which was not among the handout pages given, so that page is left out.');
  });

  it('lists a doubt about the key for a person to decide and keeps the key in the PDF', async () => {
    const { d } = deps();
    const done = await runSpot(job(), d, 'write');
    const flag = done.flags.find((f) => f.kind === 'answer-uncertain')!;
    expect(flag).toMatchObject({ id: 'flag-key-3-5', severity: 'high' });
    expect(flag.message).toBe('Station 3, Q5: the key marks A (Spiral organ); the writer would answer B (Macula). The label could also be read as the macula. The PDF keeps the key\'s answer; approve to print this doubt as a note under it.');
    expect(checkPublishGate(done.flags, done.reviews).ok).toBe(false);
    expect(spotDoc(done).stations[1]!.questions[0]!.answer).toBe('A');
  });

  it('makes no Flag for a doubt that names the key\'s own answer', async () => {
    const { d } = deps((n) => (n === 3 ? { ...GOOD[3]!, answers: [{ ...GOOD[3]!.answers[0]!, doubt: { answer: 'A', reason: 'Same.' } }] } : GOOD[n]!));
    const done = await runSpot(job(), d, 'write');
    expect(done.flags.some((f) => f.kind === 'answer-uncertain')).toBe(false);
  });

  it('resumes after a failure without writing a finished station again', async () => {
    const { d, gateway, saved } = deps((n) => {
      if (n === 3) throw new Error('rate limit');
      return GOOD[n]!;
    });
    await expect(runSpot(job(), d, 'write')).rejects.toThrow('rate limit');
    const { d: again, gateway: second } = deps();
    const done = await runSpot(saved.at(-1)!, again, 'write');
    expect(gateway.calls.map(stationOf)).toEqual([1, 3]);
    expect(second.calls.map(stationOf)).toEqual([3]);
    expect(done.written).toEqual([GOOD[1], GOOD[3]]);
  });
});

describe('spot-test Pipeline: the fact-check', () => {
  const review = (flagId: string, decision: 'approve' | 'reject' = 'approve') => ({ flagId, decision, reviewer: 'tutor', at: '2026-12-07T02:00:00.000Z' }) as const;

  it("checks each station's lines against only its picture and the handout pages it shows", async () => {
    const { d, gateway } = deps();
    await runSpot(job(), d);
    const checks = gateway.calls.filter((c) => c.task === 'factcheck.evidence');
    expect(checks.map(claimIds)).toEqual([['s1.q0', 's1.q1', 's1.p0', 's1.r0', 's1.r1'], ['s3.q0', 's3.p0', 's3.l0']]);
    expect(checks[0]!.system).toContain('write any fix so it still explains that answer');
    const first = textOf(checks[0]!);
    expect(first).toContain("Evidence: the station's picture.");
    expect(first).toContain('Evidence: Nervous tissue.pdf page 2. Text layer: Neurons: the axon hillock has no Nissl bodies');
    expect(first).not.toContain('Ear.pdf');
    expect(first).toContain('- claim s1.q1: Astrocytes are star-shaped glia. Neurons are larger, and microglia are small and dark. (explains Q2 “Identify the cell at B”, whose key is A · Astrocyte)');
    expect(first).toContain('- claim s1.r1: Reading a Nissl stain: Part: Axon hillock; Nissl bodies: none');
    expect(first).toContain('- claim s1.p0: Nervous tissue.pdf page 2 shows Neuron with its axon hillock');
    expect(textOf(checks[1]!)).toContain('- claim s3.l0: Spiral organ → Cochlear nerve (connection map “Hearing”)');
    expect(checks[0]!.content.filter((p) => p.type === 'image')).toHaveLength(2);
  });

  it('puts an approved fix into the explanation, and only the explanation', async () => {
    const fix = 'Astrocytes are star-shaped glia with many processes.';
    const { d } = deps(undefined, {
      's1.q1': { verdict: 'contradicted', rationale: 'Microglia are not dark here.', quote: null, fix: `${fix} (explains Q2 “Identify the cell at B”, whose key is A · Astrocyte)` },
      's3.l0': { verdict: 'unsupported', rationale: 'The page does not show the nerve.', quote: null, fix: 'Spiral organ → Vestibular nerve' },
    });
    const done = await runSpot(job(), d);
    const link = done.flags.find((f) => f.claimId === 's3.l0')!;
    expect(link.suggestion).toBeUndefined();
    expect(link.message).toBe('Station 3, map link 1: The page does not show the nerve. Suggested wording: Spiral organ → Vestibular nerve');
    const fixed = applySpotReview(applySpotReview(done, review('flag-s1.q1')), review(link.id));
    expect(spotDoc(fixed).stations[0]!.questions[1]!.explanation).toBe(fix);
    expect(fixed.written[1]).toEqual(done.written[1]);
  });

  it("prints a doubt a person approves as a note under the key's answer, which stays", async () => {
    const { d } = deps();
    const done = await runSpot(job(), d);
    const doubt = 'flag-key-3-5';
    expect(spotDoc(done).stations[1]!.questions[0]!.note).toBeUndefined();
    expect(spotDoc(applySpotReview(done, review(doubt, 'reject'))).stations[1]!.questions[0]!.note).toBeUndefined();
    const approved = applySpotReview(done, review(doubt));
    expect(checkPublishGate(approved.flags, approved.reviews).ok).toBe(true);
    const question = spotDoc(approved).stations[1]!.questions[0]!;
    expect(question).toMatchObject({ answer: 'A', note: 'B (Macula) may also be right: The label could also be read as the macula.' });
    const html = renderSpotTest(spotDoc(approved), () => undefined);
    expect(html).toContain('<span class="right">✓ A · Spiral organ</span>');
    expect(html).toContain('<p class="note">Key note: B (Macula) may also be right: The label could also be read as the macula.</p>');
    const edited = applySpotReview(done, { flagId: doubt, decision: 'edit', editedText: 'Ask the lab: A or B.', reviewer: 'tutor', at: '2026-12-07T02:00:00.000Z' });
    expect(spotDoc(edited).stations[1]!.questions[0]).toMatchObject({ answer: 'A', note: 'Ask the lab: A or B.', explanation: GOOD[3]!.answers[0]!.explanation });
  });

  it('asks again at once for a line the verifier left out, flags it high when left out again, and asks no third time when the fact-check runs again (#245)', async () => {
    const { d, gateway } = deps(undefined, { 's3.l0': null });
    const first = await runSpot(job(), d);
    expect(gateway.calls.flatMap(claimIds).filter((id) => id === 's3.l0')).toHaveLength(2);
    expect(first.flags.find((f) => f.claimId === 's3.l0')).toMatchObject({ severity: 'high', message: expect.stringContaining('returned no verdict') });
    const { d: again, gateway: rerun } = deps();
    await runSpot({ ...first, done: ['write'] }, again);
    expect(rerun.calls.map(claimIds)).toEqual([]);
  });

  it('reads the medium Flag that code before #245 saved for a line the verifier left out as high, so printing waits for its Review', async () => {
    const done = await runSpot(job(), deps(undefined, { 's3.l0': null }).d);
    // As code before #245 saved it, and as this browser loads it: the stand-in's Flag medium.
    const id = done.flags.find((f) => f.claimId === 's3.l0')!.id;
    const old = SpotJob.parse(JSON.parse(JSON.stringify({ ...done, flags: done.flags.map((f) => (f.id === id ? { ...f, severity: 'medium' } : f)) })));
    const review = (flagId: string): Review => ({ flagId, decision: 'reject', reviewer: 'tutor', at: '2026-12-08T09:00:00.000Z' });
    const others = old.flags.filter((f) => f.id !== id).map((f) => review(f.id));
    expect(checkPublishGate(old.flags, others)).toMatchObject({ ok: false, blocking: [{ id, severity: 'high' }] });
    expect(checkPublishGate(old.flags, [...others, review(id)]).ok).toBe(true);
  });
});

describe('a station a fallback writer wrote (#181)', () => {
  // The real gateway writes each station's answer page, then the fact-check runs.
  const reply = (body: string) => (checking(body) ? supportedIn(body) : GOOD[Number(/Station (\d+)\./.exec(body)![1])]);
  const writing3 = (body: string) => body.includes('You write the answer page') && body.includes('Station 3.');
  const run = (declines?: (body: string) => boolean) => {
    const { gateway, sent } = bestCloud(reply, declines);
    return { sent, done: runSpot(job(), { gateway, photo: async (page) => new Uint8Array([page]), image: async () => new Uint8Array([9]), save: async () => {} }) };
  };
  const S1 = ['s1.q0', 's1.q1', 's1.p0', 's1.r0', 's1.r1'];
  const S3 = ['s3.q0', 's3.p0', 's3.l0'];
  const toGoogle = (sent: Array<{ host: string; body: string }>) => sent.filter((s) => s.host === GOOGLE).flatMap((s) => claimsIn(s.body));

  it('has the station Claude declined and Gemini wrote checked by Claude, and the other by the Preset’s verifier', async () => {
    const { sent, done } = run(writing3);
    const job = await done;
    expect(job.log.filter((e) => e.kind === 'fallback').map((e) => [e.stage, e.message])).toEqual([['write', 'Claude Opus 5.5 · high effort declined; Knowsis retried it on Gemini 4 Carbon · high effort.']]);
    expect(Object.fromEntries(job.verdicts.map((v) => [v.claimId, v.model]))).toEqual({
      ...Object.fromEntries(S1.map((id) => [id, 'google:gemini-4-carbon'])),
      ...Object.fromEntries(S3.map((id) => [id, 'anthropic:claude-opus-5-5'])),
    });
    expect(toGoogle(sent).filter((id) => S3.includes(id))).toEqual([]);
  });

  it('flags each Claim of that station high, and keeps the publish gate closed, when Claude declines to check it too', async () => {
    const { sent, done } = run((body) => writing3(body) || checking(body));
    const job = await done;
    const standIns = job.flags.filter((f) => f.message.endsWith('No model from another family could check this; a person must.'));
    expect(standIns.map((f) => [f.claimId, f.severity])).toEqual(S3.map((id) => [id, 'high']));
    expect(checkPublishGate(job.flags, job.reviews)).toEqual({ ok: false, blocking: [job.flags.find((f) => f.id === 'flag-key-3-5'), ...standIns] });
    expect(toGoogle(sent).filter((id) => S3.includes(id))).toEqual([]);
  });

  it('has no model check any Claim of a spot test logged before units existed, when a fallback wrote any of it', async () => {
    const checked = await run(writing3).done;
    const before: SpotJob = { ...checked, done: checked.done.filter((s) => s !== 'factcheck'), verdicts: [], log: checked.log.filter((e) => e.stage !== 'factcheck').map(({ unit: _, ...e }) => e) };
    const { gateway, sent } = bestCloud(reply);
    const job = await runSpot(before, { gateway, photo: async (page) => new Uint8Array([page]), image: async () => new Uint8Array([9]), save: async () => {} });
    expect(Object.fromEntries(job.verdicts.map((v) => [v.claimId, v.model]))).toEqual(Object.fromEntries([...S1, ...S3].map((id) => [id, 'none'])));
    expect(sent).toEqual([]);
  });

  it('asks Claude again for the station Gemini wrote when an older fact-check had Gemini check it, and keeps its Verdicts on the other', async () => {
    const checked = await run(writing3).done;
    // As older code left a fact-check it began: Gemini checked every Claim, whoever wrote it.
    const older: SpotJob = { ...checked, done: checked.done.filter((s) => s !== 'factcheck'), verdicts: checked.verdicts.map((v) => ({ ...v, model: 'google:gemini-4-carbon' })) };
    const { gateway, sent } = bestCloud(reply);
    const job = await runSpot(older, { gateway, photo: async (page) => new Uint8Array([page]), image: async () => new Uint8Array([9]), save: async () => {} });
    expect(sent.map((s) => [s.host, claimsIn(s.body)])).toEqual([['api.anthropic.com', S3]]);
    expect(Object.fromEntries(job.verdicts.map((v) => [v.claimId, v.model]))).toEqual({
      ...Object.fromEntries(S1.map((id) => [id, 'google:gemini-4-carbon'])),
      ...Object.fromEntries(S3.map((id) => [id, 'anthropic:claude-opus-5-5'])),
    });
  });

  it('asks Claude again for the station Gemini wrote through OpenRouter when an older fact-check had Gemini check it through Google, as the family is the same', async () => {
    const checked = await run(writing3).done;
    // The writer's fallback was Gemini through OpenRouter; the older fact-check asked Gemini through Google's own API.
    const viaOpenRouter = 'openrouter:google/gemini-4-hydrogen';
    const older: SpotJob = {
      ...checked,
      done: checked.done.filter((s) => s !== 'factcheck'),
      log: checked.log.map((e) => (e.stage === 'write' && e.model === 'google:gemini-4-carbon' ? { ...e, model: viaOpenRouter } : e)),
      verdicts: checked.verdicts.map((v) => ({ ...v, model: 'google:gemini-4-carbon' })),
    };
    expect(older.log.filter((e) => e.unit === 's3').map((e) => [e.kind, e.model])).toEqual([['fallback', viaOpenRouter], ['call', viaOpenRouter]]);
    const { gateway, sent } = bestCloud(reply);
    const job = await runSpot(older, { gateway, photo: async (page) => new Uint8Array([page]), image: async () => new Uint8Array([9]), save: async () => {} });
    expect(sent.map((s) => [s.host, claimsIn(s.body)])).toEqual([['api.anthropic.com', S3]]);
    expect(Object.fromEntries(job.verdicts.map((v) => [v.claimId, v.model]))).toEqual({
      ...Object.fromEntries(S1.map((id) => [id, 'google:gemini-4-carbon'])),
      ...Object.fromEntries(S3.map((id) => [id, 'anthropic:claude-opus-5-5'])),
    });
  });

  it('has no model check a Claim an older fact-check had Gemini check in a spot test logged before units existed, though Claude wrote first', async () => {
    const checked = await run(writing3).done;
    // As older code left it: no log line names a unit, so Claude, which wrote station 1 first, and Gemini, which wrote
    // station 3, each wrote every station; and Gemini checked every Claim.
    const older: SpotJob = {
      ...checked,
      done: checked.done.filter((s) => s !== 'factcheck'),
      log: checked.log.map(({ unit: _, ...e }) => e),
      verdicts: checked.verdicts.map((v) => ({ ...v, model: 'google:gemini-4-carbon' })),
    };
    const { gateway, sent } = bestCloud(reply);
    const job = await runSpot(older, { gateway, photo: async (page) => new Uint8Array([page]), image: async () => new Uint8Array([9]), save: async () => {} });
    expect(sent).toEqual([]);
    expect(Object.fromEntries(job.verdicts.map((v) => [v.claimId, v.model]))).toEqual(Object.fromEntries([...S1, ...S3].map((id) => [id, 'none'])));
  });

  it('sends the fact-check’s requests as before, all to the Preset’s verifier, when no fallback wrote any part', async () => {
    const { sent, done } = run();
    const job = await done;
    expect(job.log.filter((e) => e.kind === 'fallback')).toEqual([]);
    expect(sent.filter((s) => checking(s.body)).map((s) => [s.host, claimsIn(s.body)])).toEqual([[GOOGLE, S1], [GOOGLE, S3]]);
  });
});
