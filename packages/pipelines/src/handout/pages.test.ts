import { readFileSync } from 'node:fs';
import { type GenerateRequest, recordedGateway } from '@synapse/ai';
import { describe, expect, it } from 'vitest';
import { hookCandidates, parseDramas, pickHooks } from './hooks.ts';
import { decideNumbering } from './numbering.ts';
import { type TopicPage, checkTopicPage, writeTopicPage } from './pages.ts';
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
};
const bullet = (text: string, pages = [31]) => ({ ...page, sections: [{ heading: 'Acute intermittent porphyria', bullets: [{ text, contrast: null, pages }] }] });

describe('page rules', () => {
  it('passes a page that follows the handout prompt', () => {
    expect(checkTopicPage(page, topic)).toEqual([]);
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
  ])('catches %s', (_, broken, problem) => {
    expect(checkTopicPage(broken as TopicPage, topic).join('\n')).toMatch(problem);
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
