import { type Connections, type Gateway, type GenerateRequest, PRESETS, type Preset, type RecordedGateway, createGateway, familyOf, recordedGateway } from '@knowsis/ai';
import { checkPublishGate } from '@knowsis/core';
import { factcheckReport } from '@knowsis/factcheck';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { Measure } from './build.ts';
import { type DramaRow, parseDramas } from './hooks.ts';
import { jobNumbers } from '../spent.ts';
import { HandoutJob, type Stage, jobClaims, newHandoutJob, runHandout, waitingFor } from './job.ts';
import { decideNumbering } from './numbering.ts';
import type { TopicPage } from './pages.ts';
import type { TopicPlan } from './plan.ts';
import type { LectureSource } from './source.ts';

const source: LectureSource = {
  id: 'src', name: 'heme.pdf', pageCount: 4,
  pages: ['Heme metabolism', 'AIP: PBG deaminase deficiency', 'Lead inhibits ALA dehydratase and ferrochelatase', 'References'].map((text, i) => ({ page: i + 1, text, landscape: true })),
};
const plan: TopicPlan = { lecture: null, topics: [{ title: 'The porphyrias', from: 2, to: 3 }], skipped: [{ page: 1, reason: 'Title' }, { page: 4, reason: 'References' }] };
const page: TopicPage = {
  sections: [{ heading: 'Porphyrias', bullets: [
    { text: 'Deficiency of [[⟨PBG deaminase⟩]] → acute intermittent porphyria.', contrast: null, pages: [2] },
    { text: 'Lead inhibits [[⟨ALA synthase⟩]].', contrast: null, pages: [3] },
  ] }],
  mnemonic: null,
  lookalike: 'not porphyria cutanea tarda, which blisters sun-exposed skin.',
  usmle: 'Treat attacks with hemin 4 mg/kg daily.',
  diagram: null,
  checks: [{ stem: 'Which enzyme does lead inhibit?', options: null, answer: 'ALA dehydratase', explanation: 'Page 3.', pages: [3] }],
  acKey: [],
};
const written = (): HandoutJob => ({
  ...newHandoutJob('job', source),
  done: ['inventory', 'plan', 'papers', 'pages', 'build'],
  numbering: decideNumbering(4, new Map([[1, null], [2, '2'], [3, '3'], [4, '4']])),
  plan,
  pages: [page],
  issues: [{ stage: 'build', topic: 1, message: 'Topic 1 is still too long for one A4 page.' }],
  flags: [{ id: 'flag-answer-ac-9', origin: 'rule', severity: 'medium', kind: 'answer-uncertain', message: 'Uncertain.' }],
});
const verdictsFor = (req: GenerateRequest<unknown>) => verdictsIn(JSON.stringify(req.content));
const verdictsIn = (sent: string) => {
  const ids = [...sent.matchAll(/claim ([\w.-]+)/g)].map((m) => m[1]!);
  return {
    verdicts: ids.map((id) => ({
      claim: id,
      verdict: id === 't1.s1.b2' ? 'contradicted' : 'supported',
      rationale: id === 't1.s1.b2' ? 'Page 3 names ALA dehydratase and ferrochelatase.' : 'The page states it.',
      quote: null,
      fix: id === 't1.s1.b2' ? 'Lead inhibits ⟨ALA dehydratase⟩ and ⟨ferrochelatase⟩.' : null,
    })),
  };
};
const deps = (roles = PRESETS[0]!.roles) => {
  const gateway = recordedGateway({ 'factcheck.evidence': verdictsFor, 'factcheck.outside': verdictsFor }, roles);
  return { gateway, deps: { gateway, pdf: async () => new Uint8Array(), image: async () => new Uint8Array([1]), save: async () => {} } };
};

const ANSWER_FORM = 'When a claim gives its answer as "Answer: <capital letter>. <reason>", write the corrected wording in that form too: the letter, a full stop, a space, then the reason.';

describe('fact-check Stage', () => {
  it('checks every claim and joins verifier, rule and answer Flags', async () => {
    const { deps: d } = deps();
    const job = await runHandout(written(), d, 'factcheck');
    expect(job.verdicts).toHaveLength(jobClaims(job).length);
    expect(job.verdicts.find((v) => v.claimId === 't1.s1.b2')).toMatchObject({ verdict: 'contradicted', model: 'google:gemini-4-carbon' });
    expect(job.flags.map((f) => [f.id, f.severity])).toEqual([
      ['flag-answer-ac-9', 'medium'],
      ['flag-rule-build-1', 'low'],
      ['flag-dose-t1.u', 'high'],
      ['flag-t1.s1.b2', 'high'],
    ]);
    expect(job.flags.at(-1)?.suggestion).toBe('Lead inhibits ⟨ALA dehydratase⟩ and ⟨ferrochelatase⟩.');
  });

  it('keeps the Verdicts it has when a later request fails, and asks only for the rest when it continues', async () => {
    const saved: HandoutJob[] = [];
    let down = true;
    const gateway = recordedGateway({
      'factcheck.evidence': verdictsFor,
      'factcheck.outside': (req) => {
        if (down) throw new Error('Rate limited.');
        return verdictsFor(req);
      },
    });
    const d = { gateway, pdf: async () => new Uint8Array(), image: async () => new Uint8Array([1]), save: async (j: HandoutJob) => void saved.push(j) };
    await expect(runHandout(written(), d, 'factcheck')).rejects.toThrow('Rate limited.');
    const stopped = saved.at(-1)!;
    expect(stopped.done).not.toContain('factcheck');
    expect(stopped.verdicts.map((v) => v.claimId)).toEqual(['t1.s1.b1', 't1.s1.b2', 't1.check.1']);
    expect(stopped.log.filter((e) => e.stage === 'factcheck')).toHaveLength(1);

    down = false;
    const asked = gateway.calls.length;
    const job = await runHandout(stopped, d, 'factcheck');
    expect(gateway.calls.slice(asked).map((c) => c.task)).toEqual(['factcheck.outside']);
    // The same handout, checked in one go, has the same Flags and Verdicts.
    const whole = await runHandout(written(), deps().deps, 'factcheck');
    expect(job.flags).toEqual(whole.flags);
    expect(job.verdicts).toEqual(whole.verdicts);
  });

  it('reads a fallback in an earlier fact-check as no writer of any Claim (#181)', async () => {
    const { gateway, deps: d } = deps();
    const at = '2026-12-08T00:00:00.000Z';
    const log: HandoutJob['log'] = [
      { at, stage: 'pages', kind: 'call', message: 'Claude Opus 5.5 · high effort answered', model: 'anthropic:claude-opus-5-5', unit: 't1' },
      { at, stage: 'factcheck', kind: 'fallback', message: 'Claude Opus 5.5 · high effort declined; Knowsis retried it on GPT-6.2 Sol.', model: 'openai:gpt-6.2-sol' },
      { at, stage: 'factcheck', kind: 'call', message: 'GPT-6.2 Sol answered', model: 'openai:gpt-6.2-sol' },
    ];
    await runHandout({ ...written(), log }, d, 'factcheck');
    expect(gateway.calls.map((c) => c.avoid)).toEqual([undefined, undefined]);
  });

  it('has a topic’s Claims avoid the family a fallback read its past-paper items with, and no other topic’s (#181)', async () => {
    const at = '2026-12-08T00:00:00.000Z';
    const log: HandoutJob['log'] = [
      { at, stage: 'papers', kind: 'fallback', message: 'Claude Opus 5.5 · high effort declined; Knowsis retried it on Gemini 4 Carbon · high effort.', model: 'google:gemini-4-carbon', unit: 'papers' },
      { at, stage: 'papers', kind: 'call', message: 'Gemini 4 Carbon · high effort answered', model: 'google:gemini-4-carbon', unit: 'papers' },
      { at, stage: 'pages', kind: 'call', message: 'Claude Opus 5.5 · high effort answered', model: 'anthropic:claude-opus-5-5', unit: 't1' },
    ];
    const q1 = { id: 'q1', topic: 1, stem: 'Which enzyme is deficient?', options: ['A', 'B'], gloss: null, years: ['AC72'], keyAnswer: null, sources: [{ file: 'f', number: '1' }] };
    const asked = async (topic: number) => {
      const { gateway, deps: d } = deps();
      const acKey = [{ id: 'q1', answer: 'A', explanation: 'Page 3.', basis: 'handout' as const, recallNote: null }];
      await runHandout({ ...written(), log, pool: [{ ...q1, topic }], pages: [{ ...page, checks: [], acKey }] }, d, 'factcheck');
      return gateway.calls.map((c) => c.avoid);
    };
    expect(await asked(1)).toEqual([['gemini', 'claude'], ['gemini', 'claude']]);
    expect(await asked(2)).toEqual([undefined, undefined]);
  });

  it.each([0, -1, 9])('flags lines that cite page %i, which the lecture lacks, in a handout that still reads back', async (made) => {
    const lines = [{ text: 'A fact.', contrast: null, pages: [made] }, { text: 'Lead inhibits [[⟨ALA synthase⟩]].', contrast: null, pages: [made, 3] }];
    const quiz = { stem: 'Quiz?', options: null, answer: 'Yes', explanation: 'Slide.', pages: [2] };
    const job: HandoutJob = { ...written(), pages: [{ ...page, sections: [{ heading: 'Porphyrias', bullets: lines }] }], summaries: [{ title: 'Summary', sections: [{ heading: 'All', bullets: lines }], quiz: [quiz, quiz] }] };
    const contradict = (req: GenerateRequest<unknown>) => ({ verdicts: verdictsFor(req).verdicts.map((v) => ({ ...v, verdict: 'contradicted' })) });
    const gateway = recordedGateway({ 'factcheck.evidence': contradict, 'factcheck.outside': contradict });
    const image = async (p: number) => {
      if (p < 1 || p > 4) throw new Error(`No page ${p}`);
      return new Uint8Array([1]);
    };
    const done = await runHandout(job, { gateway, pdf: async () => new Uint8Array(), image, save: async () => {} }, 'factcheck');
    expect(HandoutJob.parse(JSON.parse(JSON.stringify(done)))).toEqual(done);
    expect(done.flags.map((f) => f.id)).toEqual(expect.arrayContaining(['flag-t1.s1.b1', 'flag-t1.s1.b2', 'flag-sum1.s1.b1', 'flag-sum1.s1.b2']));
  });

  it('gives the verifier no writer reasoning or draft notes', async () => {
    const { gateway, deps: d } = deps();
    await runHandout(written(), d, 'factcheck');
    const sent = JSON.stringify(gateway.calls.map((c) => [c.system, c.content.filter((p) => p.type === 'text')]));
    for (const writerOnly of ['writing one page', 'tape target', 'Your last page', 'Lecture outline']) expect(sent).not.toContain(writerOnly);
    expect(sent).not.toMatch(/\[\[[^\]"]+\]\]/);
    expect(gateway.calls.every((c) => c.role === 'verifier')).toBe(true);
  });

  it('gives the verifier the handout’s own rules, with the answer form and without the deck’s tutor notes', async () => {
    const { gateway, deps: d } = deps();
    await runHandout(written(), d, 'factcheck');
    expect(new Set(gateway.calls.map((c) => c.system))).toEqual(new Set([
      `You check claims from a medical study handout against the evidence each claim cites. You see only the claims and that evidence.
For each claim, judged only against its own cited evidence:
- supported: the evidence states it.
- contradicted: the evidence states something different.
- unsupported: the evidence does not state it, even if it may be true.
- uncertain: the evidence is unreadable or ambiguous.
Give a rationale of one or two sentences. When the evidence holds the words that settle it, quote them briefly (else null).
For a contradicted or unsupported claim, give a corrected wording that the evidence supports (else null).
${ANSWER_FORM}`,
      `You check short outside-knowledge lines from a medical study handout: mnemonics (m.), look-alike notes (x.), board notes ([USMLE]) and answers explained from textbook knowledge.
For each line decide whether it states settled textbook fact that any standard source states the same way:
- supported: settled and correct; a mnemonic is supported when its expansion is correct.
- contradicted: wrong.
- uncertain: contested, too specific to check, a single-study claim, or it gives a drug dose.
Give a rationale of one or two sentences, quote null, and for a contradicted line a corrected wording (else null).
${ANSWER_FORM}`,
    ]));
  });

  it.each(PRESETS.filter((p) => p.id !== 'local').map((p) => [p.name, p] as const))('runs with the %s Preset, verifier from another family', async (_, preset) => {
    const { deps: d } = deps(preset.roles);
    const job = await runHandout(written(), d, 'factcheck');
    const verifier = `${preset.roles.verifier.provider}:${preset.roles.verifier.model}`;
    expect(new Set(job.verdicts.map((v) => v.model))).toEqual(new Set([verifier]));
    expect(familyOf(preset.roles.verifier)).not.toBe(familyOf(preset.roles.writer));
  });
});

describe('a Claim the verifier returns no Verdict for (#245)', () => {
  // Three topics of the same page: fifteen Claims, none stating anything the page does not. The verifier leaves out one
  // Claim of each topic's request and one of the outside-knowledge request.
  const three = (): HandoutJob => ({ ...written(), plan: { ...plan, topics: [plan.topics[0]!, plan.topics[0]!, plan.topics[0]!] }, pages: [page, page, page] });
  const LEFT_OUT = ['t1.s1.b1', 't2.s1.b2', 't3.check.1', 't2.x'];
  const ids = (req: GenerateRequest<unknown>) => [...JSON.stringify(req.content).matchAll(/- claim ([\w.-]+)/g)].map((m) => m[1]!);
  const leaving = (out: (id: string) => boolean) => (req: GenerateRequest<unknown>) => ({ verdicts: verdictsFor(req).verdicts.filter((v) => !out(v.claim)) });
  /** Leaves out each Claim of LEFT_OUT the first time it is sent, and answers it the second. */
  const leftOutOnce = () => {
    const sent = new Set<string>();
    return (id: string) => LEFT_OUT.includes(id) && !sent.has(id) && Boolean(sent.add(id));
  };
  // Every answer costs the same tokens, so the Job's numbers price each ask the same.
  const priced = (gateway: RecordedGateway): Gateway => ({ ...gateway, generate: async (req) => ({ ...(await gateway.generate(req)), usage: { input: 10_000, output: 1_000 } }) });
  const check = async (out: (id: string) => boolean, job = three()) => {
    const gateway = recordedGateway({ 'factcheck.evidence': leaving(out), 'factcheck.outside': leaving(out) });
    const done = await runHandout(job, { gateway: priced(gateway), pdf: async () => new Uint8Array(), image: async () => new Uint8Array([1]), save: async () => {} }, 'factcheck');
    return { asked: gateway.calls.map(ids), job: done, report: factcheckReport(done.verdicts, done.flags, done.reviews) };
  };

  it('asks again once for each request, with only the Claims the verifier left out', async () => {
    const { asked } = await check((id) => LEFT_OUT.includes(id));
    expect(jobClaims(three())).toHaveLength(15);
    expect(asked).toEqual([
      ['t1.s1.b1', 't1.s1.b2', 't1.check.1'], ['t1.s1.b1'],
      ['t2.s1.b1', 't2.s1.b2', 't2.check.1'], ['t2.s1.b2'],
      ['t3.s1.b1', 't3.s1.b2', 't3.check.1'], ['t3.check.1'],
      ['t1.x', 't1.u', 't2.x', 't2.u', 't3.x', 't3.u'], ['t2.x'],
    ]);
  });

  it('keeps the Verdicts the second ask gave, the same as a run where the verifier left nothing out', async () => {
    const { job, report } = await check(leftOutOnce());
    const whole = await check(() => false);
    // A Claim asked for again comes after the rest of its request, whose Verdicts are saved before that ask (#416).
    const sorted = <T>(all: T[], key: (x: T) => string) => all.toSorted((a, b) => key(a).localeCompare(key(b)));
    expect(sorted(job.verdicts, (v) => v.claimId)).toEqual(sorted(whole.job.verdicts, (v) => v.claimId));
    expect(sorted(job.flags, (f) => f.id)).toEqual(sorted(whole.job.flags, (f) => f.id));
    expect(report).toMatchObject({ checked: 15, unchecked: 0 });
  });

  it('counts a Claim left out twice as checked by no model, with a high Flag that keeps the publish gate closed', async () => {
    const { job, report } = await check((id) => LEFT_OUT.includes(id));
    expect(report).toMatchObject({ checked: 11, uncertain: 0, unchecked: 4 });
    expect(jobNumbers(job).checked).toBe(11);
    // t1.s1.b2 is the one Claim the verifier contradicts.
    const gate = checkPublishGate(job.flags, job.reviews);
    const blocking = gate.ok ? [] : gate.blocking.filter((f) => f.origin === 'verifier');
    expect(blocking.map((f) => f.claimId).sort()).toEqual([...LEFT_OUT, 't1.s1.b2'].sort());
  });

  it('asks no third time for a Claim left out twice when a stopped fact-check goes on, and still counts it', async () => {
    const saved: HandoutJob[] = [];
    let down = true;
    const out = (id: string) => LEFT_OUT.includes(id);
    const gateway = recordedGateway({
      'factcheck.evidence': leaving(out),
      'factcheck.outside': (req) => {
        if (down) throw new Error('Rate limited.');
        return leaving(out)(req);
      },
    });
    const d = { gateway, pdf: async () => new Uint8Array(), image: async () => new Uint8Array([1]), save: async (j: HandoutJob) => void saved.push(j) };
    await expect(runHandout(three(), d, 'factcheck')).rejects.toThrow('Rate limited.');
    const stopped = saved.at(-1)!;
    expect(factcheckReport(stopped.verdicts, stopped.flags, stopped.reviews)).toMatchObject({ checked: 6, unchecked: 3 });

    down = false;
    const before = gateway.calls.length;
    const job = await runHandout(stopped, d, 'factcheck');
    expect(gateway.calls.slice(before).map(ids)).toEqual([['t1.x', 't1.u', 't2.x', 't2.u', 't3.x', 't3.u'], ['t2.x']]);
    expect(factcheckReport(job.verdicts, job.flags, job.reviews)).toMatchObject({ checked: 11, unchecked: 4 });
    // The same handout, checked in one go, has the same Verdicts and Flags.
    const whole = await check(out);
    expect(job.verdicts).toEqual(whole.job.verdicts);
    expect(job.flags).toEqual(whole.job.flags);
  });

  it('counts the second ask in the Job’s numbers', async () => {
    const whole = await check(() => false);
    const left = await check((id) => LEFT_OUT.includes(id));
    const calls = (job: HandoutJob) => job.log.filter((e) => e.stage === 'factcheck' && e.kind === 'call').length;
    expect([calls(whole.job), calls(left.job)]).toEqual([4, 8]);
    expect(jobNumbers(whole.job).cost.usd).toBeGreaterThan(0);
    expect(jobNumbers(left.job).cost.usd).toBeCloseTo(2 * jobNumbers(whole.job).cost.usd);
  });

  it('logs the first ask when the second fails, so a retry asks again only for the Claims it left out', async () => {
    const saved: HandoutJob[] = [];
    let asks = 0;
    const out = (id: string) => LEFT_OUT.includes(id);
    const gateway = recordedGateway({
      'factcheck.evidence': (req) => {
        asks += 1;
        if (asks === 2) throw new Error('Rate limited.');
        return leaving(out)(req);
      },
      'factcheck.outside': leaving(out),
    });
    const d = { gateway, pdf: async () => new Uint8Array(), image: async () => new Uint8Array([1]), save: async (j: HandoutJob) => void saved.push(j) };
    await expect(runHandout(three(), d, 'factcheck')).rejects.toThrow('Rate limited.');
    const stopped = saved.at(-1) ?? three();
    expect(stopped.log.filter((e) => e.stage === 'factcheck' && e.kind === 'call')).toHaveLength(1);
    expect(stopped.verdicts.map((v) => v.claimId)).toEqual(['t1.s1.b2', 't1.check.1']);

    const before = gateway.calls.length;
    await runHandout(stopped, d, 'factcheck');
    expect(gateway.calls.slice(before).map(ids).slice(0, 2)).toEqual([['t1.s1.b1'], ['t1.s1.b1']]);
    expect(gateway.calls.slice(before).flatMap(ids)).not.toContain('t1.s1.b2');
  });
});

describe('a page a fallback writer wrote (#181)', () => {
  const best = PRESETS.find((p) => p.id === 'best')!;
  const GOOGLE = 'generativelanguage.googleapis.com';
  // Replies as each provider's API sends them, so the real gateway picks every model and falls back on a refusal.
  const claudeSays = (data: unknown) => ({
    id: 'msg_1', type: 'message', role: 'assistant', model: 'claude-opus-5-5', content: [{ type: 'text', text: JSON.stringify(data) }],
    stop_reason: 'end_turn', stop_details: null, usage: { input_tokens: 10, output_tokens: 5 },
  });
  const claudeRefuses = { ...claudeSays(''), content: [], stop_reason: 'refusal', stop_details: { type: 'refusal', category: 'bio', explanation: 'Declined.' } };
  const geminiSays = (data: unknown) => ({
    candidates: [{ content: { role: 'model', parts: [{ text: JSON.stringify(data) }] }, finishReason: 'STOP' }],
    usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5, totalTokenCount: 15 },
  });
  const topicPage: TopicPage = { ...page, usmle: null };
  const summary = { pages: [{ title: 'Summary', sections: topicPage.sections, quiz: [topicPage.checks[0]!, topicPage.checks[0]!] }] };
  const hookPick = { hooks: [{ topic: 1, episode: 'House M.D. S1E22', summary: 'House treats Mark, whose stomach pain and normal tests hide a failing brain.' }] };
  const dramas = parseDramas(readFileSync(new URL('../../../../data/dramas/episodes.tsv', import.meta.url), 'utf8'));
  // Each request's own data: the verifier's are Verdicts on the claims it was sent.
  const reply = (body: string) =>
    body.includes('You check') ? verdictsIn(body)
    : body.includes('Write the Summary pages') ? summary
    : body.includes('Return the episodes you use') ? hookPick
    : body.includes('planning a follow-along lecture handout') ? plan
    : topicPage;
  const pagesToWrite: HandoutJob = { ...written(), done: ['inventory', 'plan', 'papers'], pages: [null], issues: [], flags: [] };
  const BOTH: Connections = { anthropic: { apiKey: 'sk-ant-test' }, google: { apiKey: 'AIza-test' } };
  type Options = { layouts?: Measure[]; dramas?: DramaRow[]; until?: Stage; connections?: Connections; answer?: (body: string) => unknown; preset?: Preset };
  const run = (claudeDeclines: (body: string) => boolean, job = pagesToWrite, { layouts = [], dramas, until = 'factcheck', connections = BOTH, answer = reply, preset = best }: Options = {}) => {
    const sent: Array<{ host: string; body: string }> = [];
    const fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
      const host = new URL(input instanceof Request ? input.url : String(input)).host;
      const body = String(init?.body);
      sent.push({ host, body });
      const data = host === GOOGLE ? geminiSays(answer(body)) : claudeDeclines(body) ? claudeRefuses : claudeSays(answer(body));
      return new Response(JSON.stringify(data), { headers: { 'content-type': 'application/json' } });
    };
    const gateway = createGateway({ connections, roles: preset.roles, fallbacks: preset.fallbacks, fetch });
    const measure = async () => layouts.shift() ?? { overflow: [], diagramErrors: [] };
    const done = runHandout(job, { gateway, pdf: async () => new Uint8Array(), image: async () => new Uint8Array([1]), save: async () => {}, measure, ...(dramas ? { dramas } : {}) }, until);
    return { sent, done };
  };
  const writing = (body: string) => body.includes('Write the page for topic');
  const writingAndChecking = (body: string) => writing(body) || body.includes('You check');
  const claimsSent = (body: string) => [...body.matchAll(/- claim ([\w.-]+)/g)].map((m) => m[1]);
  const T1 = ['t1.s1.b1', 't1.s1.b2', 't1.check.1', 't1.x'];
  const SUM = ['sum1.s1.b1', 'sum1.s1.b2', 'sum1.quiz1', 'sum1.quiz2'];
  const NO_OTHER = 'No model from another family could check this; a person must.';
  const standIns = (job: HandoutJob) => job.flags.filter((f) => f.message.endsWith(NO_OTHER)).map((f) => f.claimId).sort();
  /** Which model checked each Claim: "none" for a stand-in. */
  const checkedBy = (job: HandoutJob) => Object.fromEntries(job.verdicts.map((v) => [v.claimId, v.model]));
  const all = (ids: string[], model: string) => Object.fromEntries(ids.map((id) => [id, model]));
  const CLAUDE = 'anthropic:claude-opus-5-5';
  const GEMINI = 'google:gemini-4-carbon';

  it('has a page that Claude declined and Gemini wrote checked by Claude, and the summary Claude wrote from it by no model', async () => {
    const { sent, done } = run(writing);
    const job = await done;
    expect(job.log.filter((e) => e.kind === 'fallback').map((e) => e.message)).toEqual(['Claude Opus 5.5 · high effort declined; Knowsis retried it on Gemini 4 Carbon · high effort.']);
    expect(checkedBy(job)).toEqual({ ...all(T1, CLAUDE), ...all(SUM, 'none') });
    expect(standIns(job)).toEqual([...SUM].sort());
    expect(sent.filter((s) => s.host === GOOGLE && /claim (t1|sum1)\./.test(s.body))).toEqual([]);
  });

  it('has a summary that Claude declined and Gemini wrote from Claude’s page checked by no model, and the page by the Preset’s verifier', async () => {
    const { sent, done } = run((body) => body.includes('Write the Summary pages'));
    const job = await done;
    expect(job.log.filter((e) => e.kind === 'fallback')).toHaveLength(1);
    expect(checkedBy(job)).toEqual({ ...all(T1, GEMINI), ...all(SUM, 'none') });
    expect(standIns(job)).toEqual([...SUM].sort());
    expect(sent.filter((s) => /claim sum1\./.test(s.body))).toEqual([]);
  });

  it('has a hook that Claude declined and Gemini wrote checked by Claude, and every other Claim by the Preset’s verifier', async () => {
    const { done } = run((body) => body.includes('Return the episodes you use'), pagesToWrite, { dramas });
    const job = await done;
    expect(job.hooks.map((h) => h.row.id)).toEqual(['House M.D. S1E22']);
    expect(checkedBy(job)).toEqual({ ...all(T1, GEMINI), ...all(SUM, GEMINI), 't1.hook': CLAUDE });
  });

  it('has no model check any Claim when Gemini wrote the topic plan every page was written from', async () => {
    const { sent, done } = run((body) => body.includes('planning a follow-along lecture handout'), { ...pagesToWrite, done: ['inventory'], pages: [] });
    const job = await done;
    expect(job.log.filter((e) => e.kind === 'fallback').map((e) => e.stage)).toEqual(['plan']);
    expect(checkedBy(job)).toEqual(all([...T1, ...SUM], 'none'));
    expect(sent.filter((s) => s.body.includes('You check'))).toEqual([]);
  });

  it('has no model check a page Gemini wrote from the topic plan Claude wrote, as in a whole run of the Best Preset', async () => {
    const { sent, done } = run(writing, { ...pagesToWrite, done: ['inventory'], pages: [] });
    const job = await done;
    expect(job.log.filter((e) => e.kind !== 'note').map((e) => [e.unit, e.kind, e.model])).toEqual([
      ['plan', 'call', CLAUDE], ['t1', 'fallback', GEMINI], ['t1', 'call', GEMINI], ['sum', 'call', CLAUDE],
    ]);
    expect(checkedBy(job)).toEqual(all([...T1, ...SUM], 'none'));
    expect(sent.filter((s) => s.body.includes('You check'))).toEqual([]);
  });

  it('flags each Claim of that page high, and keeps the publish gate closed, when Claude declines to check it too', async () => {
    const { sent, done } = run(writingAndChecking);
    const job = await done;
    expect(standIns(job)).toEqual([...T1, ...SUM].sort());
    expect(job.flags.every((f) => f.severity === 'high')).toBe(true);
    expect(checkPublishGate(job.flags, job.reviews)).toEqual({ ok: false, blocking: job.flags });
    expect(waitingFor(job)).toBe('review 8 flags');
    expect(jobNumbers(job)).toMatchObject({ checked: 0, flags: 8 });
    expect(sent.filter((s) => s.host === GOOGLE && /claim (t1|sum1)\./.test(s.body))).toEqual([]);

    // A fact-check that runs again asks for the page's Claims again, and only for them; no model may check the summary.
    const again = run(writing, { ...job, done: job.done.filter((s) => s !== 'factcheck') });
    const rechecked = await again.done;
    expect(again.sent.map((s) => [s.host, claimsSent(s.body)])).toEqual([['api.anthropic.com', ['t1.s1.b1', 't1.s1.b2', 't1.check.1']], ['api.anthropic.com', ['t1.x']]]);
    expect(standIns(rechecked)).toEqual([...SUM].sort());
    expect(rechecked.flags.find((f) => f.claimId === 't1.s1.b2')).toMatchObject({ severity: 'high', kind: 'contradicted' });
  });

  it('has no model check a page Gemini wrote and Claude then shortened, nor the summary written from it, and flags each of their Claims high', async () => {
    const { sent, done } = run(writing, pagesToWrite, { layouts: [{ overflow: [1], diagramErrors: [] }] });
    const job = await done;
    expect(job.log.filter((e) => e.kind === 'note').map((e) => e.message)).toEqual(['Topic 1 ran long; the writer shortened it.']);
    expect(sent.filter((s) => /claim (t1|sum1)\./.test(s.body))).toEqual([]);
    expect(standIns(job)).toEqual([...T1, ...SUM].sort());
  });

  it('has no model check any Claim of a Job logged before units existed, when a fallback wrote any of it', async () => {
    const built = await run(writing, pagesToWrite, { until: 'build' }).done;
    const before: HandoutJob = { ...built, log: built.log.map(({ unit: _, ...e }) => e) };
    const { sent, done } = run(() => false, before);
    const job = await done;
    expect(checkedBy(job)).toEqual(all([...T1, ...SUM], 'none'));
    expect(sent).toEqual([]);
  });

  it('has no model check a summary Gemini wrote from a page that Claude wrote before units existed', async () => {
    const paged = await run(() => false, pagesToWrite, { until: 'pages' }).done;
    const resumed: HandoutJob = { ...paged, done: ['inventory', 'plan', 'papers'], summaries: [], log: paged.log.filter((e) => e.unit === 't1').map(({ unit: _, ...e }) => e) };
    const { done } = run((body) => body.includes('Write the Summary pages'), resumed);
    const job = await done;
    expect(job.log.filter((e) => e.kind === 'fallback').map((e) => e.unit)).toEqual(['sum']);
    expect(checkedBy(job)).toEqual({ ...all(T1, GEMINI), ...all(SUM, 'none') });
  });

  // A fact-check that older code began on that Job and stopped: Gemini, which wrote topic 1's page, checked the page's
  // evidence Claims; GPT, which wrote none of the handout, checked t1.x; and one Verdict names its model by id alone.
  const PAGE = T1.slice(0, 3);
  const GPT = 'openai:gpt-6.2-sol';
  const olderCheck = async (shape: (e: HandoutJob['log'][number]) => HandoutJob['log'][number]): Promise<HandoutJob> => {
    const built = await run(writing, pagesToWrite, { until: 'build' }).done;
    const by = (model: string, ids: string[]) => ids.map((claimId) => ({ claimId, verdict: 'supported' as const, model, rationale: 'The page states it.', quote: null, fix: null }));
    return {
      ...built,
      log: [...built.log.map(shape), { at: built.log[0]!.at, stage: 'factcheck', kind: 'call', message: 'Gemini 4 Carbon · high effort answered', model: GEMINI }],
      verdicts: [...by(GEMINI, PAGE), ...by(GPT, ['t1.x']), ...by('gemini-4-carbon', ['sum1.quiz1'])],
    };
  };

  it('asks Claude again for each Claim of the page an older fact-check had Gemini check, keeps GPT’s Verdict, and has no model check the summary', async () => {
    const { sent, done } = run(() => false, await olderCheck((e) => e));
    const job = await done;
    expect(sent.map((s) => [s.host, claimsSent(s.body)])).toEqual([['api.anthropic.com', PAGE]]);
    expect(checkedBy(job)).toEqual({ ...all(PAGE, CLAUDE), 't1.x': GPT, ...all(SUM, 'none') });
    expect(job.flags.find((f) => f.claimId === 't1.s1.b2')).toMatchObject({ severity: 'high', kind: 'contradicted' });
    expect(standIns(job)).toEqual([...SUM].sort());
    expect(factcheckReport(job.verdicts, job.flags, job.reviews)).toMatchObject({ checked: 4, unchecked: 4 });
  });

  it('has no model check a Claim an older fact-check had a family that wrote it check, in a Job logged before units existed', async () => {
    const { sent, done } = run(() => false, await olderCheck(({ unit: _, ...e }) => e));
    const job = await done;
    expect(sent).toEqual([]);
    expect(checkedBy(job)).toEqual({ ...all([...PAGE, ...SUM], 'none'), 't1.x': GPT });
    expect(standIns(job)).toEqual([...PAGE, ...SUM].sort());
    expect(factcheckReport(job.verdicts, job.flags, job.reviews)).toMatchObject({ checked: 1, unchecked: 7 });
    expect(checkPublishGate(job.flags, job.reviews).ok).toBe(false);
  });

  it('has no model check a Claim Gemini wrote by fallback and then checked, under the OpenAI Preset, though GPT answered first, in a Job logged before units existed', async () => {
    // The same handout as older code left it under the OpenAI Preset: GPT took the inventory and the plan, Gemini wrote
    // topic 1's page when GPT declined, GPT wrote the summary, and Gemini, the Preset's verifier, checked the page's
    // evidence Claims before the fact-check stopped. Both families wrote, so neither may check.
    const openai = PRESETS.find((p) => p.id === 'openai')!;
    const NEON = 'google:gemini-4-neon';
    const HYDROGEN = 'google:gemini-4-hydrogen';
    const built = await run(() => false, pagesToWrite, { until: 'build' }).done;
    const at = built.log[0]!.at;
    const log: HandoutJob['log'] = [
      { at, stage: 'inventory', kind: 'call', message: 'GPT-6.2 Sol answered', model: GPT },
      { at, stage: 'plan', kind: 'call', message: 'GPT-6.2 Sol · high effort answered', model: GPT },
      { at, stage: 'pages', kind: 'fallback', message: 'GPT-6.2 Sol · high effort declined; Knowsis retried it on Gemini 4 Neon.', model: NEON },
      { at, stage: 'pages', kind: 'call', message: 'Gemini 4 Neon answered', model: NEON },
      { at, stage: 'pages', kind: 'call', message: 'GPT-6.2 Sol · high effort answered', model: GPT },
      { at, stage: 'factcheck', kind: 'call', message: 'Gemini 4 Hydrogen answered', model: HYDROGEN },
    ];
    const verdicts = PAGE.map((claimId) => ({ claimId, verdict: 'supported' as const, model: HYDROGEN, rationale: 'The page states it.', quote: null, fix: null }));
    const connections = { openai: { apiKey: 'sk-test' }, google: { apiKey: 'AIza-test' } };
    const { sent, done } = run(() => false, { ...built, log, verdicts }, { preset: openai, connections });
    const job = await done;
    expect(sent).toEqual([]);
    expect(checkedBy(job)).toEqual(all([...T1, ...SUM], 'none'));
    expect(checkPublishGate(job.flags, job.reviews).ok).toBe(false);
  });

  it('stops, and says which key to add, when the only model of another family has no Connection', async () => {
    const built = await run(writing, pagesToWrite, { until: 'build' }).done;
    const { sent, done } = run(() => false, built, { connections: { google: { apiKey: 'AIza-test' } } });
    await expect(done).rejects.toMatchObject({ problem: 'missing-key', message: 'Add a Anthropic key in AI connections to use Claude Opus 5.5 · high effort.' });
    expect(sent.flatMap((s) => claimsSent(s.body))).toEqual([]);
  });

  const topics = Array.from({ length: 11 }, (_, t) => ({ title: `The porphyrias, part ${t + 1}`, from: 2 + 2 * t, to: 3 + 2 * t }));
  const texts = source.pages.slice(1, 3).map((p) => p.text);
  const eleven: HandoutJob = {
    ...pagesToWrite,
    source: { ...source, pageCount: 24, pages: Array.from({ length: 24 }, (_, i) => ({ page: i + 1, text: i === 0 || i === 23 ? source.pages[i === 0 ? 0 : 3]!.text : texts[(i - 1) % 2]!, landscape: true })) },
    numbering: decideNumbering(24, new Map(Array.from({ length: 24 }, (_, i) => [i + 1, null] as const))),
    plan: { ...plan, topics, skipped: [{ page: 1, reason: 'Title' }, { page: 24, reason: 'References' }] },
    pages: topics.map(() => null),
  };
  // Each topic's page cites only its own pages.
  const pageOf = (body: string) => {
    const { from, to } = topics[Number(/Write the page for topic (\d+),/.exec(body)![1]) - 1]!;
    const [first, second] = topicPage.sections[0]!.bullets;
    return { ...topicPage, sections: [{ heading: 'Porphyrias', bullets: [{ ...first!, pages: [from] }, { ...second!, pages: [to] }] }], checks: [{ ...topicPage.checks[0]!, pages: [to] }] };
  };
  const elevenReply = (body: string) => (writing(body) ? pageOf(body) : reply(body));
  const ids = (t: number) => T1.map((id) => id.replace('t1.', `t${t}.`));
  const allTopicsBut = (n: number) => topics.flatMap((_, t) => (t + 1 === n ? [] : ids(t + 1)));

  it.each([1, 11])('tells topic %i of eleven from every other topic, so only its Claims and the summary avoid the fallback’s family', async (n) => {
    const { done } = run((body) => body.includes(`Write the page for topic ${n},`), eleven, { answer: elevenReply });
    const job = await done;
    expect(checkedBy(job)).toEqual({ ...all(ids(n), CLAUDE), ...all(allTopicsBut(n), GEMINI), ...all(SUM, 'none') });
  });

  it('has no model check topic 1 of eleven when Gemini shortened the page Claude wrote, nor the summary, and every other topic by the Preset’s verifier', async () => {
    const { done } = run((body) => body.includes('even at the smallest type'), eleven, { answer: elevenReply, layouts: [{ overflow: [1], diagramErrors: [] }] });
    const job = await done;
    expect(job.log.filter((e) => e.kind === 'fallback').map((e) => [e.stage, e.unit])).toEqual([['build', 't1']]);
    expect(checkedBy(job)).toEqual({ ...all([...ids(1), ...SUM], 'none'), ...all(allTopicsBut(1), GEMINI) });
  });
});
