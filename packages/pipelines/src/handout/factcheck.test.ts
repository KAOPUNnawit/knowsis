import { type GenerateRequest, PRESETS, familyOf, recordedGateway } from '@knowsis/ai';
import { describe, expect, it } from 'vitest';
import { HandoutJob, jobClaims, newHandoutJob, runHandout } from './job.ts';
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
const verdictsFor = (req: GenerateRequest<unknown>) => {
  const ids = [...JSON.stringify(req.content).matchAll(/claim ([\w.-]+)/g)].map((m) => m[1]!);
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

  it('asks again for a claim the verifier gave no verdict on', async () => {
    const { gateway, deps: d } = deps();
    const skipped = { claimId: 't1.s1.b1', verdict: 'uncertain' as const, model: 'google:gemini-4-carbon', rationale: 'The verifier returned no verdict for this claim.', quote: null, fix: null };
    const job = await runHandout({ ...written(), verdicts: [skipped] }, d, 'factcheck');
    expect(JSON.stringify(gateway.calls[0]!.content)).toContain('claim t1.s1.b1');
    expect(job.verdicts.filter((v) => v.claimId === 't1.s1.b1').map((v) => v.verdict)).toEqual(['supported']);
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
