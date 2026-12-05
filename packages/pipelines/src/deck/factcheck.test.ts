import { type GenerateRequest, recordedGateway } from '@synapse/ai';
import { checkPublishGate, type Review } from '@synapse/core';
import { describe, expect, it } from 'vitest';
import type { LectureSource } from '../handout/source.ts';
import { applyDeckReview, deckClaims, deckRawText } from './factcheck.ts';
import { type DeckJob, deckDoc, newDeckJob, runDeck } from './job.ts';

const reg: LectureSource = {
  id: 'reg', name: 'Regulation of BP.pdf', pageCount: 2,
  pages: ['Regulation of blood pressure', 'Baroreceptor reflex: carotid sinus (CN IX), aortic arch (CN X) → NTS'].map((text, i) => ({ page: i + 1, text, landscape: true })),
};
const card = {
  id: 'R-C1',
  title: 'The pressure reflex arc',
  lines: ['## Afferent limb', '> BP ↑ → carotid sinus ({{CN IX}}) → {{NTS}}', '! the sinus is a {{baroreceptor}}', '@F1', '| Site | Nerve |', '| carotid sinus | {{CN IX}} |', '| aortic arch | CN IX |'],
  figures: [{ page: 2, caption: 'The arc' }],
};
const STEM = 'Which nerve carries the carotid sinus afferents?';
const layered = (): DeckJob => ({
  ...newDeckJob('f1', [reg], { course: 'CVS I', brand: 'Peer support 82' }),
  done: ['plan', 'cards', 'papers', 'answers', 'layers'],
  plan: { sections: [{ id: 'R', short: 'Regulation', title: 'Regulation of blood pressure', kind: 'Lecture', blurb: 'Reflexes.', source: 'reg', from: 1, to: 2 }] },
  cards: [[card]],
  pool: [
    { id: 'ac-1', topic: 1, stem: STEM, options: ['Vagus', 'Glossopharyngeal'], gloss: null, years: ['AC70'], keyAnswer: null, sources: [{ file: 'p', number: '1' }] },
    { id: 'ac-2', topic: 1, stem: 'Where does the reflex integrate?', options: null, gloss: null, years: ['AC71'], keyAnswer: null, sources: [{ file: 'p', number: '2' }] },
  ],
  answers: [[
    { id: 'ac-1', answer: 'A', explanation: 'The vagus carries it.', basis: 'handout', recallNote: 'The recalled stem may have named the aortic arch.', core: true },
    { id: 'ac-2', answer: 'answer uncertain', explanation: 'Not settled.', basis: 'uncertain', recallNote: null, core: false },
  ]],
  layers: [{
    big: 'ความดันขึ้น → baroreceptor ส่งสัญญาณ → ปรับกลับ',
    traps: ['carotid body ไม่ใช่ baroreceptor'],
    open: 'Today we follow one reflex.',
    summary: ['Stretch drives the reflex.'],
    cards: [{
      id: 'R-C1', keyPoints: ['sinus ใช้ CN IX'], explain: ['<b>Baroreflex</b> BP ↑ → vagus ↑ → HR ลดลง'],
      notes: [{ text: 'เปรียบเหมือน thermostat', settled: true }, { text: 'อาจเป็นเพราะ vagal tone สูงขณะพัก', settled: false }, { text: 'atropine 0.5 mg IV เมื่อ HR ต่ำ', settled: true }],
      diagram: null, say: 'Follow the arrows from stretch to heart rate.',
    }],
    questions: [{ id: 'R1', bullets: ['carotid sinus nerve มาจาก CN IX'], say: 'Which nerve is it?' }, { id: 'R2', bullets: ['ยังสรุปไม่ได้'], say: null }],
  }],
  issues: [{ stage: 'cards', section: 'R', message: 'Card R-C1 has 9 blanks; give it 3 to 8, on the key ideas only.' }],
});

type Verdict = { verdict: string; fix?: string };
/** A verifier that answers every claim in the request: supported, unless the test says otherwise. */
const verifier = (verdicts: Record<string, Verdict>) => (request: GenerateRequest<unknown>) => {
  const text = request.content.flatMap((p) => (p.type === 'text' ? [p.text] : [])).join('\n');
  const ids = [...text.matchAll(/^- claim ([^\s:]+)/gm)].map((m) => m[1]!);
  return { verdicts: ids.map((id) => ({ claim: id, verdict: verdicts[id]?.verdict ?? 'supported', rationale: 'Checked against the slide.', quote: null, fix: verdicts[id]?.fix ?? null })) };
};
const VERDICTS: Record<string, Verdict> = {
  'R-C1.l2': { verdict: 'contradicted', fix: 'BP ↑ → carotid sinus (CN IX) → NTS → vagus ↑ (card “The pressure reflex arc”, under “Afferent limb”)' },
  'R-C1.l7': { verdict: 'contradicted', fix: 'Site: aortic arch; Nerve: CN X' },
  'R1.a': { verdict: 'contradicted', fix: 'Answer: B. The carotid sinus nerve is a branch of the glossopharyngeal nerve (CN IX).' },
};
const checked = async () => {
  const gateway = recordedGateway({ 'factcheck.evidence': verifier(VERDICTS), 'factcheck.outside': verifier({}) });
  const job = await runDeck(layered(), { gateway, pdf: async () => new Uint8Array([1]), image: async () => new Uint8Array([2]), save: async () => {} });
  return { job, gateway };
};
const review = (flagId: string, decision: 'approve' | 'reject'): Review => ({ flagId, decision, reviewer: 'Tutor', at: '2026-12-05T10:00:00.000Z' });

describe('deck fact-check', () => {
  it('lists every checkable line with its place, its card or question, and whether it is outside knowledge', () => {
    const claims = deckClaims(layered());
    expect(claims.map((c) => [c.claim.id, c.claim.outsideKnowledge])).toEqual([
      ['R-C1.l2', false], ['R-C1.l3', false], ['R-C1.l6', false], ['R-C1.l7', false],
      ['R-C1.k1', false], ['R-C1.x1', false], ['R-C1.n1', true], ['R-C1.n2', true], ['R-C1.n3', true],
      ['R1.a', false], ['R1.b1', false], ['R2.b1', true], ['R.big', false], ['R.t1', false],
    ]);
    const text = (id: string) => claims.find((c) => c.claim.id === id)!.claim.text;
    expect(text('R-C1.l2')).toBe('BP ↑ → carotid sinus (CN IX) → NTS (card “The pressure reflex arc”, under “Afferent limb”)');
    expect(text('R-C1.l7')).toBe('Site: aortic arch; Nerve: CN IX (card “The pressure reflex arc”, under “Afferent limb”)');
    expect(text('R-C1.x1')).toBe('Baroreflex BP ↑ → vagus ↑ → HR ลดลง (card “The pressure reflex arc”)');
    expect(text('R1.b1')).toBe(`carotid sinus nerve มาจาก CN IX (question R1: “${STEM} Options: A. Vagus; B. Glossopharyngeal.”)`);
    expect(claims[0]!.claim.citations.map((c) => (c.locator.kind === 'page' ? c.locator.page : 0))).toEqual([2, 1]);
  });

  it('flags a contradiction high with its fix, an unsettled answer, a dose, and the rule checks; publishing stays locked', async () => {
    const { job } = await checked();
    expect(job.done.at(-1)).toBe('factcheck');
    expect(job.flags.map((f) => [f.id, f.severity, f.kind])).toEqual([
      ['flag-answer-ac-2', 'medium', 'answer-uncertain'],
      ['flag-rule-cards-1', 'medium', 'layout'],
      ['flag-dose-R-C1.n3', 'high', 'uncertain'],
      ['flag-R-C1.l2', 'high', 'contradicted'],
      ['flag-R-C1.l7', 'high', 'contradicted'],
      ['flag-R1.a', 'high', 'contradicted'],
    ]);
    const row = job.flags.find((f) => f.id === 'flag-R-C1.l7')!;
    expect(row.suggestion).toBeUndefined();
    expect(row.message).toContain('Suggested wording: Site: aortic arch; Nerve: CN X');
    expect(job.flags.find((f) => f.id === 'flag-R-C1.l2')!.locator).toEqual({ kind: 'page', sourceId: 'reg', page: 2 });
    expect(checkPublishGate(job.flags, job.reviews).ok).toBe(false);
  });

  it('gives the verifier only the claims and their slides: no writer instructions, recall notes, SAY lines or tutor notes as evidence', async () => {
    const { gateway } = await checked();
    expect(gateway.calls.every((c) => c.role === 'verifier')).toBe(true);
    const sent = JSON.stringify(gateway.calls.map((c) => [c.system, c.content.filter((p) => p.type === 'text')]));
    for (const writerOnly of ['You write the concept cards', 'You write the Thai layers', 'You answer the past-paper', 'You plan a question-first', 'Your last', 'recalled stem', 'Follow the arrows', 'Which nerve is it?']) {
      expect(sent).not.toContain(writerOnly);
    }
    const evidence = JSON.stringify(gateway.calls.filter((c) => c.task === 'factcheck.evidence').map((c) => c.content));
    expect(evidence).not.toContain('thermostat');
    expect(evidence).toContain('Baroreceptor reflex');
  });

  it('writes an approved fix into the deck, keeping block markers, blanks and bold; a rejection changes nothing', async () => {
    let { job } = await checked();
    job = applyDeckReview(job, review('flag-R-C1.l2', 'approve'));
    expect(job.cards[0]![0]!.lines[1]).toBe('> BP ↑ → carotid sinus ({{CN IX}}) → {{NTS}} → vagus ↑');
    job = applyDeckReview(job, review('flag-R1.a', 'approve'));
    const asked = deckDoc(job, () => 'img.jpg').sections[0]!.items.find((i) => i.id === 'R1');
    expect(asked).toMatchObject({ t: 'q', a: 1, ex: 'The carotid sinus nerve is a branch of the glossopharyngeal nerve (CN IX).' });
    job = applyDeckReview(job, review('flag-R-C1.l7', 'reject'));
    expect(job.cards[0]![0]!.lines[6]).toBe('| aortic arch | CN IX |');
    expect(checkPublishGate(job.flags, job.reviews).ok).toBe(false);
    job = applyDeckReview(job, { flagId: 'flag-dose-R-C1.n3', decision: 'edit', editedText: 'atropine เมื่อ HR ต่ำ', reviewer: 'Tutor', at: '2026-12-05T10:01:00.000Z' });
    expect(job.layers[0]!.cards[0]!.notes[2]!.text).toBe('atropine เมื่อ HR ต่ำ');
    expect(checkPublishGate(job.flags, job.reviews).ok).toBe(true);
    expect(deckRawText(job, 'R-C1.x1')).toBe('<b>Baroreflex</b> BP ↑ → vagus ↑ → HR ลดลง');
  });
});
