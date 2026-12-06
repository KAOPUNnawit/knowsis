import { recordedGateway } from '@knowsis/ai';
import { MDCU_MEDICINE, type SpecialtyProfile } from '@knowsis/core';
import { describe, expect, it } from 'vitest';
import type { DramaRow } from './hooks.ts';
import { HandoutJob, handoutHtml, jobClaims, newHandoutJob, runHandout } from './job.ts';
import { decideNumbering } from './numbering.ts';
import type { TopicPage } from './pages.ts';
import { paperYear } from './papers.ts';

// A test-only profile with placeholder labels, to prove that a Job follows its profile and MDCU is the default.
const other: SpecialtyProfile = {
  id: 'test-field',
  name: 'Test field',
  subjects: [{ id: 'alpha', name: 'Alpha block', accent: '#112233', soft: '#f1f2f3' }],
  exam: { label: 'PBL', heading: 'PBL practice', fileNames: ['PBL', 'cohort'] },
  hooks: { heading: 'Case stories' },
  boardNote: '[BOARD]',
};
const source = { id: 'src', name: 'heme.pdf', pageCount: 3, pages: ['Heme', 'Acute intermittent porphyria: PBG deaminase deficiency', 'References'].map((text, i) => ({ page: i + 1, text, landscape: true })) };
const page: TopicPage = {
  sections: [{ heading: 'Porphyrias', bullets: [{ text: 'Deficiency of [[⟨PBG deaminase⟩]].', contrast: null, pages: [2] }] }],
  mnemonic: null, lookalike: null, usmle: 'Attacks follow fasting.', diagram: null, checks: [],
  acKey: [{ id: 'q1', answer: 'A', explanation: 'PBG deaminase.', basis: 'handout', recallNote: null }],
};
const row: DramaRow = { id: 'House M.D. S1E22', show: 'House M.D.', season: 1, episode: 22, title: 'Honeymoon', topic: 'Acute intermittent porphyria', case: 'Mark', summary: 'A failing brain.', link: '' };
const written = (profile?: SpecialtyProfile): HandoutJob => ({
  ...newHandoutJob('job', source, { ...(profile ? { profile, subject: 'alpha' } : {}) }),
  done: ['inventory', 'plan', 'papers'],
  numbering: decideNumbering(3, new Map([[1, null], [2, '2'], [3, '3']])),
  plan: { lecture: null, topics: [{ title: 'The porphyrias', from: 2, to: 2 }], skipped: [{ page: 1, reason: 'Title' }, { page: 3, reason: 'References' }] },
  pool: [{ id: 'q1', topic: 1, stem: 'Which enzyme is deficient?', options: ['A', 'B'], gloss: null, years: [`${profile?.exam.label ?? 'AC'}72`], keyAnswer: null, sources: [{ file: 'f', number: '1' }] }],
  pages: [page],
  summaries: [{ title: 'Summary', sections: page.sections, quiz: [{ stem: 'Quiz: one?', options: null, answer: 'One', explanation: 'Slide.', pages: [2] }, { stem: 'Think: two?', options: null, answer: 'Two', explanation: 'Slide.', pages: [2] }] }],
  hooks: [{ topic: 1, episode: row.id, summary: 'House treats Mark, whose stomach pain hides a failing brain.', row }],
});

describe('Specialty profile in a handout Job', () => {
  it('is MDCU medicine for a Job saved before profiles existed', () => {
    const { profile: _, ...saved } = JSON.parse(JSON.stringify(written()));
    expect(HandoutJob.parse(saved).profile).toEqual(MDCU_MEDICINE);
  });

  it('refuses an imported Job whose profile is broken, and names the field', () => {
    const broken = JSON.parse(JSON.stringify(written(other)));
    broken.profile.exam.label = 'PBL2';
    expect(HandoutJob.safeParse(broken).error?.issues[0]?.path).toEqual(['profile', 'exam', 'label']);
  });

  it('prints the profile’s colours and labels when the Job was made with another profile, and MDCU’s otherwise', () => {
    const mdcu = handoutHtml(written());
    expect(mdcu).toContain('<h3>AC-based learning</h3>');
    expect(mdcu).toContain('<b>Netflix-based learning</b> · House M.D. S1E22');
    const html = handoutHtml(written(other));
    expect(html).toContain('body[data-subject="alpha"] { --accent: #112233; --accent-soft: #f1f2f3 }');
    expect(html).toContain('<h3>PBL practice</h3>');
    expect(html).toContain('<span class="src">PBL72</span>');
    expect(html).toContain('<b>Case stories</b> · House M.D. S1E22');
    expect(html).toContain('<p>[BOARD] Attacks follow fasting.</p>');
    expect(html).toContain('1 past-paper item from PBL72');
  });

  it('names the profile’s labels on the Flags of the Review screen', () => {
    expect(jobClaims(written(other)).map((c) => c.label)).toEqual(
      expect.arrayContaining(['Topic 1, [BOARD] line', 'Topic 1, PBL item (PBL72)', 'Topic 1, Case stories (House M.D. S1E22)']),
    );
    expect(jobClaims(written()).map((c) => c.label)).toEqual(expect.arrayContaining(['Topic 1, [USMLE] line', 'Topic 1, AC item (AC72)']));
  });

  it('asks for Hooks only when the profile has a Hook source', async () => {
    const ask = async (profile?: SpecialtyProfile) => {
      const gateway = recordedGateway({ 'handout.hooks': [{ hooks: [] }] });
      const job = { ...written(profile), hooks: [] };
      await runHandout(job, { gateway, pdf: async () => new Uint8Array(), image: async () => new Uint8Array([1]), save: async () => {}, dramas: [row] }, 'pages');
      return gateway.calls.filter((c) => c.task === 'handout.hooks').length;
    };
    expect(await ask()).toBe(1);
    expect(await ask({ ...other, hooks: null })).toBe(0);
  });
});

describe('class years in file names', () => {
  it('reads the prefixes and writes the label of the profile', () => {
    expect(paperYear('PBL GI MCQs.pdf', 'Y1/cohort72', other.exam)).toBe('PBL72');
    expect(paperYear('PBL73-79 compiled.pdf', '', other.exam)).toBe('PBL73–79');
    expect(paperYear('AC GI mdcu72.pdf', '', other.exam)).toBeNull();
    expect(paperYear('AC GI mdcu72.pdf', '')).toBe('AC72');
  });

  it('lets a short prefix start only a word, so another name that ends in it is not a year', () => {
    expect(paperYear('cmd72.pdf', '')).toBeNull();
    expect(paperYear('GI -md70.pdf', '')).toBe('AC70');
  });
});
