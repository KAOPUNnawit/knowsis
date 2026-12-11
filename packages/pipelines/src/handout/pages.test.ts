import { readFileSync } from 'node:fs';
import { type GenerateRequest, recordedGateway } from '@knowsis/ai';
import { describe, expect, it } from 'vitest';
import { hookCandidates, parseDramas, pickHooks } from './hooks.ts';
import { type HandoutJob, handoutHtml, newHandoutJob, runHandout } from './job.ts';
import { expectRule } from '../one-fact.fixture.ts';
import { decideNumbering } from './numbering.ts';
import gptOss20bPage from './fixtures/gpt-oss-20b-page-unchecked.json';
import { TopicPage, checkSummaries, checkTopicPage, writeTopicPage } from './pages.ts';
import { JOINS_FACTS } from '../one-fact.ts';
import type { TopicPlan } from './plan.ts';
import type { LectureSource } from './source.ts';

const dramas = parseDramas(readFileSync(new URL('../../../../data/dramas/episodes.tsv', import.meta.url), 'utf8'));
const topic = { title: 'The porphyrias', from: 31, to: 34 };
const page: TopicPage = {
  sections: [
    {
      heading: 'Acute intermittent porphyria',
      bullets: [
        { text: 'Deficiency of [[⟨porphobilinogen deaminase⟩]], so ALA and [[porphobilinogen]] accumulate.', contrast: null, pages: [31] },
        { text: 'Abdominal pain, neuropathy and [[port-wine]] urine', contrast: 'whereas the skin is spared.', pages: [32] },
      ],
    },
    { heading: 'Lead poisoning', bullets: [{ text: 'Inhibits [[⟨ALA dehydratase⟩]] and [[⟨ferrochelatase⟩]].', contrast: null, pages: [34] }] },
  ],
  mnemonic: null,
  lookalike: 'not porphyria cutanea tarda, which blisters sun-exposed skin.',
  usmle: null,
  diagram: null,
  checks: [{ stem: 'Which enzyme is deficient in AIP?', options: ['ALA synthase', 'PBG deaminase'], answer: 'B', explanation: 'PBG deaminase is deficient.', pages: [31] }],
  acKey: [],
};
const bullet = (text: string, pages = [31]) => ({ ...page, sections: [{ heading: 'Acute intermittent porphyria', bullets: [{ text, contrast: null, pages }] }] });

describe('page rules', () => {
  it('passes a page that follows the handout prompt', () => {
    expect(checkTopicPage(page, topic)).toEqual([]);
  });

  it('flags " · " in bullets, contrast, memory aids, Check and AC explanations, and passes the split bullets', () => {
    const joined = (p: TopicPage) => checkTopicPage(p, topic, []).filter((m) => m.includes(' · '));
    const sentence = 'Carotid sinus = [[baroreceptor]] · carotid body = chemoreceptor';
    expect(joined(bullet(sentence))).toEqual([
      `The bullet "${sentence}" joins facts with " · ": "${sentence}". One fact per line; make each fact its own bullet under the same subtopic heading. Write a product or a compound unit with × or an unspaced dot, as in "HR × SV" or "mg·kg⁻¹".`,
    ]);
    expect(joined({ ...page, sections: [{ heading: 'H', bullets: [{ text: 'A [[b]]', contrast: 'whereas x · y', pages: [31] }] }] })).toHaveLength(1);
    expect(joined({ ...page, lookalike: 'a · b', mnemonic: 'c · d', usmle: 'e · f' })).toHaveLength(3);
    expect(joined({ ...page, checks: [{ ...page.checks[0]!, explanation: 'a · b' }] })).toHaveLength(1);
    const item = { id: 'ac-1', topic: 1, stem: 'Q', options: ['A', 'B'], gloss: null, years: ['AC70', 'AC74'], keyAnswer: null, sources: [] };
    const key = { id: 'ac-1', answer: 'A', explanation: 'x · y', basis: 'handout' as const, recallNote: 'p · q' };
    expect(checkTopicPage({ ...page, checks: [], acKey: [key] }, topic, [item as never]).filter((m) => m.includes(' · '))).toHaveLength(2);
    expect(joined(bullet('Carotid sinus = [[baroreceptor]]'))).toEqual([]);
  });

  it('flags " · " between facts in a diagram box, whatever its shape, and in a Check stem, option or answer and an AC answer', () => {
    const joined = (p: TopicPage, items: never[] = []) => checkTopicPage(p, topic, items).filter((m) => m.includes(JOINS_FACTS));
    const mermaid = 'flowchart TD\n  A[Deficiency of PBG deaminase · port-wine urine] --> B(ALA · porphobilinogen)\n  B --> C{"Lead · ferrochelatase"}\n  C --> D[Lead poisoning]';
    expect(joined({ ...page, diagram: { title: 'Heme', mermaid } })).toEqual([
      expect.stringContaining('The diagram box "Deficiency of PBG deaminase · port-wine urine" joins facts'),
      expect.stringContaining('The diagram box "ALA · porphobilinogen" joins facts'),
      expect.stringContaining('The diagram box "Lead · ferrochelatase" joins facts'),
    ]);
    // An arrow's label, a subgraph's title and a comment are not boxes, whatever brackets they hold.
    const notBoxes = 'flowchart TD\n  %% note (ALA · porphobilinogen)\n  subgraph Liver (ALA · porphobilinogen)\n  A [Lead poisoning] -->|inhibits (ALA dehydratase · ferrochelatase)| B[Heme falls]\n  end';
    expect(joined({ ...page, diagram: { title: 'Heme', mermaid: notBoxes } })).toEqual([]);
    const check = page.checks[0]!;
    expect(joined({ ...page, checks: [{ ...check, stem: 'Which enzyme is deficient in AIP · lead poisoning?' }] })).toEqual([expect.stringContaining('The Check stem "Which enzyme is deficient in AIP · lead poisoning?" joins facts')]);
    expect(joined({ ...page, checks: [{ ...check, options: ['ALA synthase · ALA dehydratase', 'PBG deaminase'] }] })).toEqual([expect.stringContaining('An option of "Which enzyme is deficient in AIP?" joins facts')]);
    expect(joined({ ...page, checks: [{ ...check, options: null, answer: 'PBG deaminase · ferrochelatase' }] })).toEqual([expect.stringContaining('The answer to "Which enzyme is deficient in AIP?" joins facts')]);
    const item = { id: 'ac-1', topic: 1, stem: 'Q', options: null, gloss: null, years: ['AC70', 'AC74'], keyAnswer: null, sources: [] };
    const key = { id: 'ac-1', answer: 'PBG deaminase · ferrochelatase', explanation: 'x', basis: 'handout' as const, recallNote: null };
    expect(joined({ ...page, checks: [], acKey: [key] }, [item as never])).toEqual([expect.stringContaining('The answer to AC item ac-1 joins facts')]);
    // An answer that keeps the official key is the key file's text, which the writer must keep as it is.
    const keyed = { ...item, keyAnswer: key.answer, sources: [{ file: 'a', number: '1' }] };
    expect(joined({ ...page, checks: [], acKey: [{ ...key, basis: 'key' }] }, [keyed as never])).toEqual([]);
  });

  it('reads no name: a " · " in a heading or a diagram title is not a problem', () => {
    const named: TopicPage = { ...page, sections: [{ ...page.sections[0]!, heading: 'AIP · lead' }, page.sections[1]!], diagram: { title: 'AIP · lead', mermaid: 'flowchart TD\n  A[PBG deaminase] --> B[Port-wine urine]' } };
    expect(checkTopicPage(named, topic)).toEqual([]);
  });

  it('flags " · " between facts in a summary quiz stem, option or answer', () => {
    const quiz = { stem: 'Which enzyme is deficient in AIP · lead poisoning?', options: ['ALA synthase · ALA dehydratase', 'PBG deaminase'], answer: 'PBG deaminase · ferrochelatase', explanation: 'PBG deaminase is deficient.', pages: [31] };
    expect(checkSummaries([{ title: 'Heme', sections: page.sections, quiz: [quiz, page.checks[0]!] }])).toHaveLength(3);
  });

  it.each([
    ['a citation outside the topic', bullet('ALA rises with [[fasting]] and [[phenobarbital]].', [12]), /cites PDF page 12, outside this topic's pages 31–34/],
    ['a long tape target', bullet('It causes [[severe abdominal pain with nausea and vomiting]].'), /more than five words/],
    ['a target the heading prints', bullet('Seen in [[acute intermittent porphyria]] attacks.'), /already printed in the title or its heading/],
    ['two targets side by side', bullet('Urine turns [[port-wine]] [[on standing]].'), /side by side/],
    ['a bullet that points at the slide', bullet('As shown above, [[PBG]] accumulates.'), /"as shown above"/],
    ['no tape target', bullet('Attacks follow fasting.'), /has no tape target/],
    ['a dose', { ...page, usmle: 'Treat attacks with hemin 4 mg/kg daily.' }, /gives a dose/],
    ['a raw angle bracket in a diagram', { ...page, diagram: { title: 'Blocks', mermaid: 'flowchart LR\n  A["ALA < 2"] --> B' } }, /raw < or >/],
    ['a Check item with options but no letter', { ...page, checks: [{ ...page.checks[0]!, answer: 'PBG deaminase' }] }, /must be one letter/],
    ['no Check items on a topic with no AC items', { ...page, checks: [] }, /no AC items, so it takes one or two Check items/],
    ['a bullet that is only a tape target', bullet('[[porphobilinogen]]'), /"\[\[porphobilinogen\]\]" holds nothing but tape targets/],
    ['a bare tape target that ends in a full stop', bullet('[[porphobilinogen]].'), /holds nothing but tape targets/],
    ['a bare tape target whose only words are its contrast', { ...page, sections: [{ heading: 'Acute intermittent porphyria', bullets: [{ text: '[[porphobilinogen]]', contrast: 'Attacks follow fasting.', pages: [31] }] }] }, /holds nothing but tape targets/],
    ['a bare tape target among bullets that state a fact', { ...page, sections: [{ heading: 'Acute intermittent porphyria', bullets: [{ text: 'ALA rises with [[fasting]] and [[phenobarbital]].', contrast: null, pages: [31] }, { text: '[[porphobilinogen]]', contrast: null, pages: [31] }] }] }, /"\[\[porphobilinogen\]\]" holds nothing but tape targets/],
  ])('catches %s', (_, broken, problem) => {
    expect(checkTopicPage(broken as TopicPage, topic).join('\n')).toMatch(problem);
  });

  it('sends back the page gpt-oss:20b wrote in the #11 run: Check questions as bullets, and tape targets in a section of their own', () => {
    const problems = checkTopicPage(TopicPage.parse(gptOss20bPage), { title: 'Phases of the Cardiac Cycle', from: 4, to: 5 });
    expect(problems).toEqual(expect.arrayContaining([
      expect.stringMatching(/no AC items, so it takes one or two Check items/),
      ...['systole', 'diastole', 'atrial systole', 'isovolumetric contraction', 'ventricular ejection']
        .map((target) => expect.stringContaining(`"[[${target}]]" holds nothing but tape targets`)),
    ]));
  });

  it('accepts a diagram whose arrows use > and line breaks use <br/>', () => {
    const diagram = { title: 'Blocks', mermaid: 'flowchart LR\n  A["ALA<br/>⟨ALA dehydratase⟩"] --> B\n  B -.->|lead inhibits| C\n  class C dx' };
    expect(checkTopicPage({ ...page, diagram }, topic)).toEqual([]);
  });
});

describe('writer', () => {
  const source: LectureSource = {
    id: 's', name: 'heme.pdf', pageCount: 40,
    pages: Array.from({ length: 40 }, (_, i) => ({ page: i + 1, text: `page ${i + 1}`, landscape: true })),
  };
  const numbering = decideNumbering(40, new Map(Array.from({ length: 40 }, (_, i) => [i + 1, String(i + 1)])));
  const topics = [{ title: 'Synthesis', from: 2, to: 30 }, topic];

  it('needs the pictures of a topic whose pages have no text, or only a footer', async () => {
    const pictures = async (texts: string[]) => {
      const gateway = recordedGateway({ 'handout.page': [page, page, page] });
      const pages = source.pages.map((p, i) => ({ ...p, text: texts[(i + 1) % 2]! }));
      await writeTopicPage(gateway, { source: { ...source, pages }, numbering, topics, index: 1, image: async () => new Uint8Array([1]) });
      return gateway.calls[0]!.content.flatMap((p) => (p.type === 'image' ? [p.needed] : []));
    };
    expect(new Set(await pictures(['', ' ']))).toEqual(new Set([true]));
    expect(new Set(await pictures(['MDCU 2026', 'Faculty of Medicine, Chulalongkorn University · MDCU 2026']))).toEqual(new Set([true]));
    const slide = 'Heme is made in the liver and the bone marrow, and ALA synthase is the step that limits its rate.';
    expect(new Set(await pictures(['', slide]))).toEqual(new Set([undefined]));
  });

  it('sends the topic’s pages and the outline, and repairs a page that breaks a rule', async () => {
    const gateway = recordedGateway({ 'handout.page': [bullet('ALA rises with [[fasting]].', [12]), page] });
    const { page: written, problems, answers } = await writeTopicPage(gateway, { source, numbering, topics, index: 1, image: async (p) => new Uint8Array([p]) });
    expect(written).toEqual(page);
    expect(problems).toEqual([]);
    expect(answers).toHaveLength(2);
    const first = gateway.calls[0]!;
    expect(first.role).toBe('writer');
    expect(first.content.filter((p) => p.type === 'image')).toHaveLength(4);
    expect(first.content.at(-1)).toMatchObject({ type: 'text', text: expect.stringContaining('write one or two Check items') });
  });
});

describe('Netflix-based learning hooks', () => {
  it('reads every row of the drama list', () => {
    expect(dramas.length).toBeGreaterThan(400);
    expect(dramas.find((d) => d.id === 'House M.D. S1E22')).toMatchObject({ title: 'Honeymoon', topic: 'Acute intermittent porphyria' });
  });

  it('offers only rows whose whole topic term appears in the topic’s text', () => {
    const [porphyria, lead] = hookCandidates(dramas, [
      'Acute intermittent porphyria: deficiency of porphobilinogen deaminase',
      'Leading causes of anemia in children',
    ]);
    expect(porphyria!.map((d) => d.id)).toContain('House M.D. S1E22');
    expect(lead!.map((d) => d.id)).not.toContain('House M.D. S1E22');
  });

  it('keeps a pick only when it names a candidate row, once per handout and per topic', async () => {
    const row = dramas.find((d) => d.id === 'House M.D. S1E22')!;
    const sentence = 'House examines Stacy Warner’s husband Mark, whose stomach pain and normal tests hide a failing brain.';
    const gateway = recordedGateway({
      'handout.hooks': [
        {
          hooks: [
            { topic: 1, episode: 'House M.D. S1E22', summary: sentence },
            { topic: 2, episode: 'House M.D. S1E22', summary: sentence },
            { topic: 2, episode: 'House M.D. S9E99', summary: sentence },
          ],
        },
      ],
    });
    const { hooks } = await pickHooks(gateway, { titles: ['Porphyrias', 'More porphyrias'], candidates: [[row], [row]] });
    expect(hooks).toHaveLength(1);
    expect(hooks[0]).toMatchObject({ topic: 1, row: { title: 'Honeymoon' } });
  });
});

describe('pages and build Stages', () => {
  const source: LectureSource = {
    id: 'src', name: 'heme_metabolism_2026.pdf', pageCount: 6,
    pages: ['Heme metabolism', 'Heme synthesis', 'ALA synthase', 'Acute intermittent porphyria', 'Porphobilinogen deaminase', 'References']
      .map((text, i) => ({ page: i + 1, text, landscape: true })),
  };
  const plan: TopicPlan = {
    lecture: { title: 'Heme metabolism', course: 'Hematology', lecturer: null, date: null },
    topics: [{ title: 'Heme synthesis', from: 2, to: 3 }, { title: 'The porphyrias', from: 4, to: 5 }],
    skipped: [{ page: 1, reason: 'Title page' }, { page: 6, reason: 'References' }],
  };
  const synthesis: TopicPage = { ...page, lookalike: null, checks: [{ stem: 'Which vitamin does ALA synthase need?', options: null, answer: 'Vitamin B6', explanation: 'It is the cofactor.', pages: [3] }], sections: [{ heading: 'Rate-limiting step', bullets: [{ text: '[[⟨ALA synthase⟩]] needs [[vitamin B6]].', contrast: null, pages: [3] }] }] };
  const porphyrias: TopicPage = { ...page, checks: [{ ...page.checks[0]!, pages: [4] }], sections: [{ heading: 'AIP', bullets: [{ text: 'Deficiency of [[⟨PBG deaminase⟩]] → [[port-wine]] urine.', contrast: null, pages: [4, 5] }] }] };
  const summary = { pages: [{ title: 'Summary', sections: [{ heading: 'Heme', bullets: [{ text: '[[⟨ALA synthase⟩]] is rate limiting.', contrast: null, pages: [3] }] }], quiz: [
    { stem: 'Quiz: Which vitamin does ALA synthase need?', options: null, answer: 'Vitamin B6', explanation: 'It is the cofactor.', pages: [3] },
    { stem: 'Think: Why does fasting trigger an attack?', options: null, answer: 'Less glucose, more ALA synthase', explanation: 'Glucose suppresses it.', pages: [4] },
  ] }] };
  const hook = { hooks: [{ topic: 2, episode: 'House M.D. S1E22', summary: 'House treats Mark, whose stomach pain and normal tests hide a failing brain.' }] };
  const planned = (): HandoutJob => ({
    ...newHandoutJob('job', source, { subject: 'cvs' }),
    done: ['inventory', 'plan', 'papers'],
    numbering: decideNumbering(6, new Map([[1, null], [2, '2'], [3, '3'], [4, '5'], [5, '6'], [6, '7']])),
    plan,
    pages: [null, null],
  });
  const fits = async () => ({ overflow: [], diagramErrors: [] });
  const deps = (replies: Parameters<typeof recordedGateway>[0], extra: object = {}) => {
    const saved: HandoutJob[] = [];
    const gateway = recordedGateway(replies);
    return { gateway, saved, deps: { gateway, pdf: async () => new Uint8Array(), image: async () => new Uint8Array([1]), save: async (j: HandoutJob) => void saved.push(structuredClone(j)), dramas, measure: fits, ...extra } };
  };

  it('writes each topic, saving after each one, then the summaries and a hook from the drama list', async () => {
    const run = deps({ 'handout.page': [synthesis, porphyrias], 'handout.summary': [summary], 'handout.hooks': [hook] });
    const job = await runHandout(planned(), run.deps, 'pages');
    expect(run.saved.slice(0, 2).map((j) => j.pages.map(Boolean))).toEqual([[true, false], [true, true]]);
    expect(job.summaries).toHaveLength(1);
    expect(job.hooks.map((h) => h.row.id)).toEqual(['House M.D. S1E22']);
    const html = handoutHtml(job);
    expect(html).toContain('<b>Netflix-based learning</b> · House M.D. S1E22 “Honeymoon” (Acute intermittent porphyria)');
    expect(html).toContain('<b>Slides 5–6</b> · p. 3');
    expect(html.match(/<section class="page/g)).toHaveLength(4);
  });

  it('sends back an open key line that ends in its own full stop, so the handout prints the answer with one', async () => {
    const item = { id: 'ac-1', topic: 2, stem: 'Which enzyme is deficient in AIP?', options: null, gloss: null, years: ['AC80'], keyAnswer: 'PBG deaminase', sources: [{ file: 'a', number: '1' }] };
    const line = { id: 'ac-1', answer: 'PBG deaminase', explanation: 'Slide 5 names it.', basis: 'key' as const, recallNote: null };
    const stop = { ...porphyrias, checks: [], acKey: [{ ...line, answer: 'PBG deaminase.' }] };
    const run = deps({ 'handout.page': [synthesis, stop, { ...porphyrias, checks: [], acKey: [line] }], 'handout.summary': [summary], 'handout.hooks': [hook] });
    const job = await runHandout({ ...planned(), pool: [item] }, run.deps, 'pages');
    expect(handoutHtml(job)).toContain('<b>1.</b> PBG deaminase. Slide 5 names it.');
    expect(run.gateway.calls.at(2)?.content.at(-1)).toMatchObject({ text: expect.stringContaining('AC item ac-1: write its answer without a closing full stop; the page prints one.') });
  });

  it('tells the page, summary, shorten and hook writers the one-fact rule', async () => {
    const written: HandoutJob = { ...planned(), done: ['inventory', 'plan', 'papers', 'pages'], pages: [synthesis, porphyrias], summaries: summary.pages };
    const layouts = [{ overflow: [2], diagramErrors: [] }, { overflow: [], diagramErrors: [] }];
    const built = deps({ 'handout.shorten': [porphyrias] }, { measure: async () => layouts.shift()! });
    await runHandout(written, built.deps, 'build');
    const run = deps({ 'handout.page': [synthesis, porphyrias], 'handout.summary': [summary], 'handout.hooks': [hook] });
    await runHandout(planned(), run.deps, 'pages');
    expectRule([...run.gateway.calls, ...built.gateway.calls], 'handout.page', 'handout.summary', 'handout.shorten', 'handout.hooks');
  });

  it('takes a shortened page that keeps a " · " the long page already had', async () => {
    const dotted: TopicPage = { ...porphyrias, sections: [{ heading: 'AIP', bullets: [{ text: 'Deficiency of [[⟨PBG deaminase⟩]] · [[port-wine]] urine.', contrast: null, pages: [4, 5] }] }] };
    const written: HandoutJob = { ...planned(), done: ['inventory', 'plan', 'papers', 'pages'], pages: [synthesis, dotted], summaries: summary.pages };
    const shorter: TopicPage = { ...dotted, lookalike: null };
    const layouts = [{ overflow: [2], diagramErrors: [] }, { overflow: [], diagramErrors: [] }];
    const run = deps({ 'handout.shorten': [shorter] }, { measure: async () => layouts.shift()! });
    const built = await runHandout(written, run.deps, 'build');
    expect(built.pages[1]).toEqual(shorter);
    expect(built.issues).toEqual([]);
  });

  it('takes a shortened page that rewords the bullet a " · " contrast of the long page hangs on', async () => {
    const bullet = { text: 'Deficiency of [[⟨PBG deaminase⟩]] → [[port-wine]] urine.', contrast: 'whereas PCT blisters skin · spares the gut.', pages: [4, 5] };
    const dotted: TopicPage = { ...porphyrias, sections: [{ heading: 'AIP', bullets: [bullet] }] };
    const written: HandoutJob = { ...planned(), done: ['inventory', 'plan', 'papers', 'pages'], pages: [synthesis, dotted], summaries: summary.pages };
    const shorter: TopicPage = { ...dotted, sections: [{ heading: 'AIP', bullets: [{ ...bullet, text: 'Lack of [[⟨PBG deaminase⟩]] → [[port-wine]] urine.' }] }] };
    const layouts = [{ overflow: [2], diagramErrors: [] }, { overflow: [], diagramErrors: [] }];
    const run = deps({ 'handout.shorten': [shorter] }, { measure: async () => layouts.shift()! });
    const built = await runHandout(written, run.deps, 'build');
    expect(built.pages[1]).toEqual(shorter);
    expect(built.issues).toEqual([]);
  });

  it('takes a shortened page that keeps a citation problem the long page already had', async () => {
    const outside: TopicPage = { ...porphyrias, sections: [{ heading: 'AIP', bullets: [{ text: 'Deficiency of [[⟨PBG deaminase⟩]] → [[port-wine]] urine.', contrast: null, pages: [12] }] }] };
    const written: HandoutJob = { ...planned(), done: ['inventory', 'plan', 'papers', 'pages'], pages: [synthesis, outside], summaries: summary.pages };
    const shorter: TopicPage = { ...outside, lookalike: null };
    const layouts = [{ overflow: [2], diagramErrors: [] }, { overflow: [], diagramErrors: [] }];
    const run = deps({ 'handout.shorten': [shorter] }, { measure: async () => layouts.shift()! });
    const built = await runHandout(written, run.deps, 'build');
    expect(built.pages[1]).toEqual(shorter);
    expect(built.issues).toEqual([]);
  });

  it('takes no shortened page that adds a dotted line, swaps one for another, or copies one, when the long page already had a " · "', async () => {
    const old = { text: 'Deficiency of [[⟨PBG deaminase⟩]] · [[port-wine]] urine.', contrast: null, pages: [4, 5] };
    const dotted: TopicPage = { ...porphyrias, sections: [{ heading: 'AIP', bullets: [old] }] };
    const written: HandoutJob = { ...planned(), done: ['inventory', 'plan', 'papers', 'pages'], pages: [synthesis, dotted], summaries: summary.pages };
    const added: TopicPage = { ...dotted, lookalike: null, sections: [{ heading: 'AIP', bullets: [old, { text: 'Attacks follow fasting · ALA synthase is induced.', contrast: null, pages: [4] }] }] };
    const swapped: TopicPage = { ...dotted, lookalike: null, sections: [{ heading: 'AIP', bullets: [added.sections[0]!.bullets[1]!] }] };
    const copied: TopicPage = { ...dotted, lookalike: null, sections: [{ heading: 'AIP', bullets: [old, old] }] };
    for (const reply of [added, swapped, copied]) {
      const run = deps({ 'handout.shorten': [reply, reply] }, { measure: async () => ({ overflow: [2], diagramErrors: [] }) });
      const built = await runHandout(written, run.deps, 'build');
      expect(built.pages[1]).toEqual(dotted);
      expect(built.issues).toEqual([{ stage: 'build', topic: 2, message: 'Topic 2 is still too long for one A4 page.' }]);
    }
  });

  it('takes no shortened page whose AC key line joins facts with " · "', async () => {
    const item = { id: 'ac-1', topic: 2, stem: 'Which enzyme is deficient in AIP?', options: null, gloss: null, years: ['AC80'], keyAnswer: 'PBG deaminase', sources: [{ file: 'a', number: '1' }] };
    const line = { id: 'ac-1', answer: 'PBG deaminase', explanation: 'Slide 5 names it.', basis: 'key' as const, recallNote: null };
    const keyed: TopicPage = { ...porphyrias, checks: [], acKey: [line] };
    const joined: TopicPage = { ...keyed, lookalike: null, acKey: [{ ...line, explanation: 'Slide 5 names the enzyme · slide 4 shows the urine.' }] };
    const written: HandoutJob = { ...planned(), done: ['inventory', 'plan', 'papers', 'pages'], pool: [item], pages: [synthesis, keyed], summaries: summary.pages };
    const run = deps({ 'handout.shorten': [joined, joined] }, { measure: async () => ({ overflow: [2], diagramErrors: [] }) });
    const built = await runHandout(written, run.deps, 'build');
    expect(built.pages[1]).toEqual(keyed);
  });

  it('sends a summary page that joins facts with " · " back to its writer, and records an issue when the last attempt still joins them', async () => {
    const joined = { pages: [{ ...summary.pages[0]!, sections: [{ heading: 'Heme', bullets: [{ text: '[[⟨ALA synthase⟩]] is rate limiting · needs [[vitamin B6]].', contrast: null, pages: [3] }] }] }] };
    const quizJoined = { pages: [{ ...summary.pages[0]!, quiz: [{ ...summary.pages[0]!.quiz[0]!, explanation: 'It is the cofactor · it is made from B6.' }, summary.pages[0]!.quiz[1]!] }] };
    const fixed = deps({ 'handout.page': [synthesis, porphyrias], 'handout.summary': [joined, quizJoined, summary], 'handout.hooks': [hook] });
    const job = await runHandout(planned(), fixed.deps, 'pages');
    const asked = fixed.gateway.calls.filter((c) => c.task === 'handout.summary');
    expect(asked).toHaveLength(3);
    expect(JSON.stringify(asked[1]!.content)).toContain('The bullet \\"[[⟨ALA synthase⟩]] is rate limiting · needs [[vitamin B6]].\\" joins facts with \\" · \\"');
    expect(JSON.stringify(asked[1]!.content)).toContain(`Your last pages:\\n${JSON.stringify(JSON.stringify(joined)).slice(1, -1)}`);
    expect(JSON.stringify(asked[2]!.content)).toContain('The explanation for \\"Quiz: Which vitamin does ALA synthase need?\\" joins facts with');
    expect(job.summaries).toEqual(summary.pages);
    expect(job.issues).toEqual([]);
    const stuck = deps({ 'handout.page': [synthesis, porphyrias], 'handout.summary': [joined, joined, joined], 'handout.hooks': [hook] });
    const left = await runHandout(planned(), stuck.deps, 'pages');
    expect(stuck.gateway.calls.filter((c) => c.task === 'handout.summary')).toHaveLength(3);
    expect(left.summaries).toEqual(joined.pages);
    expect(left.issues).toHaveLength(1);
    expect(left.issues[0]).toMatchObject({ stage: 'pages', message: expect.stringMatching(/^Summary pages: The bullet .* joins facts with " · "/) });
    expect(left.issues[0]).not.toHaveProperty('topic');
  });

  it('resumes the pages Stage at the first topic still unwritten', async () => {
    const half = { ...planned(), pages: [synthesis, null] };
    const run = deps({ 'handout.page': [porphyrias], 'handout.summary': [summary], 'handout.hooks': [hook] });
    await runHandout(half, run.deps, 'pages');
    const writes = run.gateway.calls.filter((c) => c.task === 'handout.page');
    expect(writes).toHaveLength(1);
    expect(writes[0]!.content.at(-1)).toMatchObject({ text: expect.stringContaining('topic 2, "The porphyrias"') });
  });

  it('shortens a page that overflows A4, then checks the layout again', async () => {
    const written: HandoutJob = { ...planned(), done: ['inventory', 'plan', 'papers', 'pages'], pages: [synthesis, porphyrias], summaries: summary.pages };
    const shorter: TopicPage = { ...porphyrias, lookalike: null };
    const layouts = [{ overflow: [2], diagramErrors: [] }, { overflow: [], diagramErrors: [] }];
    const run = deps({ 'handout.shorten': [shorter] }, { measure: async () => layouts.shift()! });
    const job = await runHandout(written, run.deps, 'build');
    expect(job.pages[1]).toEqual(shorter);
    expect(job.issues).toEqual([]);
    expect(job.log.find((e) => e.kind === 'note')?.message).toBe('Topic 2 ran long; the writer shortened it.');
  });

  it('takes no shortened page that joins facts with " · ": the checked page stays, and a clean shortening is still taken', async () => {
    const written: HandoutJob = { ...planned(), done: ['inventory', 'plan', 'papers', 'pages'], pages: [synthesis, porphyrias], summaries: summary.pages };
    const merged: TopicPage = { ...porphyrias, sections: [{ heading: 'AIP', bullets: [{ text: 'Deficiency of [[⟨PBG deaminase⟩]] · [[port-wine]] urine.', contrast: null, pages: [4, 5] }] }] };
    const clean: TopicPage = { ...porphyrias, lookalike: null };
    const stays = deps({ 'handout.shorten': [merged, merged] }, { measure: async () => ({ overflow: [2], diagramErrors: [] }) });
    const kept = await runHandout(written, stays.deps, 'build');
    expect(kept.pages[1]).toEqual(porphyrias);
    expect(kept.issues).toEqual([{ stage: 'build', topic: 2, message: 'Topic 2 is still too long for one A4 page.' }]);
    const layouts = [{ overflow: [2], diagramErrors: [] }, { overflow: [2], diagramErrors: [] }, { overflow: [], diagramErrors: [] }];
    const retry = deps({ 'handout.shorten': [merged, clean] }, { measure: async () => layouts.shift()! });
    const taken = await runHandout(written, retry.deps, 'build');
    expect(taken.pages[1]).toEqual(clean);
    expect(taken.issues).toEqual([]);
    expect(JSON.stringify(retry.gateway.calls[0]!.content)).toContain('never join facts with \\" · \\"');
  });

  it('keeps a page that stays too long as an issue after two shortenings', async () => {
    const written: HandoutJob = { ...planned(), done: ['inventory', 'plan', 'papers', 'pages'], pages: [synthesis, porphyrias], summaries: summary.pages };
    const run = deps({ 'handout.shorten': (req: GenerateRequest<unknown>) => JSON.parse(String((req.content[0] as { text: string }).text.split('\n\n').at(-1))) }, { measure: async () => ({ overflow: [2], diagramErrors: [] }) });
    const job = await runHandout(written, run.deps, 'build');
    expect(job.issues).toEqual([{ stage: 'build', topic: 2, message: 'Topic 2 is still too long for one A4 page.' }]);
    expect(run.gateway.calls.filter((c) => c.task === 'handout.shorten')).toHaveLength(2);
  });

  it('leaves out a diagram that does not render', async () => {
    const withDiagram = { ...porphyrias, diagram: { title: 'Blocks', mermaid: 'flowchart LR\n  A --> B' } };
    const written: HandoutJob = { ...planned(), done: ['inventory', 'plan', 'papers', 'pages'], pages: [synthesis, withDiagram], summaries: summary.pages };
    const layouts = [{ overflow: [], diagramErrors: [2] }, { overflow: [], diagramErrors: [] }];
    const run = deps({}, { measure: async () => layouts.shift()! });
    const job = await runHandout(written, run.deps, 'build');
    expect(job.pages[1]!.diagram).toBeNull();
    expect(job.log.some((e) => e.message === 'Topic 2: the diagram did not render, so it was left out.')).toBe(true);
  });
});
