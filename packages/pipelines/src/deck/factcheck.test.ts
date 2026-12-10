import { type GenerateRequest, recordedGateway } from '@knowsis/ai';
import { checkPublishGate, type Review } from '@knowsis/core';
import { factcheckReport } from '@knowsis/factcheck';
import { describe, expect, it } from 'vitest';
import { GOOGLE, bestCloud, checking, claimsIn, supportedIn } from '../cloud.fixture.ts';
import type { PaperFile } from '../handout/papers.ts';
import type { LectureSource } from '../handout/source.ts';
import { applyDeckReview, deckClaims, deckRawText, writeDeckClaim } from './factcheck.ts';
import { DeckJob, deckDoc, newDeckJob, runDeck } from './job.ts';
import { checkAnswers } from './questions.ts';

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
      diagram: 'stretch\n  |\n  v\nHR', say: 'Follow the arrows from stretch to heart rate.',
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
const checked = async (verdicts = VERDICTS, job = layered(), outside: Record<string, Verdict> = {}) => {
  const gateway = recordedGateway({ 'factcheck.evidence': verifier(verdicts), 'factcheck.outside': verifier(outside) });
  return { job: await runDeck(job, { gateway, pdf: async () => new Uint8Array([1]), image: async () => new Uint8Array([2]), save: async () => {} }), gateway };
};
const review = (flagId: string, decision: 'approve' | 'reject'): Review => ({ flagId, decision, reviewer: 'Tutor', at: '2026-12-05T10:00:00.000Z' });
const edit = (flagId: string, editedText: string): Review => ({ flagId, decision: 'edit', editedText, reviewer: 'Tutor', at: '2026-12-05T10:00:00.000Z' });
/** What the student and the tutor see for question R1: the item, its Thai answer bullets and its SAY line. */
const shown = (job: DeckJob) => {
  const doc = deckDoc(job, () => 'img.jpg');
  return { item: doc.sections[0]!.items.find((i) => i.id === 'R1'), thai: doc.thai?.question?.R1, say: doc.tutor?.sec?.R?.say?.R1 };
};
/** The verifier contradicts R1's answer and suggests `fix`; the tutor approves it, or saves `edited` instead. */
const decideAnswer = async (fix: string, edited?: string, job = layered()) => {
  const { job: checkedJob } = await checked({ 'R1.a': { verdict: 'contradicted', fix } }, job);
  return applyDeckReview(checkedJob, edited === undefined ? review('flag-R1.a', 'approve') : edit('flag-R1.a', edited));
};

describe('deck fact-check', () => {
  it('lists every checkable line with its place, its card or question, and whether it is outside knowledge', () => {
    const claims = deckClaims(layered());
    expect(claims.map((c) => [c.claim.id, c.claim.outsideKnowledge])).toEqual([
      ['R-C1.l2', false], ['R-C1.l3', false], ['R-C1.l6', false], ['R-C1.l7', false],
      ['R-C1.k1', false], ['R-C1.x1', false], ['R-C1.n1', true], ['R-C1.n2', true], ['R-C1.n3', true], ['R-C1.s', false], ['R-C1.d', true],
      ['R1.a', false], ['R1.b1', false], ['R1.s', false], ['R1.r', false], ['R2.b1', true], ['R.p', false], ['R.big', false], ['R.t1', false], ['R.o', false], ['R.u1', false],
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
    // The Review opens the deck on the question an unsettled answer belongs to, not on its start page.
    expect(job.flags.find((f) => f.id === 'flag-answer-ac-2')!.claimId).toBe('R2');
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
    for (const writerOnly of ['You write the concept cards', 'You write the Thai layers', 'You answer the past-paper', 'You plan a question-first', 'Your last']) {
      expect(sent).not.toContain(writerOnly);
    }
    // The SAY lines and recall notes are claims to check, never evidence for another claim.
    const evidence = JSON.stringify(gateway.calls.filter((c) => c.task === 'factcheck.evidence').flatMap((c) => c.content.filter((p) => p.type === 'text' && p.text.startsWith('Evidence:'))));
    for (const claimed of ['thermostat', 'recalled stem', 'Follow the arrows', 'Which nerve is it?']) expect(evidence).not.toContain(claimed);
    expect(evidence).toContain('Baroreceptor reflex');
    for (const call of gateway.calls) expect(call.system).toContain('"Answer: <capital letter>. <reason>"');
    expect(gateway.calls.find((c) => c.task === 'factcheck.outside')!.system).toContain('Tutor notes from a peer-tutoring deck');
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

  const WHY = 'The carotid sinus nerve is a branch of CN IX.';
  it.each([
    ['the verifier echoes the whole claim', `Question: ${STEM} Options: A. Vagus; B. Glossopharyngeal. Answer: B. ${WHY}`, undefined],
    ['the tutor edits the fix into "Answer: B. <why>"', `Answer: B (Glossopharyngeal). ${WHY}`, `Answer: B. ${WHY}`],
  ])('moves the key when %s, and drops the Thai reasons, SAY line and recall note that argued for the old key', async (_, fix, edited) => {
    const after = shown(await decideAnswer(fix, edited));
    expect(after.item).toMatchObject({ t: 'q', a: 1, ex: WHY });
    expect(after.item).not.toHaveProperty('flag');
    expect(after.thai).toBeUndefined();
    expect(after.say).toBeUndefined();
  });

  it('keeps the recall note when a fix rewrites the reason but keeps the key', async () => {
    const after = shown(await decideAnswer(`Answer: A. The vagus carries the aortic arch afferents.`));
    expect(after.item).toMatchObject({ t: 'q', a: 0, ex: 'The vagus carries the aortic arch afferents.', flag: 'The recalled stem may have named the aortic arch.' });
  });

  it.each([
    ['prose that names no option', 'The glossopharyngeal nerve (CN IX), not the vagus, carries the carotid sinus afferents.'],
    ['prose that opens with the article "a"', 'Answer: a branch of the glossopharyngeal nerve carries them.'],
    ['a letter the question does not have', `Answer: C. ${WHY}`],
    ['a key with no reason', 'Answer: B.'],
    ['a letter whose bracket names the other option', `Answer: B (Vagus). ${WHY}`],
    ['a letter with the option in brackets', `Answer: B (Glossopharyngeal). ${WHY}`],
    ['the option’s own words', `Answer: Glossopharyngeal. ${WHY}`],
    ['a lower-case letter', `Answer: b. ${WHY}`],
    ['a letter and a bracket "B)"', `Answer: B) ${WHY}`],
    ['a bracketed letter "(b)"', `Answer: (b) ${WHY}`],
    ['two "Answer:" lines', `Answer: B. ${WHY}\nAnswer: A. The vagus carries them.`],
  ])('refuses an answer fix written as %s, so the flag stays open for an edit', async (_, fix) => {
    await expect(decideAnswer(fix)).rejects.toThrow(/Answer: /);
  });

  it.each([
    ['after a space', `Answer: A. The vagus carries it. Answer: B. ${WHY}`],
    ['in brackets', `Answer: A. The vagus carries it. (Answer: B. ${WHY})`],
    ['in quotes', `Answer: A. The vagus carries it. "Answer: B. ${WHY}"`],
    ['after a dash', `Answer: A. The vagus carries it. -Answer: B. ${WHY}`],
    ['after a full stop with no space', `Answer: A. The vagus carries it.Answer: B. ${WHY}`],
    ['in brackets before the old answer', `(Answer: B. ${WHY}) Answer: A. The vagus carries it.`],
    ['with a space before the colon', `Answer: A. The vagus carries it. (ANSWER : B. ${WHY})`],
    ['with a full-width colon', `Answer: A. The vagus carries it. (Answer：B. ${WHY})`],
  ])('refuses a tutor edit that adds "Answer: B. …" %s, rather than keeping key A', async (_, edited) => {
    await expect(decideAnswer(`Answer: B. ${WHY}`, edited)).rejects.toThrow(/Answer: /);
  });

  it('keeps an open item’s marked answer, recall note and Thai reasons when a fix repeats the answer without its marks', async () => {
    const base = layered();
    const open: DeckJob = {
      ...base,
      pool: base.pool.map((item) => (item.id === 'ac-1' ? { ...item, options: null } : item)),
      answers: [base.answers[0]!.map((a) => (a.id === 'ac-1' ? { ...a, answer: 'CN <b>X</b>' } : a))],
    };
    const before = shown(open);
    const after = shown(await decideAnswer('Answer: CN X. The vagus carries the aortic arch afferents.', undefined, open));
    expect((after.item as { ans: string }).ans).toContain('CN <b>X</b>');
    expect(after.item).toMatchObject({ flag: 'The recalled stem may have named the aortic arch.' });
    expect(before.thai).toBeDefined();
    expect(after.thai).toEqual(before.thai);
    // Typed in the line form, the fix keeps them too.
    const typed = shown(await decideAnswer('Answer: CN X. The vagus carries the aortic arch afferents.', 'Answer:\nCN X\nThe vagus carries the aortic arch afferents.', open));
    expect((typed.item as { ans: string }).ans).toContain('CN <b>X</b>');
    expect(typed.thai).toEqual(before.thai);
  });

  it('keeps an open item’s marked answer and Thai reasons when a fix repeats an answer with a full stop inside without its marks', async () => {
    const base = layered();
    const open: DeckJob = {
      ...base,
      pool: base.pool.map((item) => (item.id === 'ac-1' ? { ...item, options: null } : item)),
      answers: [base.answers[0]!.map((a) => (a.id === 'ac-1' ? { ...a, answer: '<i>N. vagus</i>' } : a))],
    };
    const before = shown(open);
    const after = shown(await decideAnswer('Answer: N. vagus. The vagus carries the aortic arch afferents.', undefined, open));
    expect((after.item as { ans: string }).ans).toContain('<i>N. vagus</i>. The vagus carries');
    expect(before.thai).toBeDefined();
    expect(after.thai).toEqual(before.thai);
  });

  it('moves the key on a fix in the right form when the old explanation bolds a word spelled like the new letter', async () => {
    const base = layered();
    const bold: DeckJob = { ...base, answers: [base.answers[0]!.map((a) => (a.id === 'ac-1' ? { ...a, explanation: 'The <b>B</b> fibres of the vagus carry it.' } : a))] };
    const after = shown(await decideAnswer(`Answer: B. B fibres do not; ${WHY}`, undefined, bold));
    expect(after.item).toMatchObject({ t: 'q', a: 1, ex: `<b>B</b> fibres do not; ${WHY}` });
  });

  it('refuses "Answer: e.g. …" on a question with five options, rather than keying E', async () => {
    const base = layered();
    const five: DeckJob = { ...base, pool: base.pool.map((item) => (item.id === 'ac-1' ? { ...item, options: ['Vagus', 'Glossopharyngeal', 'Facial', 'Trigeminal', 'Hypoglossal'] } : item)) };
    await expect(decideAnswer('Answer: e.g. the glossopharyngeal nerve, CN IX.', undefined, five)).rejects.toThrow(/Answer: /);
  });

  it('writes an open item’s new answer in place of the old one, and refuses one that does not say the answer', async () => {
    const base = layered();
    const open: DeckJob = {
      ...base,
      pool: base.pool.map((item) => (item.id === 'ac-1' ? { ...item, options: null } : item)),
      answers: [base.answers[0]!.map((a) => (a.id === 'ac-1' ? { ...a, answer: 'Vagus nerve' } : a))],
    };
    await expect(decideAnswer('The glossopharyngeal nerve (CN IX) carries the carotid sinus afferents.', undefined, open)).rejects.toThrow(/Answer: /);
    const after = shown(await decideAnswer('Answer: Glossopharyngeal nerve. It carries the carotid sinus afferents.', undefined, open));
    expect(after.item).toMatchObject({ t: 'open', ans: expect.stringContaining('Glossopharyngeal nerve. It carries the carotid sinus afferents.') });
    expect((after.item as { ans: string }).ans).not.toContain('Vagus');
    expect((after.item as { ans: string }).ans).not.toContain('The recalled stem may have named the aortic arch.');
    expect(after.thai).toBeUndefined();
  });

  /** Question R1 as an open question, its options lost, answered `answer`, with `keyAnswer` as the official key. */
  const openR1 = (answer: string, keyAnswer: string | null = null, explanation?: string): DeckJob => {
    const base = layered();
    return {
      ...base,
      pool: base.pool.map((item) => (item.id === 'ac-1' ? { ...item, options: null, keyAnswer } : item)),
      answers: [base.answers[0]!.map((a) => (a.id === 'ac-1' ? { ...a, answer, explanation: explanation ?? a.explanation, basis: keyAnswer ? ('key' as const) : a.basis } : a))],
    };
  };
  const storedR1 = (job: DeckJob) => job.answers[0]!.find((a) => a.id === 'ac-1')!;

  it.each(['approx. 5 mg', 'e.g. aspirin'])('reads the open answer "%s" whole, past the full stop of its abbreviation', (answer) => {
    expect(storedR1(writeDeckClaim(openR1('Vagus nerve'), 'R1.a', `Answer: ${answer}. See slide 2.`))).toMatchObject({ answer, explanation: 'See slide 2.' });
  });

  it.each(['Hep. B. See slide 2.', 'Vagus nerve. X. See slide 2.'])('refuses "Answer: %s" (shape probe), whose lone letter may end the answer or open the reason', (fix) => {
    expect(() => writeDeckClaim(openR1('Vagus nerve'), 'R1.a', `Answer: ${fix}`)).toThrow(/Answer:/);
  });

  it('saves "Hep. B" typed on a line of its own under "Answer:"', () => {
    expect(storedR1(writeDeckClaim(openR1('Vagus nerve'), 'R1.a', 'Answer:\nHep. B\nSee slide 2.'))).toMatchObject({ answer: 'Hep. B', explanation: 'See slide 2.' });
  });

  it.each(['Amoxicillin p.o. See slide 2. It is on the list.', 'U.S. Food and Drug Administration. See slide 2.'])('refuses "Answer: %s" (shape probe), whose dotted abbreviation may end the answer or be part of it', (fix) => {
    expect(() => writeDeckClaim(openR1('Vagus nerve'), 'R1.a', `Answer: ${fix}`)).toThrow(/Answer:/);
  });

  it('reads an answer with a dotted abbreviation that the key repeats whole (shape probe), and keeps its Thai reasons', () => {
    const fda = 'U.S. Food and Drug Administration';
    const keyed = openR1(fda, fda, WHY);
    const saved = writeDeckClaim(keyed, 'R1.a', `Answer: ${fda}. See slide 2.`);
    expect(storedR1(saved)).toMatchObject({ answer: fda, explanation: 'See slide 2.', basis: 'key' });
    expect(shown(saved).thai).toEqual(shown(keyed).thai);
  });

  it.each(['carotid sinus nerve มาจาก CN IX. See slide 2.', 'because slide 2 says so. See slide 2.', '2 slides say so. See slide 2.'])(
    'refuses "Answer: Glossopharyngeal nerve. %s" (shape probe) on R1 keyed so, rather than store it glued and off the key',
    (reason) => {
      expect(() => writeDeckClaim(openR1('Glossopharyngeal nerve', 'Glossopharyngeal nerve', WHY), 'R1.a', `Answer: Glossopharyngeal nerve. ${reason}`)).toThrow(/Answer:/);
    },
  );

  it.each(['carotid sinus nerve มาจาก CN IX', '2 slides say so'])(
    'refuses "Answer: Glossopharyngeal nerve. %s", a line break and "See slide 2." (shape probe) on R1 keyed so, rather than store its first line as the answer',
    (reason) => {
      const fix = `Answer: Glossopharyngeal nerve. ${reason}\nSee slide 2.`;
      expect(() => writeDeckClaim(openR1('Glossopharyngeal nerve', 'Glossopharyngeal nerve', WHY), 'R1.a', fix)).toThrow(/Answer:/);
    },
  );

  it.each([
    ['Glossopharyngeal nerve', 'carotid sinus nerve มาจาก CN IX. See slide 2.', 'line break'],
    ['Hep. B', 'See slide 2.', 'full stop'],
  ])('refuses "Answer: %s", a line break and "%s" (shape probe), and names the %s that may end the answer', (answer, reason, mark) => {
    expect(() => writeDeckClaim(openR1('Glossopharyngeal nerve', 'Glossopharyngeal nerve', WHY), 'R1.a', `Answer: ${answer}\n${reason}`)).toThrow(
      `Question R1: the ${mark} after "${answer.split('.')[0]}" may end the answer`,
    );
  });

  it('saves an answer typed on a line of its own under "Answer:", with the reason on the next line, and keeps the key’s Thai reasons', () => {
    const keyed = openR1('Glossopharyngeal nerve', 'Glossopharyngeal nerve', WHY);
    const before = shown(keyed);
    const kept = writeDeckClaim(keyed, 'R1.a', 'Answer:\nGlossopharyngeal nerve\ncarotid sinus nerve มาจาก CN IX. See slide 2.');
    expect(storedR1(kept)).toMatchObject({ answer: 'Glossopharyngeal nerve', explanation: 'carotid sinus nerve มาจาก CN IX. See slide 2.', basis: 'key' });
    expect([shown(kept).thai, shown(kept).say]).toEqual([before.thai, before.say]);
    const fda = writeDeckClaim(openR1('Vagus nerve'), 'R1.a', 'Answer:\nU.S. Food and Drug Administration\nSee slide 2.');
    expect(storedR1(fda)).toMatchObject({ answer: 'U.S. Food and Drug Administration', explanation: 'See slide 2.' });
  });

  it('refuses "B. because …" or an initial on an open item keyed B, says what to type, and saves what is typed so', () => {
    expect(() => writeDeckClaim(openR1('B', 'B', WHY), 'R1.a', 'Answer: B. because the slide says so. See slide 3.')).toThrow('Question R1: "B." may be the letter B or an initial');
    expect(storedR1(writeDeckClaim(openR1('B', 'B', WHY), 'R1.a', 'Answer:\nB\nbecause the slide says so. See slide 3.'))).toMatchObject({ answer: 'B', basis: 'key' });
    expect(storedR1(writeDeckClaim(openR1('B', 'B', WHY), 'R1.a', 'Answer: B. 2 doses are given.'))).toMatchObject({ answer: 'B', explanation: '2 doses are given.', basis: 'key' });
    // An initial on such an item is refused the same way; written with no space after it, the name is saved.
    const vagus = 'The vagus carries the aortic arch afferents.';
    expect(() => writeDeckClaim(openR1('B', 'B', WHY), 'R1.a', `Answer: N. vagus. ${vagus}`)).toThrow('"N." may be the letter N or an initial, as in "E. coli"');
    expect(storedR1(writeDeckClaim(openR1('B', 'B', WHY), 'R1.a', `Answer: N.vagus. ${vagus}`))).toMatchObject({ answer: 'N.vagus', explanation: vagus, recallNote: 'The official key says B.' });
  });

  it.each([
    ['a reason that opens with a number', 'Vagus nerve', '2 slides say so.'],
    ['a reason that opens lower-case', 'Vagus nerve', 'because the slide says so.'],
    ['an answer that ends in a dotted abbreviation', 'Amoxicillin p.o', 'See slide 2.'],
    ['a reason that opens with a lone letter', 'Vagus nerve', 'X. See slide 2.'],
  ])('refuses %s (shape probe), names its full stop, and saves the answer typed on a line of its own', (_, answer, reason) => {
    expect(() => writeDeckClaim(openR1('Glossopharyngeal nerve'), 'R1.a', `Answer: ${answer}. ${reason}`)).toThrow(
      `Question R1: the full stop after "${answer}" may end the answer or be part of it. Put the answer on a line of its own under "Answer:", with no full stop after it, and the reason on the next line.`,
    );
    expect(storedR1(writeDeckClaim(openR1('Glossopharyngeal nerve'), 'R1.a', `Answer:\n${answer}\n${reason}`))).toMatchObject({ answer, explanation: reason });
  });

  it('saves the Edit box of an answer stored with the key’s full stop unchanged as the answer without it, and keeps its Thai reasons', () => {
    const stop = openR1('Glossopharyngeal nerve.', 'Glossopharyngeal nerve.', 'It carries the carotid sinus afferents.');
    const box = deckRawText(stop, 'R1.a')!;
    expect(box).toBe('Answer: Glossopharyngeal nerve.. It carries the carotid sinus afferents.');
    const saved = writeDeckClaim(stop, 'R1.a', box);
    expect(storedR1(saved)).toMatchObject({ answer: 'Glossopharyngeal nerve', explanation: 'It carries the carotid sinus afferents.', basis: 'key' });
    expect([shown(saved).thai, shown(saved).say]).toEqual([shown(stop).thai, shown(stop).say]);
  });

  it('prints an open answer stored with the key’s full stop once, keeps its Thai reasons on a new reason, and checks it clean after a move back', () => {
    const stop = openR1('Glossopharyngeal nerve.', 'Glossopharyngeal nerve.', 'It carries the carotid sinus afferents.');
    const before = shown(stop);
    expect((before.item as { ans: string }).ans).toBe('Glossopharyngeal nerve. It carries the carotid sinus afferents.');
    const kept = shown(writeDeckClaim(stop, 'R1.a', `Answer: Glossopharyngeal nerve. ${WHY}`));
    expect([kept.thai, kept.say]).toEqual([before.thai, before.say]);
    const off = writeDeckClaim(stop, 'R1.a', 'Answer: Vagus nerve. The vagus carries it.');
    const back = writeDeckClaim(off, 'R1.a', `Answer: Glossopharyngeal nerve. ${WHY}`);
    expect(storedR1(back)).toMatchObject({ basis: 'key', recallNote: null });
    expect(checkAnswers(back.answers[0]!, back.pool)).toEqual([]);
  });

  const SAID = 'Follow the arrows from stretch to heart rate.';
  it('checks the summary, the opening, the SAY lines, a recall note and the tutor diagram, and an approved fix lands where it is read', async () => {
    const verdicts: Record<string, Verdict> = {
      'R.u1': { verdict: 'contradicted', fix: 'Stretch of the carotid sinus drives the reflex.' },
      'R.o': { verdict: 'contradicted', fix: 'Today we follow the baroreflex.' },
      'R-C1.s': { verdict: 'contradicted', fix: 'Follow the arrows from stretch to vagal tone.' },
      'R1.s': { verdict: 'contradicted', fix: 'Which nerve carries it?' },
      'R1.r': { verdict: 'contradicted', fix: 'The recalled stem may have named the carotid body.' },
    };
    const diagram = 'sinus -> NTS\n  |\n  v\nvagal nucleus';
    let { job } = await checked(verdicts, layered(), { 'R-C1.d': { verdict: 'contradicted', fix: diagram } });
    const flagged = job.flags.filter((f) => f.origin === 'verifier');
    expect(flagged.map((f) => f.id).sort()).toEqual([...Object.keys(verdicts), 'R-C1.d'].map((id) => `flag-${id}`).sort());
    expect(flagged.every((f) => f.severity === 'high')).toBe(true);
    // The diagram is checked as outside knowledge, not against the slides; the others cite their slide.
    expect(flagged.find((f) => f.claimId === 'R-C1.d')!.locator).toBeUndefined();
    expect(flagged.find((f) => f.claimId === 'R.u1')!.locator).toEqual({ kind: 'page', sourceId: 'reg', page: 2 });
    expect(deckClaims(job).find((c) => c.claim.id === 'R-C1.d')).toMatchObject({ label: expect.stringContaining('tutor diagram'), claim: { outsideKnowledge: true } });
    for (const f of flagged) job = applyDeckReview(job, review(f.id, 'approve'));
    const doc = deckDoc(job, () => 'img.jpg');
    expect(doc.tutor?.sec?.R).toMatchObject({ open: 'Today we follow the baroreflex.', u: ['Stretch of the carotid sinus drives the reflex.'], say: { 'R-C1': 'Follow the arrows from stretch to vagal tone.', R1: 'Which nerve carries it?' } });
    expect(doc.tutor?.notes?.['R-C1']?.d).toBe(diagram);
    expect(shown(job).item).toMatchObject({ flag: 'The recalled stem may have named the carotid body.' });
    expect(checkPublishGate(job.flags, job.reviews).ok).toBe(false);
  });

  it('checks the section blurb against the section’s slides, and an approved fix is what the student’s Browse view shows', async () => {
    const fix = 'How the baroreceptor reflex steadies blood pressure.';
    let { job, gateway } = await checked({ 'R.p': { verdict: 'contradicted', fix } });
    expect(JSON.stringify(gateway.calls.map((c) => c.content))).toContain('Reflexes. (section');
    const flag = job.flags.find((f) => f.claimId === 'R.p')!;
    expect(flag).toMatchObject({ severity: 'high', locator: { kind: 'page', sourceId: 'reg', page: 2 } });
    expect(deckRawText(job, 'R.p')).toBe('Reflexes.');
    expect(deckDoc(job, () => 'img.jpg').sections[0]!.blurb).toBe('Reflexes.');
    job = applyDeckReview(job, review(flag.id, 'approve'));
    expect(deckDoc(job, () => 'img.jpg').sections[0]!.blurb).toBe(fix);
    job = applyDeckReview(job, edit(flag.id, 'The reflex arc of blood pressure.'));
    expect(job.plan!.sections[0]!.blurb).toBe('The reflex arc of blood pressure.');
  });

  it('keeps the SAY lines, summary and diagram when the verifier supports them, and sends them to be checked', async () => {
    const { job, gateway } = await checked();
    const sent = JSON.stringify(gateway.calls.map((c) => c.content));
    for (const line of [SAID, 'Today we follow one reflex.', 'Stretch drives the reflex.', 'The recalled stem may have named the aortic arch.', 'stretch\\n  |\\n  v\\nHR']) expect(sent).toContain(line);
    expect(job.flags.filter((f) => f.origin === 'verifier' && /\.(s|o|u1|r|d)$/.test(f.claimId!))).toEqual([]);
    expect(gateway.calls.find((c) => c.task === 'factcheck.evidence')!.system).toContain('A SAY line is what the tutor says aloud');
  });

  it('retries a failed fact-check by sending only the claims without a verdict, and keeps the verdicts and the log of the finished request', async () => {
    const saved: DeckJob[] = [];
    const deps = (gateway: ReturnType<typeof recordedGateway>) => ({ gateway, pdf: async () => new Uint8Array([1]), image: async () => new Uint8Array([2]), save: async (j: DeckJob) => void saved.push(j) });
    const busy = recordedGateway({ 'factcheck.evidence': verifier(VERDICTS), 'factcheck.outside': () => { throw new Error('The verifier is busy.'); } });
    await expect(runDeck(layered(), deps(busy))).rejects.toThrow('busy');
    const partial = saved.at(-1)!;
    expect(partial.done).not.toContain('factcheck');
    expect(partial.verdicts.map((v) => v.claimId)).toContain('R1.a');
    const retry = recordedGateway({ 'factcheck.evidence': verifier(VERDICTS), 'factcheck.outside': verifier({}) });
    const job = await runDeck(partial, deps(retry));
    expect(retry.calls.map((c) => c.task)).toEqual(['factcheck.outside']);
    const clean = (await checked()).job;
    expect(job.verdicts.map((v) => v.claimId).sort()).toEqual(clean.verdicts.map((v) => v.claimId).sort());
    expect(job.flags.map((f) => f.id).sort()).toEqual(clean.flags.map((f) => f.id).sort());
    expect(job.log.filter((e) => e.stage === 'factcheck' && e.kind === 'call')).toHaveLength(2);
    expect(job.done.at(-1)).toBe('factcheck');
  });

  it('refuses an approved fix that repeats a blanked word, so the card never prints its answer', async () => {
    const { job } = await checked({ 'R-C1.l2': { verdict: 'contradicted', fix: 'BP ↑ → carotid sinus (CN IX) → NTS; NTS → vagus' } });
    expect(() => applyDeckReview(job, review('flag-R-C1.l2', 'approve'))).toThrow('the card would print its answer');
    expect(job.cards[0]![0]!.lines[1]).toBe('> BP ↑ → carotid sinus ({{CN IX}}) → {{NTS}}');
  });

  it('asks again at once for a claim the verifier skipped, flags it high when skipped again, and asks no third time when a stopped fact-check goes on (#245)', async () => {
    const saved: DeckJob[] = [];
    const deps = (gateway: ReturnType<typeof recordedGateway>) => ({ gateway, pdf: async () => new Uint8Array([1]), image: async () => new Uint8Array([2]), save: async (j: DeckJob) => void saved.push(j) });
    const asked = (gateway: ReturnType<typeof recordedGateway>) => gateway.calls.flatMap((c) => c.content.flatMap((p) => (p.type === 'text' ? [...p.text.matchAll(/^- claim (\S+?):? /gm)].map((m) => m[1]!) : [])));
    const skipping = (request: GenerateRequest<unknown>) => ({ verdicts: verifier({})(request).verdicts.filter((v) => v.claim !== 'R-C1.l2') });
    const busy = recordedGateway({ 'factcheck.evidence': skipping, 'factcheck.outside': () => { throw new Error('The verifier is busy.'); } });
    await expect(runDeck(layered(), deps(busy))).rejects.toThrow('busy');
    expect(asked(busy).filter((id) => id === 'R-C1.l2')).toHaveLength(2);
    expect(asked(busy).filter((id) => id === 'R-C1.l3')).toHaveLength(1);
    expect(saved.at(-1)!.verdicts.find((v) => v.claimId === 'R-C1.l2')!.rationale).toContain('returned no verdict');
    const retry = recordedGateway({ 'factcheck.evidence': verifier({}), 'factcheck.outside': verifier({}) });
    const job = await runDeck(saved.at(-1)!, deps(retry));
    expect(asked(retry)).not.toContain('R-C1.l2');
    expect(job.flags.find((f) => f.claimId === 'R-C1.l2')).toMatchObject({ severity: 'high', message: expect.stringContaining('returned no verdict') });
    expect(factcheckReport(job.verdicts, job.flags, job.reviews)).toMatchObject({ unchecked: 1 });
    expect(checkPublishGate(job.flags, job.reviews).ok).toBe(false);
  });

  it('reads the medium Flag that code before #245 saved for a claim the verifier skipped as high, so publishing waits for its Review', async () => {
    const skipping = (request: GenerateRequest<unknown>) => ({ verdicts: verifier({})(request).verdicts.filter((v) => v.claim !== 'R-C1.l2') });
    const gateway = recordedGateway({ 'factcheck.evidence': skipping, 'factcheck.outside': verifier({}) });
    const done = await runDeck(layered(), { gateway, pdf: async () => new Uint8Array([1]), image: async () => new Uint8Array([2]), save: async () => {} });
    // As code before #245 saved it, and as this browser loads it: the stand-in's Flag medium.
    const id = done.flags.find((f) => f.claimId === 'R-C1.l2')!.id;
    const old = DeckJob.parse(JSON.parse(JSON.stringify({ ...done, flags: done.flags.map((f) => (f.id === id ? { ...f, severity: 'medium' } : f)) })));
    const review = (flagId: string): Review => ({ flagId, decision: 'reject', reviewer: 'Tutor Ploy', at: '2026-12-08T09:00:00.000Z' });
    const others = old.flags.filter((f) => f.id !== id).map((f) => review(f.id));
    expect(checkPublishGate(old.flags, others)).toMatchObject({ ok: false, blocking: [{ id, severity: 'high' }] });
    expect(checkPublishGate(old.flags, [...others, review(id)]).ok).toBe(true);
  });

  it('tells the Review which answers follow the official key, and no others', () => {
    const base = layered();
    const keyed: DeckJob = {
      ...base,
      pool: base.pool.map((item) => (item.id === 'ac-1' ? { ...item, keyAnswer: 'A' } : item)),
      answers: [base.answers[0]!.map((a) => (a.id === 'ac-1' ? { ...a, basis: 'key' as const } : a))],
    };
    const note = (job: DeckJob) => deckClaims(job).find((c) => c.claim.id === 'R1.a')?.note;
    expect(note(keyed)).toContain('follows the official key');
    expect(note(base)).toBeUndefined();
    // A full stop after the key or the answer changes neither.
    const withKey = (keyAnswer: string) => ({ ...keyed, pool: keyed.pool.map((item) => (item.id === 'ac-1' ? { ...item, keyAnswer } : item)) });
    expect(note(withKey('A.'))).toContain('follows the official key');
    expect(note({ ...keyed, answers: [keyed.answers[0]!.map((a) => (a.id === 'ac-1' ? { ...a, answer: 'A. ' } : a))] })).toContain('follows the official key');
    // The writer's label is not the key: "key" on an item with no key says nothing, and an answer moved off the key no longer follows it.
    expect(note({ ...base, answers: keyed.answers })).toBeUndefined();
    expect(note({ ...keyed, answers: [keyed.answers[0]!.map((a) => (a.id === 'ac-1' ? { ...a, answer: 'B' } : a))] })).toBeUndefined();
  });

  it('an approved fix that moves an answer off the official key says so, and moving it back restores the key', () => {
    const base = layered();
    const keyed: DeckJob = {
      ...base,
      pool: base.pool.map((item) => (item.id === 'ac-1' ? { ...item, keyAnswer: 'A' } : item)),
      answers: [base.answers[0]!.map((a) => (a.id === 'ac-1' ? { ...a, answer: 'A', basis: 'key' as const, recallNote: 'The recall is doubtful.' } : a))],
    };
    const stored = (job: DeckJob) => job.answers[0]!.find((a) => a.id === 'ac-1')!;
    const moved = writeDeckClaim(keyed, 'R1.a', 'Answer: B. The carotid sinus nerve is a branch of CN IX.')!;
    expect(stored(moved)).toMatchObject({ answer: 'B', basis: 'handout', recallNote: 'The official key says A.' });
    expect(deckDoc(moved, (s, p) => `img/${s}-${p}.jpg`).sections[0]!.items.find((it) => it.id === 'R1')).toMatchObject({ flag: 'The official key says A.' });
    const back = writeDeckClaim(moved, 'R1.a', 'Answer: A. The vagus carries it.')!;
    expect(stored(back)).toMatchObject({ answer: 'A', basis: 'key', recallNote: null });
    // A key of several letters can come back too.
    const several = { ...keyed, pool: keyed.pool.map((item) => (item.id === 'ac-1' ? { ...item, keyAnswer: 'AB' } : item)), answers: [keyed.answers[0]!.map((a) => (a.id === 'ac-1' ? { ...a, answer: 'AB' } : a))] };
    const one = writeDeckClaim(several, 'R1.a', 'Answer: B. Only CN IX.')!;
    expect(stored(one)).toMatchObject({ answer: 'B', recallNote: 'The official key says AB.' });
    expect(stored(writeDeckClaim(one, 'R1.a', 'Answer: AB. Both are marked.')!)).toMatchObject({ answer: 'AB', basis: 'key', recallNote: null });
    // A key written with a full stop is the same key.
    const stop = { ...keyed, pool: keyed.pool.map((item) => (item.id === 'ac-1' ? { ...item, keyAnswer: 'A.' } : item)) };
    const offStop = writeDeckClaim(stop, 'R1.a', 'Answer: B. Only CN IX.')!;
    expect(stored(offStop)).toMatchObject({ basis: 'handout', recallNote: 'The official key says A.' });
    expect(stored(writeDeckClaim(offStop, 'R1.a', 'Answer: A. The vagus carries it.')!)).toMatchObject({ basis: 'key', recallNote: null });
    // So is a key of several letters written so, which a fix names by its letters, as on main.
    const severalStop = { ...several, pool: several.pool.map((item) => (item.id === 'ac-1' ? { ...item, keyAnswer: 'AB.' } : item)) };
    const offSeveral = writeDeckClaim(severalStop, 'R1.a', 'Answer: B. Only CN IX.')!;
    expect(stored(writeDeckClaim(offSeveral, 'R1.a', 'Answer: AB. Both are marked.')!)).toMatchObject({ answer: 'AB', basis: 'key', recallNote: null });
  });

  it('keeps the note an answer moved off the official key gets out of the Claims, as it says only what the key says', () => {
    const base = layered();
    const keyed: DeckJob = { ...base, pool: base.pool.map((item) => (item.id === 'ac-1' ? { ...item, keyAnswer: 'A' } : item)), answers: [base.answers[0]!.map((a) => (a.id === 'ac-1' ? { ...a, basis: 'key' as const } : a))] };
    const notes = (job: DeckJob) => deckClaims(job).filter((c) => c.claim.id === 'R1.r').map((c) => c.claim.text);
    expect(notes(keyed)).toEqual([`The recalled stem may have named the aortic arch. (question R1: “${STEM} Options: A. Vagus; B. Glossopharyngeal.”)`]);
    const moved = writeDeckClaim(keyed, 'R1.a', 'Answer: B. The carotid sinus nerve is a branch of CN IX.');
    expect(moved.answers[0]![0]!.recallNote).toBe('The official key says A.');
    expect(notes(moved)).toEqual([]);
  });

  it('writing every claim’s own text back changes nothing in the deck', () => {
    const job = layered();
    for (const { claim } of deckClaims(job)) expect(writeDeckClaim(job, claim.id, deckRawText(job, claim.id)!)).toEqual(job);
  });

  it('cites the slide of the card a question follows, and a section note its first card’s slide, never the title slide', () => {
    const base = layered();
    const efferent = { id: 'R-C2', title: 'The efferent limb', lines: ['> vagus → {{SA node}} → HR ↓'], figures: [{ page: 3, caption: 'Efferent limb' }] };
    const job: DeckJob = {
      ...base,
      sources: [{ ...reg, pageCount: 3, pages: [...reg.pages, { page: 3, text: 'Efferent limb: vagus → SA node', landscape: true }] }],
      plan: { sections: [{ ...base.plan!.sections[0]!, to: 3 }] },
      cards: [[card, efferent]],
      // ac-1 now tests the second card, so it is R2; the unsettled ac-2 on the first card is R1.
      pool: base.pool.map((item) => (item.id === 'ac-1' ? { ...item, topic: 2 } : item)),
      layers: [{ ...base.layers[0]!, questions: [{ id: 'R1', bullets: [], say: null }, { id: 'R2', bullets: ['carotid sinus nerve มาจาก CN IX'], say: 'Which nerve is it?' }] }],
    };
    const claims = deckClaims(job);
    const first = (id: string) => claims.find((c) => c.claim.id === id)?.claim.citations[0]?.locator;
    expect(Object.fromEntries(['R2.a', 'R2.b1', 'R2.s', 'R2.r', 'R.big', 'R.t1', 'R.o', 'R.u1'].map((id) => [id, first(id)]))).toEqual({
      'R2.a': { kind: 'page', sourceId: 'reg', page: 3 },
      'R2.b1': { kind: 'page', sourceId: 'reg', page: 3 },
      'R2.s': { kind: 'page', sourceId: 'reg', page: 3 },
      'R2.r': { kind: 'page', sourceId: 'reg', page: 3 },
      'R.big': { kind: 'page', sourceId: 'reg', page: 2 },
      'R.t1': { kind: 'page', sourceId: 'reg', page: 2 },
      'R.o': { kind: 'page', sourceId: 'reg', page: 2 },
      'R.u1': { kind: 'page', sourceId: 'reg', page: 2 },
    });
  });

  it('writes a card fix back with each blank and mark on the same occurrence of its word, or drops it', () => {
    const base = layered();
    const job: DeckJob = {
      ...base,
      cards: [[{ ...card, lines: [...card.lines, '> BP ↑ → firing ↑ → HR {{↑}}', '> {{Na}} reabsorption → water follows', '- PaO<sub>2</sub> {{↓}} → chemoreceptor'] }]],
      layers: [{ ...base.layers[0]!, cards: [{ ...base.layers[0]!.cards[0]!, keyPoints: ['<b>sinus</b> ใช้ CN IX', 'ความดัน<b>เพิ่ม</b>ขึ้นเมื่อยืน'] }] }],
    };
    const written = (id: string, text: string) => deckRawText(writeDeckClaim(job, id, text), id);
    expect(written('R-C1.l2', 'BP ↑ → carotid sinus (CN IX) → NTS → vagus ↑ (card "The pressure reflex arc", under "Afferent limb")')).toBe(
      '> BP ↑ → carotid sinus ({{CN IX}}) → {{NTS}} → vagus ↑',
    );
    expect(written('R-C1.l8', 'BP ↑ → firing ↑ → HR ↓')).toBe('> BP ↑ → firing ↑ → HR ↓');
    expect(written('R-C1.l9', 'Natriuretic peptide blocks Na reabsorption → water follows')).toBe('> Natriuretic peptide blocks {{Na}} reabsorption → water follows');
    expect(written('R-C1.l10', 'PaO2 ↓ → peripheral chemoreceptor')).toBe('- PaO<sub>2</sub> {{↓}} → peripheral chemoreceptor');
    expect(written('R-C1.k1', "sinus ใช้ CN IX ส่วน arch ใช้ CN X (card 'The pressure reflex arc')")).toBe('<b>sinus</b> ใช้ CN IX ส่วน arch ใช้ CN X');
    // A fix that shows a blank's answer unblanked would print it on the card: it is refused, and the deck keeps the old line.
    expect(() => written('R-C1.l2', 'BP ↑ → carotid sinus (CN IX) → NTS; NTS → vagus')).toThrow('repeats "NTS", which is a blank');
    expect(written('R-C1.k2', 'ความดันเพิ่มขึ้นเมื่อยืนนาน')).toBe('ความดัน<b>เพิ่ม</b>ขึ้นเมื่อยืนนาน');
  });

  it('drops an empty or unclosed mark and keeps the fix whole, as main did', () => {
    const base = layered();
    const job: DeckJob = {
      ...base,
      cards: [[{ ...card, lines: [...card.lines, '> BP ↑ → {{}} carotid sinus ({{CN IX}}) → {{NTS}} → vagus'] }]],
      layers: [{ ...base.layers[0]!, cards: [{ ...base.layers[0]!.cards[0]!, explain: ['<b></b>Baroreflex ลด HR <b>ลดลง</b>ทันที'] }] }],
    };
    const written = (id: string, text: string) => deckRawText(writeDeckClaim(job, id, text), id);
    expect(written('R-C1.l8', 'BP ↑ → carotid sinus (CN IX) → NTS → vagus')).toBe('> BP ↑ → carotid sinus (CN IX) → {{NTS}} → vagus');
    expect(written('R-C1.x1', 'Baroreflex ลด HR ลดลงทันที')).toBe('Baroreflex ลด HR ลดลงทันที');
  });

  it.each([
    ['a number changed before cmH2O', '> Normal CVP is 2-8 cmH<sub>2</sub>O.', 'Normal CVP is 2-12 cmH2O.', '> Normal CVP is 2-12 cmH<sub>2</sub>O.'],
    ['a dose added before H2O', '> Give free H<sub>2</sub>O.', 'Give 2 L of free H2O.', '> Give 2 L of free H<sub>2</sub>O.'],
    ['a word with the same letters added before hypokalemia', '> hypo<b>kal</b>emia raises the risk', 'In alkalosis, hypokalemia raises the risk', '> In alkalosis, hypo<b>kal</b>emia raises the risk'],
    ['words added before SaO2', '> Low S<sub>a</sub>O<sub>2</sub> → cyanosis', 'At altitude, low SaO2 → cyanosis', '> At altitude, low S<sub>a</sub>O<sub>2</sub> → cyanosis'],
    ['words added before FiO2', '> Raise F<sub>i</sub>O<sub>2</sub> first', 'In hypoxia, raise FiO2 first', '> In hypoxia, raise F<sub>i</sub>O<sub>2</sub> first'],
    ['a number added after PaCO2', '> P<sub>a</sub>CO<sub>2</sub> ↑ → {{NTS}}', 'PaCO2 ↑ by 2 mmHg → NTS', '> P<sub>a</sub>CO<sub>2</sub> ↑ by 2 mmHg → {{NTS}}'],
    ['the same line, with two marks in one word', '> P<sub>a</sub>CO<sub>2</sub> ↑ → {{NTS}}', 'PaCO2 ↑ → NTS', '> P<sub>a</sub>CO<sub>2</sub> ↑ → {{NTS}}'],
    ['the word changed, so neither of its marks has a place', '> P<sub>a</sub>CO<sub>2</sub> ↑ → {{NTS}}', 'PaO2 ↑ → NTS', '> PaO2 ↑ → {{NTS}}'],
    ['the word repeated, so its marks stay on the first', '> P<sub>a</sub>CO<sub>2</sub> ↑, then PaCO2 ↓', 'PaCO2 ↑, then PaCO2 ↓ again', '> P<sub>a</sub>CO<sub>2</sub> ↑, then PaCO2 ↓ again'],
  ])('keeps a mark inside an English word on that word or drops it, never moving it into a word or number the fix adds: %s', (_, line, fix, after) => {
    const job: DeckJob = { ...layered(), cards: [[{ ...card, lines: ['## Afferent limb', line] }]] };
    expect(writeDeckClaim(job, 'R-C1.l2', fix).cards[0]![0]!.lines[1]).toBe(after);
  });
});

describe('deck Claims a fallback writer wrote (#181)', () => {
  // The answers are settled: the layers Stage writes section R's layers and the recording plan, then the fact-check runs.
  const toLayer = (): DeckJob => ({ ...layered(), done: ['plan', 'cards', 'papers', 'answers'], layers: [] });
  const videos = { videos: [{ label: 'Video 1', sections: ['R'], covers: 'Regulation of blood pressure.', minutes: '40–50 min' }] };
  const reply = (body: string) => (checking(body) ? supportedIn(body) : body.includes('You plan the recorded videos') ? videos : layered().layers[0]);
  const writingLayers = (body: string) => body.includes('You write the Thai layers');
  const run = (declines?: (body: string) => boolean) => {
    const { gateway, sent } = bestCloud(reply, declines);
    return { sent, done: runDeck(toLayer(), { gateway, pdf: async () => new Uint8Array([1]), image: async () => new Uint8Array([2]), save: async () => {} }) };
  };
  // The whole deck through the real gateway: the plan and the cards, the fixture's past papers in place of reading them, then the rest.
  const wholeReply = (body: string) =>
    body.includes('You plan a question-first peer-tutoring deck') ? layered().plan
    : body.includes('You write the concept cards') ? { cards: [{ title: card.title, lines: card.lines, figures: card.figures }] }
    : body.includes('You answer the past-paper (AC) items') ? { answers: layered().answers[0] }
    : reply(body);
  const whole = async (declines?: (body: string) => boolean) => {
    const { gateway, sent } = bestCloud(wholeReply, declines);
    const deps = { gateway, pdf: async () => new Uint8Array([1]), image: async () => new Uint8Array([2]), save: async () => {} };
    const carded = await runDeck(newDeckJob('f1', [reg], { course: 'CVS I', brand: 'Peer support 82' }), deps, 'cards');
    return { sent, job: await runDeck({ ...carded, done: [...carded.done, 'papers'], pool: layered().pool, answers: [null] }, deps) };
  };
  // The layers' Claims, in the order the fact-check sends them; R2 is unsettled, so its Thai bullet is dropped.
  const LAYERS = ['R-C1.k1', 'R-C1.x1', 'R-C1.s', 'R1.b1', 'R1.s', 'R.big', 'R.t1', 'R.o', 'R.u1', 'R-C1.n1', 'R-C1.n2', 'R-C1.n3', 'R-C1.d'];
  const LINES = ['R-C1.l2', 'R-C1.l3', 'R-C1.l6', 'R-C1.l7'];
  const ANSWERS = ['R1.a', 'R1.r'];
  // The card lines, the answer and its recall note, and the plan's blurb.
  const OTHERS = [...LINES, ...ANSWERS, 'R.p'];
  const toGoogle = (sent: Array<{ host: string; body: string }>) => sent.filter((s) => s.host === GOOGLE).flatMap((s) => claimsIn(s.body));
  const checkedBy = (job: DeckJob) => Object.fromEntries(job.verdicts.map((v) => [v.claimId, v.model]));
  const all = (ids: string[], model: string) => Object.fromEntries(ids.map((id) => [id, model]));
  const CLAUDE = 'anthropic:claude-opus-5-5';
  const GEMINI = 'google:gemini-4-carbon';

  it('has the layers Gemini wrote from Claude’s plan, cards and answers checked by no model, and those parts by the Preset’s verifier', async () => {
    const { sent, job } = await whole(writingLayers);
    expect(new Set(job.log.filter((e) => e.kind === 'fallback').map((e) => [e.stage, e.message].join(': ')))).toEqual(new Set(['layers: Claude Opus 5.5 · high effort declined; Knowsis retried it on Gemini 4 Carbon · high effort.']));
    expect(checkedBy(job)).toEqual({ ...all(LAYERS, 'none'), ...all(OTHERS, GEMINI) });
    expect(toGoogle(sent).filter((id) => LAYERS.includes(id))).toEqual([]);
  });

  it('has the answers Gemini wrote from Claude’s cards checked by no model, nor the layers written from them', async () => {
    const { job } = await whole((body) => body.includes('You answer the past-paper (AC) items'));
    expect(job.log.filter((e) => e.kind === 'fallback').map((e) => e.unit)).toEqual(['R.answers']);
    expect(checkedBy(job)).toEqual({ ...all([...ANSWERS, ...LAYERS], 'none'), ...all([...LINES, 'R.p'], GEMINI) });
  });

  it('has the answers written from the past paper Gemini read checked by no model, nor the layers written from them', async () => {
    // The fixture's two items, printed in one past paper; Claude declines to read it, so Gemini does.
    const [one, two] = layered().pool;
    const paper: PaperFile = { id: 'p', name: 'AC70 CVS.pdf', path: '', year: 'AC70', kind: 'paper', pages: [{ page: 1, text: `1. ${one!.stem} A. ${one!.options![0]} B. ${one!.options![1]}\n2. ${two!.stem}` }] };
    const read = { items: [one!, two!].map((item, n) => ({ number: String(n + 1), stem: item.stem, options: item.options, topic: 1, answer: null, gloss: null })) };
    const reading = (body: string) => body.includes('You read one past-paper (AC) file');
    const { gateway } = bestCloud((body) => (reading(body) ? read : wholeReply(body)), reading);
    const job = await runDeck(newDeckJob('f1', [reg], { course: 'CVS I', brand: 'Peer support 82', papers: [paper] }), { gateway, pdf: async () => new Uint8Array([1]), image: async () => new Uint8Array([2]), save: async () => {} });
    expect(job.log.filter((e) => e.kind === 'fallback').map((e) => e.unit)).toEqual(['papers']);
    expect(job.pool.map((item) => item.stem)).toEqual([one!.stem, two!.stem]);
    expect(checkedBy(job)).toEqual({ ...all([...ANSWERS, ...LAYERS], 'none'), ...all([...LINES, 'R.p'], GEMINI) });
  });

  it('has the cards Gemini wrote from Claude’s plan checked by no model, nor anything written from them, and the plan’s blurb by the Preset’s verifier', async () => {
    const { job } = await whole((body) => body.includes('You write the concept cards'));
    expect(new Set(job.log.filter((e) => e.kind === 'fallback').map((e) => e.unit))).toEqual(new Set(['R.cards']));
    expect(checkedBy(job)).toEqual({ ...all([...LAYERS, ...LINES, ...ANSWERS], 'none'), 'R.p': GEMINI });
  });

  it('has the blurb of a plan Gemini wrote checked by Claude, and everything written from that plan by no model', async () => {
    const { job } = await whole((body) => body.includes('You plan a question-first peer-tutoring deck'));
    expect(new Set(job.log.filter((e) => e.kind === 'fallback').map((e) => e.unit))).toEqual(new Set(['plan']));
    expect(checkedBy(job)).toEqual({ ...all([...LAYERS, ...LINES, ...ANSWERS], 'none'), 'R.p': CLAUDE });
  });

  it('flags each Claim of those layers high, and keeps the publish gate closed, when Claude declines to check them too', async () => {
    const { sent, done } = run((body) => writingLayers(body) || checking(body));
    const job = await done;
    const standIns = job.flags.filter((f) => f.message.endsWith('No model from another family could check this; a person must.'));
    expect(standIns.map((f) => [f.claimId, f.severity])).toEqual(LAYERS.map((id) => [id, 'high']));
    expect(checkPublishGate(job.flags, job.reviews)).toEqual({ ok: false, blocking: [job.flags.find((f) => f.id === 'flag-dose-R-C1.n3'), ...standIns] });
    expect(toGoogle(sent).filter((id) => LAYERS.includes(id))).toEqual([]);
  });

  it('has no model check any Claim of a deck logged before units existed, when a fallback wrote any of it', async () => {
    const { job: done } = await whole(writingLayers);
    const before: DeckJob = { ...done, done: done.done.filter((s) => s !== 'factcheck'), verdicts: [], log: done.log.filter((e) => e.stage !== 'factcheck').map(({ unit: _, ...e }) => e) };
    const { gateway, sent } = bestCloud(wholeReply);
    const job = await runDeck(before, { gateway, pdf: async () => new Uint8Array([1]), image: async () => new Uint8Array([2]), save: async () => {} });
    expect(checkedBy(job)).toEqual(all([...LAYERS, ...OTHERS], 'none'));
    expect(sent).toEqual([]);
  });

  // The deck as older code left a fact-check it began: Gemini checked every Claim, whoever wrote it.
  const olderCheck = (job: DeckJob): DeckJob => ({
    ...job,
    done: job.done.filter((s) => s !== 'factcheck'),
    verdicts: job.verdicts.map((v) => ({ ...v, verdict: 'supported', model: GEMINI, rationale: 'The page states it.', quote: null, fix: null })),
  });
  it.each([
    ['layers', writingLayers, { ...all(LAYERS, 'none'), ...all(OTHERS, GEMINI) }, []],
    ['plan', (body: string) => body.includes('You plan a question-first peer-tutoring deck'), { ...all([...LAYERS, ...LINES, ...ANSWERS], 'none'), 'R.p': CLAUDE }, [['api.anthropic.com', ['R.p']]]],
  ])('asks again for each Claim written from the %s Gemini wrote that an older fact-check had Gemini check, and keeps its Verdicts on the rest', async (_, declines, checked, asked) => {
    const { job: done } = await whole(declines);
    const { gateway, sent } = bestCloud(wholeReply);
    const job = await runDeck(olderCheck(done), { gateway, pdf: async () => new Uint8Array([1]), image: async () => new Uint8Array([2]), save: async () => {} });
    expect(sent.map((s) => [s.host, claimsIn(s.body)])).toEqual(asked);
    expect(checkedBy(job)).toEqual(checked);
  });

  it('names the units each Claim’s text came from: its own, and those its writer read', () => {
    const units = deckClaims(layered()).reduce<Record<string, string[]>>((all, c) => ({ ...all, [c.units.join(' ')]: [...(all[c.units.join(' ')] ?? []), c.claim.id] }), {});
    expect(units).toEqual({
      'plan R.cards': ['R-C1.l2', 'R-C1.l3', 'R-C1.l6', 'R-C1.l7'],
      'plan R.cards papers R.answers R.layers': ['R-C1.k1', 'R-C1.x1', 'R-C1.n1', 'R-C1.n2', 'R-C1.n3', 'R-C1.s', 'R-C1.d', 'R1.b1', 'R1.s', 'R2.b1', 'R.big', 'R.t1', 'R.o', 'R.u1'],
      'plan R.cards papers R.answers': ['R1.a', 'R1.r'],
      plan: ['R.p'],
    });
  });

  it('sends the fact-check’s requests as before, all to the Preset’s verifier, when no fallback wrote any part', async () => {
    const { sent, done } = run();
    const job = await done;
    expect(job.log.filter((e) => e.kind === 'fallback')).toEqual([]);
    expect(sent.filter((s) => checking(s.body)).map((s) => [s.host, claimsIn(s.body)])).toEqual([
      [GOOGLE, ['R-C1.l2', 'R-C1.l3', 'R-C1.l6', 'R-C1.l7', 'R-C1.k1', 'R-C1.x1', 'R-C1.s', 'R1.a', 'R1.b1', 'R1.s', 'R1.r', 'R.p', 'R.big', 'R.t1', 'R.o', 'R.u1']],
      [GOOGLE, ['R-C1.n1', 'R-C1.n2', 'R-C1.n3', 'R-C1.d']],
    ]);
  });

  it('sends every request of a whole deck to the Preset’s own models, with nothing to avoid, when no fallback wrote any part', async () => {
    const { sent, job } = await whole();
    expect(job.log.filter((e) => e.kind === 'fallback')).toEqual([]);
    expect(checkedBy(job)).toEqual(all([...LAYERS, ...OTHERS], GEMINI));
    expect(new Set(sent.map((s) => s.host))).toEqual(new Set(['api.anthropic.com', GOOGLE]));
  });
});
