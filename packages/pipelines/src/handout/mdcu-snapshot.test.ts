import { describe, expect, it } from 'vitest';
import { type HandoutJob, handoutHtml, newHandoutJob } from './job.ts';
import { decideNumbering } from './numbering.ts';
import type { PoolItem } from './papers.ts';
import type { TopicPage } from './pages.ts';

// A recorded Job with every part the handout prints: a subject accent, AC items with their years, a Thai stem with its
// gloss, the [USMLE] line, a Hook, Check items, a diagram, the QR cover links and the study layer. Its HTML is pinned
// byte for byte, so a change to where the MDCU values live cannot change what a student receives.
const source = {
  id: 'src',
  name: 'heme_metabolism_2026.pdf',
  pageCount: 6,
  pages: ['Heme metabolism', 'Heme synthesis', 'ALA synthase', 'Acute intermittent porphyria', 'Porphobilinogen deaminase', 'References'].map(
    (text, i) => ({ page: i + 1, text, landscape: true }),
  ),
};
const sections = (heading: string, text: string, pages: number[]) => [{ heading, bullets: [{ text, contrast: 'whereas the skin is spared.', pages }] }];
const topic1: TopicPage = {
  sections: sections('Rate-limiting step', '[[⟨ALA synthase⟩]] needs [[vitamin B6]] & is made in the mitochondrion.', [3]),
  mnemonic: 'm.) Hemes need glycine and succinyl-CoA.',
  lookalike: 'not lead poisoning, which also raises ALA.',
  usmle: 'Attacks follow fasting or CYP inducers.',
  diagram: { title: 'Heme pathway blocks', mermaid: 'flowchart LR\n  ALA --> PBG\n  class PBG dx' },
  checks: [],
  acKey: [
    { id: 'ac-1', answer: 'C', explanation: 'Precursors pile up behind the porphobilinogen deaminase block.', basis: 'key', recallNote: null },
    { id: 'ac-2', answer: 'ALA dehydratase and ferrochelatase', explanation: 'So ALA and protoporphyrin accumulate.', basis: 'handout', recallNote: 'The recalled stem is garbled.' },
  ],
};
const topic2: TopicPage = {
  sections: sections('Porphobilinogen deaminase', 'Deficiency causes [[acute intermittent porphyria]] <b>attacks</b>.', [4, 5]),
  mnemonic: null,
  lookalike: null,
  usmle: null,
  diagram: null,
  checks: [{ stem: 'Which enzyme is deficient in AIP?', options: ['ALA synthase', 'PBG deaminase'], answer: 'B', explanation: 'PBG deaminase is deficient.', pages: [4] }],
  acKey: [],
};
const pool: PoolItem[] = [
  {
    id: 'ac-1', topic: 1, stem: 'Which enzyme is deficient in acute intermittent porphyria?', gloss: null, keyAnswer: 'C', years: ['AC70', 'AC74', 'AC81'],
    options: ['ALA synthase', 'ALA dehydratase', 'Porphobilinogen deaminase', 'Uroporphyrinogen decarboxylase', 'Ferrochelatase'],
    sources: [{ file: 'AC GI mdcu70.pdf', number: '3' }],
  },
  {
    id: 'ac-2', topic: 1, stem: 'สารตะกั่วยับยั้งเอนไซม์ใดบ้างในการสังเคราะห์ heme', gloss: 'Which enzymes of heme synthesis does lead inhibit?',
    keyAnswer: null, years: ['AC73–79'], options: null, sources: [{ file: 'AC73-79 compiled.pdf', number: '12' }],
  },
];
const job = (): HandoutJob => ({
  ...newHandoutJob('job', source, { subject: 'cvs' }),
  done: ['inventory', 'plan', 'papers', 'pages', 'build', 'factcheck'],
  numbering: decideNumbering(6, new Map([[1, null], [2, '2'], [3, '3'], [4, '5'], [5, '6'], [6, '7']])),
  plan: {
    lecture: { title: 'Heme metabolism', course: 'Hematology · Year 2', lecturer: 'Dr. Example', date: '2 Dec 2026' },
    topics: [{ title: 'Heme synthesis', from: 2, to: 3 }, { title: 'The porphyrias', from: 4, to: 5 }],
    skipped: [{ page: 1, reason: 'Title page' }, { page: 6, reason: 'References' }],
  },
  pool,
  pages: [topic1, topic2],
  summaries: [
    {
      title: 'Summary',
      sections: sections('Heme', '[[⟨ALA synthase⟩]] is rate limiting.', [3]),
      quiz: [
        { stem: 'Quiz: Which vitamin does ALA synthase need?', options: null, answer: 'Vitamin B6', explanation: 'It is the cofactor.', pages: [3] },
        { stem: 'Think: Why does fasting trigger an attack?', options: null, answer: 'Less glucose, more ALA synthase', explanation: 'Glucose suppresses it.', pages: [4] },
      ],
    },
  ],
  hooks: [
    {
      topic: 1,
      episode: 'House M.D. S1E22',
      summary: 'House treats Mark, whose stomach pain and normal tests hide a failing brain.',
      row: { id: 'House M.D. S1E22', show: 'House M.D.', season: 1, episode: 22, title: 'Honeymoon', topic: 'Acute intermittent porphyria', case: 'Mark', summary: 'x', link: 'https://example.org' },
    },
  ],
  published: { url: 'https://example.org/heme/', drive: 'https://drive.example.org/folder', at: '2026-12-05T10:00:00.000Z' },
});

describe('the MDCU handout', () => {
  it('renders byte for byte as it did before specialty profiles', async () => {
    const html = handoutHtml(job(), (page) => `slides/${String(page).padStart(3, '0')}.jpg`, { css: '.study { color: #000 }', js: 'window.study = true;' });
    await expect(html).toMatchFileSnapshot('./__snapshots__/mdcu-handout.html');
  });
});
