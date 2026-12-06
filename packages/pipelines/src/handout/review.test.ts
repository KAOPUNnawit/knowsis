import type { Flag, Review } from '@knowsis/core';
import { describe, expect, it } from 'vitest';
import { type HandoutJob, handoutHtml, newHandoutJob } from './job.ts';
import { decideNumbering } from './numbering.ts';
import type { TopicPage } from './pages.ts';
import { applyReview, keepTargets, openFlags, reviewReport } from './review.ts';

const page: TopicPage = {
  sections: [{ heading: 'Porphyrias', bullets: [
    { text: '[[Porphyria cutanea tarda]]: deficiency of [[⟨ALA dehydratase⟩]] → photosensitive blistering.', contrast: null, pages: [3] },
    { text: 'Lead inhibits [[⟨ALA dehydratase⟩]].', contrast: 'whereas iron deficiency does not.', pages: [3] },
  ] }],
  mnemonic: null, lookalike: 'not AIP, which spares the skin.', usmle: null, diagram: null,
  checks: [{ stem: 'Which enzyme is deficient in PCT?', options: null, answer: 'UROD', explanation: 'Slide 3.', pages: [3] }],
  acKey: [],
};
const flags: Flag[] = [
  { id: 'flag-t1.s1.b1', origin: 'verifier', severity: 'high', kind: 'contradicted', message: 'Slide 3 names UROD.', claimId: 't1.s1.b1', suggestion: 'Porphyria cutanea tarda: deficiency of ⟨uroporphyrinogen decarboxylase⟩ → photosensitive blistering.' },
  { id: 'flag-t1.x', origin: 'verifier', severity: 'medium', kind: 'uncertain', message: 'Hard to check.', claimId: 't1.x' },
  { id: 'flag-rule-build-1', origin: 'rule', severity: 'low', kind: 'layout', message: 'Topic 1 is still too long for one A4 page.' },
];
const job = (): HandoutJob => ({
  ...newHandoutJob('job', { id: 'src', name: 'heme.pdf', pageCount: 4, pages: [1, 2, 3, 4].map((p) => ({ page: p, text: `page ${p}`, landscape: true })) }),
  done: ['inventory', 'plan', 'papers', 'pages', 'build', 'factcheck'],
  numbering: decideNumbering(4, new Map([[1, null], [2, '2'], [3, '3'], [4, '4']])),
  plan: { lecture: { title: 'Heme metabolism', course: null, lecturer: null, date: null }, topics: [{ title: 'The porphyrias', from: 2, to: 3 }], skipped: [{ page: 1, reason: 'Title' }, { page: 4, reason: 'References' }] },
  pages: [page],
  flags,
});
const at = '2026-12-05T10:00:00.000Z';
const review = (flagId: string, decision: 'approve' | 'reject'): Review => ({ flagId, decision, reviewer: 'Tutor Ploy', at });

describe('reviews', () => {
  it('keeps tape targets whose words survive the fix', () => {
    expect(keepTargets(page.sections[0]!.bullets[0]!.text, flags[0]!.suggestion!)).toBe(
      '[[Porphyria cutanea tarda]]: deficiency of ⟨uroporphyrinogen decarboxylase⟩ → photosensitive blistering.',
    );
  });

  it('keeps a tape target on the same occurrence of its word when the fix repeats the word', () => {
    expect(keepTargets('[[ALA synthase]] is the rate-limiting enzyme of heme synthesis.', 'ALA synthase is the rate-limiting enzyme; heme represses ALA synthase.')).toBe(
      '[[ALA synthase]] is the rate-limiting enzyme; heme represses ALA synthase.',
    );
    expect(keepTargets('ALA synthase is rate-limiting; heme represses [[ALA synthase]].', 'ALA synthase is the rate-limiting enzyme; heme represses ALA synthase.')).toBe(
      'ALA synthase is the rate-limiting enzyme; heme represses [[ALA synthase]].',
    );
  });

  it('writes an approved fix into the page and re-renders it', () => {
    const next = applyReview(job(), review('flag-t1.s1.b1', 'approve'));
    expect(next.pages[0]!.sections[0]!.bullets[0]!.text).toContain('⟨uroporphyrinogen decarboxylase⟩');
    const html = handoutHtml(next);
    expect(html).toContain('deficiency of ⟨uroporphyrinogen decarboxylase⟩ → photosensitive blistering.');
    expect(html).not.toContain('⟨ALA dehydratase⟩</span> → photosensitive');
  });

  it('writes an edit where the Claim sits, and leaves the page alone on a rejection', () => {
    const edited = applyReview(job(), { flagId: 'flag-t1.x', decision: 'edit', editedText: 'not acute intermittent porphyria, which spares the skin.', reviewer: 'Tutor Ploy', at });
    expect(edited.pages[0]!.lookalike).toBe('not acute intermittent porphyria, which spares the skin.');
    const rejected = applyReview(job(), review('flag-t1.s1.b1', 'reject'));
    expect(rejected.pages).toEqual(job().pages);
    expect(rejected.reviews).toHaveLength(1);
  });

  it('opens the publish gate once every high Flag has a Review, and keeps the latest decision', () => {
    let next = applyReview(job(), review('flag-t1.x', 'approve'));
    expect(next.done).not.toContain('review');
    next = applyReview(next, review('flag-t1.s1.b1', 'reject'));
    expect(next.done).toContain('review');
    next = applyReview(next, review('flag-t1.s1.b1', 'approve'));
    expect(next.reviews.filter((r) => r.flagId === 'flag-t1.s1.b1').map((r) => r.decision)).toEqual(['approve']);
  });

  it('lists open Flags high first', () => {
    const next = applyReview(job(), review('flag-t1.x', 'approve'));
    expect(openFlags(next).map((f) => f.id)).toEqual(['flag-t1.s1.b1', 'flag-rule-build-1']);
  });

  it('reports every Flag with its decision, reviewer and the text on the page now', () => {
    const next = applyReview(applyReview(job(), review('flag-t1.s1.b1', 'approve')), review('flag-rule-build-1', 'reject'));
    const md = reviewReport(next, { writer: 'Claude Opus 5.5', verifier: 'Gemini 4 Carbon' });
    expect(md).toContain('# Fact-check report: Heme metabolism');
    expect(md).toContain('Publish gate: open.');
    expect(md).toMatch(/\| 1 \| high \| contradicted \| Topic 1, “Porphyrias” \| Slide 3 names UROD\. \| Approved the fix \| Tutor Ploy \| 2026-12-05 10:00 \| Porphyria cutanea tarda: deficiency of ⟨uroporphyrinogen decarboxylase⟩/);
    expect(md).toContain('| 2 | medium | uncertain | Topic 1, lookalike | Hard to check. | Not reviewed |');
    expect(md).toContain('| 3 | low | layout | rule | Topic 1 is still too long for one A4 page. | Rejected the flag | Tutor Ploy |');
  });
});
