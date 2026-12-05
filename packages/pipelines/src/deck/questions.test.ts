import { recordedGateway } from '@synapse/ai';
import { renderDeck } from '@synapse/engines';
import { describe, expect, it } from 'vitest';
import type { PaperFile } from '../handout/papers.ts';
import type { LectureSource } from '../handout/source.ts';
import { type DeckJob, deckDoc, newDeckJob, runDeck } from './job.ts';
import { checkAnswers } from './questions.ts';

const reg: LectureSource = {
  id: 'reg', name: 'Regulation of BP.pdf', pageCount: 3,
  pages: ['Regulation of blood pressure', 'Baroreceptor reflex: carotid sinus (CN IX) → NTS', 'Chemoreceptors: carotid body'].map((text, i) => ({ page: i + 1, text, landscape: true })),
};
const plan = { sections: [{ id: 'R', short: 'Regulation', title: 'Regulation of blood pressure', kind: 'Lecture', blurb: 'Reflexes.', source: 'reg', from: 1, to: 3 }] };
const cards = { cards: [
  { title: 'The pressure reflex arc', lines: ['> BP ↑ → stretch → carotid sinus ({{CN IX}}) → {{NTS}}', '! the sinus is a {{baroreceptor}}'], figures: [{ page: 2, caption: 'The arc' }] },
  { title: 'Sensing oxygen', lines: ['> PO2 ↓ → carotid {{body}} fires → {{ventilation}} ↑', '- sits at the {{bifurcation}}'], figures: [{ page: 3, caption: 'The sensor' }] },
] };
const STEM = 'Which nerve carries the carotid sinus afferents?';
const OPTS = ['Vagus nerve', 'Glossopharyngeal nerve', 'Facial nerve'];
const paper = (year: string, name: string): PaperFile => ({
  id: name, name, path: '', year, kind: 'paper',
  pages: [{ page: 1, text: `1. ${STEM} A. ${OPTS[0]} B. ${OPTS[1]} C. ${OPTS[2]}\n2. What does the carotid body sense?` }],
});
const deps = (gateway: ReturnType<typeof recordedGateway>) => ({
  gateway, pdf: async () => new Uint8Array([1]), image: async () => new Uint8Array([2]), save: async () => {},
});

describe('deck questions', () => {
  it('merges a paper and its key that place one item on neighbouring cards, and skips a file that is not a PDF or a photo', async () => {
    const gateway = recordedGateway({
      'deck.plan': [plan],
      'deck.cards': [cards],
      'deck.papers': [
        { items: [{ number: '1', stem: STEM, options: OPTS, topic: 1, answer: null, gloss: null }] },
        { items: [{ number: '1', stem: STEM, options: OPTS, topic: 2, answer: 'B', gloss: null }] },
      ],
      'deck.answers': [{ answers: [{ id: 'ac-1', answer: 'B', explanation: 'The official key.', basis: 'key', recallNote: null, core: true }] }],
    });
    const notes: PaperFile = { id: 'n', name: 'notes.docx', path: 'CVS/MDCU70', year: 'AC70', kind: 'paper', pages: [] };
    const key: PaperFile = { ...paper('AC70', 'AC70 key.pdf'), kind: 'key' };
    const job = newDeckJob('m', [reg], { course: 'CVS I', brand: 'Peer support 82', papers: [paper('AC70', 'AC70 CVS.pdf'), key, notes] });
    const done = await runDeck(job, { ...deps(gateway), paperImage: async () => new Uint8Array([3]) }, 'answers');
    expect(done.pool).toMatchObject([{ topic: 1, keyAnswer: 'B', sources: [{ file: 'AC70 CVS.pdf' }, { file: 'AC70 key.pdf' }] }]);
    expect(done.paperReport!.skipped).toEqual([{ file: 'notes.docx', reason: 'Not a PDF or a photo.' }]);
    expect(gateway.calls.filter((c) => c.task === 'deck.papers')).toHaveLength(2);
  });

  describe('on neighbouring cards of one section, a stem that differs in one word is another question', () => {
    const aed: LectureSource = {
      id: 'aed', name: 'Antiepileptic drugs.pdf', pageCount: 3,
      pages: ['Antiepileptic drugs', 'Absence seizures: ethosuximide is first line', 'Myoclonic seizures: valproate is first line'].map((text, i) => ({ page: i + 1, text, landscape: true })),
    };
    const aedPlan = { sections: [{ id: 'A', short: 'AEDs', title: 'Antiepileptic drugs', kind: 'Lecture', blurb: 'First-line choices.', source: 'aed', from: 1, to: 3 }] };
    const aedCards = { cards: [
      { title: 'Absence seizures', lines: ['> 3 Hz {{spike-wave}} → {{ethosuximide}} first line', '- blocks T-type {{calcium}} channels'], figures: [{ page: 2, caption: 'Absence' }] },
      { title: 'Myoclonic seizures', lines: ['> {{jerks}} → {{valproate}} first line', '- avoid {{carbamazepine}}'], figures: [{ page: 3, caption: 'Myoclonic' }] },
    ] };
    const DRUGS = ['Ethosuximide', 'Valproate', 'Carbamazepine', 'Phenytoin'];
    const stem = (seizure: string) => `Which of the following drugs is the first-line treatment for ${seizure} seizures?`;
    // Absence seizures are on card 1, myoclonic on card 2.
    const item = (seizure: 'absence' | 'myoclonic', answer: string | null = null) =>
      ({ number: seizure === 'absence' ? '1' : '2', stem: stem(seizure), options: DRUGS, topic: seizure === 'absence' ? 1 : 2, answer, gloss: null });
    const aedPaper = (name: string, year: string, kind: PaperFile['kind'], items: Array<ReturnType<typeof item>>): PaperFile => ({
      id: name, name, path: '', year, kind,
      pages: [{ page: 1, text: items.map((i) => `${i.number}. ${i.stem} ${DRUGS.map((d, j) => `${'ABCD'[j]}. ${d}`).join(' ')}`).join('\n') }],
    });
    const pool = async (files: Array<{ file: PaperFile; items: Array<ReturnType<typeof item>> }>) => {
      const gateway = recordedGateway({ 'deck.plan': [aedPlan], 'deck.cards': [aedCards], 'deck.papers': files.map(({ items }) => ({ items })) });
      const job = newDeckJob('aed', [aed], { course: 'Pharm', brand: 'b', papers: files.map((f) => f.file) });
      return (await runDeck(job, deps(gateway), 'papers')).pool;
    };

    it('keeps an AC72 key on the AC72 question, off an AC70 question that shares its options', async () => {
      const got = await pool([
        { file: aedPaper('AC70 Pharm.pdf', 'AC70', 'paper', [item('absence')]), items: [item('absence')] },
        { file: aedPaper('AC72 Pharm.pdf', 'AC72', 'paper', [item('myoclonic')]), items: [item('myoclonic')] },
        { file: aedPaper('AC72 Pharm key.pdf', 'AC72', 'key', [item('myoclonic')]), items: [item('myoclonic', 'B')] },
      ]);
      expect(got).toMatchObject([
        { stem: stem('absence'), years: ['AC70'], keyAnswer: null },
        { stem: stem('myoclonic'), years: ['AC72'], keyAnswer: 'B' },
      ]);
    });

    it('keeps both items of one paper', async () => {
      const items = [item('absence'), item('myoclonic')];
      const got = await pool([{ file: aedPaper('AC70 Pharm.pdf', 'AC70', 'paper', items), items }]);
      expect(got.map((p) => p.stem)).toEqual([stem('absence'), stem('myoclonic')]);
    });
  });

  it('puts each past-paper item after the card it tests, merged across years, answered with the key rules', async () => {
    const extracted = (extra: object[] = []) => ({ items: [{ number: '1', stem: STEM, options: OPTS, topic: 1, answer: null, gloss: null }, ...extra] });
    const gateway = recordedGateway({
      'deck.plan': [plan],
      'deck.cards': [cards],
      // AC70 also returns an item whose stem is not in the file: dropped after one retry.
      'deck.papers': [extracted([{ number: '9', stem: 'An invented stem', options: null, topic: 2, answer: null, gloss: null }]), { items: [] }, extracted()],
      'deck.answers': [
        { answers: [{ id: 'ac-1', answer: 'B', explanation: 'The carotid sinus nerve is a branch of CN IX.', basis: 'handout', recallNote: null, core: false }] },
        { answers: [{ id: 'ac-1', answer: 'B', explanation: 'The carotid sinus nerve is a branch of CN IX.', basis: 'handout', recallNote: null, core: true }] },
      ],
    });
    const job = newDeckJob('q1', [reg], { course: 'CVS I', brand: 'Peer support 82', papers: [paper('AC70', 'AC70 CVS.pdf'), paper('AC72', 'AC72 CVS.pdf')] });
    const done = await runDeck(job, deps(gateway), 'answers');
    expect(done.pool).toHaveLength(1);
    expect(done.pool[0]).toMatchObject({ topic: 1, years: ['AC70', 'AC72'] });
    expect(done.paperReport!.dropped).toEqual([{ file: 'AC70 CVS.pdf', number: '9', reason: 'the stem is not word for word in the file' }]);
    expect(done.issues).toEqual([]);
    expect(JSON.stringify(gateway.calls.filter((c) => c.task === 'deck.answers')[1]!.content)).toContain('Mark about half');

    const items = deckDoc(done, (s, p) => `img/${s}-${p}.jpg`).sections[0]!.items.map((it) => `${it.t}:${it.id}`);
    expect(items).toEqual(['c:R-C1', 'q:R1', 'c:R-C2']);
    const html = renderDeck(deckDoc(done, (s, p) => `img/${s}-${p}.jpg`), 'student');
    expect(html).toContain('"t":"q","id":"R1","src":"AC70 · AC72","core":true,"keep":true');
    expect(html).toContain('"a":1,"ex":"The carotid sinus nerve is a branch of CN IX."');
  });

  it('keeps an official key and shows an uncertain answer as uncertain, never as a guessed letter', () => {
    const item = { id: 'ac-1', topic: 1, stem: STEM, options: OPTS, gloss: null, years: ['AC70'], keyAnswer: 'A', sources: [{ file: 'k', number: '1' }] };
    expect(checkAnswers([{ id: 'ac-1', answer: 'B', explanation: 'CN IX.', basis: 'handout', recallNote: null, core: true }], [item])).toEqual([
      'AC item ac-1 has an official key (A); keep that answer with basis "key", and add a recall note if the lecture disagrees.',
    ]);
    const job: DeckJob = {
      ...newDeckJob('q2', [reg], { course: 'CVS I', brand: 'b' }),
      done: ['plan', 'cards', 'papers', 'answers'],
      plan: plan as never,
      cards: [cards.cards.map((c, i) => ({ ...c, id: `R-C${i + 1}` }))],
      pool: [{ ...item, keyAnswer: null }],
      answers: [[{ id: 'ac-1', answer: 'answer uncertain', explanation: 'The recall is garbled.', basis: 'uncertain', recallNote: 'Two options were lost in the recall.', core: true }]],
    };
    const shown = deckDoc(job, (s, p) => `img/${s}-${p}.jpg`).sections[0]!.items[1]!;
    expect(shown).toMatchObject({ t: 'open', id: 'R1', ans: 'Answer uncertain. Two options were lost in the recall.' });
    expect((shown as { q: string }).q).toContain('A. Vagus nerve · B. Glossopharyngeal nerve');
  });
});
