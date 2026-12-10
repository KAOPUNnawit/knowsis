import { recordedGateway } from '@knowsis/ai';
import { renderDeck } from '@knowsis/engines';
import { describe, expect, it } from 'vitest';
import type { PaperFile } from '../handout/papers.ts';
import type { LectureSource } from '../handout/source.ts';
import { type DeckJob, deckDoc, newDeckJob, runDeck } from './job.ts';
import { checkAnswers } from './questions.ts';
import { expectRule } from '../one-fact.fixture.ts';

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

  describe('on neighbouring cards of one section, different paper items stay apart', () => {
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
    type Read = { number: string; stem: string; options: string[] | null; topic: number; answer: string | null; gloss: null };
    const item = (seizure: 'absence' | 'myoclonic', answer: string | null = null): Read =>
      ({ number: seizure === 'absence' ? '1' : '2', stem: stem(seizure), options: DRUGS, topic: seizure === 'absence' ? 1 : 2, answer, gloss: null });
    const aedPaper = (name: string, year: string, kind: PaperFile['kind'], items: Read[]): PaperFile => ({
      id: name, name, path: '', year, kind,
      pages: [{ page: 1, text: items.map((i) => `${i.number}. ${i.stem} ${(i.options ?? []).map((d, j) => `${'ABCD'[j]}. ${d}`).join(' ')}`).join('\n') }],
    });
    const pool = async (files: Array<{ file: PaperFile; items: Read[] }>) => {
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

    // The same generic stem asked after each card: the card, not the stem, says which drug it asks about.
    const generic = (number: string, topic: number, options: string[] | null, answer: string | null = null): Read =>
      ({ number, stem: 'Which of the following is the drug of choice for this patient?', options, topic, answer, gloss: null });

    it('keeps an AC72 key off an AC70 question that shares its generic stem and two options', async () => {
      const m72 = generic('8', 2, ['Valproate', 'Ethosuximide', 'Lamotrigine', 'Topiramate']);
      const got = await pool([
        { file: aedPaper('AC70 Pharm.pdf', 'AC70', 'paper', [generic('5', 1, DRUGS)]), items: [generic('5', 1, DRUGS)] },
        { file: aedPaper('AC72 Pharm.pdf', 'AC72', 'paper', [m72]), items: [m72] },
        { file: aedPaper('AC72 Pharm key.pdf', 'AC72', 'key', [m72]), items: [{ ...m72, answer: 'A' }] },
      ]);
      expect(got).toMatchObject([
        { topic: 1, years: ['AC70'], keyAnswer: null },
        { topic: 2, years: ['AC72'], keyAnswer: 'A' },
      ]);
    });

    it('keeps both open items of one paper that ask the same generic stem', async () => {
      const both = [generic('3', 1, null), generic('9', 2, null)];
      expect(await pool([{ file: aedPaper('AC70 Pharm.pdf', 'AC70', 'paper', both), items: both }])).toMatchObject([{ topic: 1 }, { topic: 2 }]);
    });

    it('keeps an AC72 open key off an AC70 open question that shares its generic stem', async () => {
      const got = await pool([
        { file: aedPaper('AC70 Pharm.pdf', 'AC70', 'paper', [generic('3', 1, null)]), items: [generic('3', 1, null)] },
        { file: aedPaper('AC72 Pharm key.pdf', 'AC72', 'key', [generic('6', 2, null)]), items: [generic('6', 2, null, 'Valproate')] },
      ]);
      expect(got).toMatchObject([
        { topic: 1, years: ['AC70'], keyAnswer: null },
        { topic: 2, years: ['AC72'], keyAnswer: 'Valproate' },
      ]);
    });

    // One year can have two files (midterm and final) or a paper that restarts its numbering: an item number is not unique.
    const mid = generic('3', 1, null);
    const fin = generic('3', 2, null);
    const midterm = { file: aedPaper('AC70 Pharm midterm.pdf', 'AC70', 'paper', [mid]), items: [mid] };
    const final = { file: aedPaper('AC70 Pharm final.pdf', 'AC70', 'paper', [fin]), items: [fin] };
    const midtermKey = { file: aedPaper('AC70 Pharm midterm key.pdf', 'AC70', 'key', [mid]), items: [{ ...mid, answer: 'Ethosuximide' }] };
    const finalKey = { file: aedPaper('AC70 Pharm final key.pdf', 'AC70', 'key', [fin]), items: [{ ...fin, answer: 'Valproate' }] };

    it('keeps both open items of two files of one year that share a generic stem and an item number', async () => {
      expect(await pool([midterm, final])).toMatchObject([{ topic: 1 }, { topic: 2 }]);
    });

    it.each([
      ['the final key', [finalKey, midtermKey]],
      ['the midterm key', [midtermKey, finalKey]],
    ])('puts each key of one year on its own file’s item, with %s uploaded first', async (_, keys) => {
      expect(await pool([midterm, final, ...keys])).toMatchObject([
        { topic: 1, keyAnswer: 'Ethosuximide' },
        { topic: 2, keyAnswer: 'Valproate' },
      ]);
    });

    it('keeps one file’s key off the other file’s item of that year with the same number and two shared options', async () => {
      const m = generic('5', 1, DRUGS);
      const f = generic('5', 2, ['Valproate', 'Ethosuximide', 'Lamotrigine', 'Topiramate']);
      const got = await pool([
        { file: aedPaper('AC70 Pharm midterm.pdf', 'AC70', 'paper', [m]), items: [m] },
        { file: aedPaper('AC70 Pharm final.pdf', 'AC70', 'paper', [f]), items: [f] },
        { file: aedPaper('AC70 Pharm final key.pdf', 'AC70', 'key', [f]), items: [{ ...f, answer: 'A' }] },
      ]);
      expect(got).toMatchObject([
        { topic: 1, keyAnswer: null },
        { topic: 2, keyAnswer: 'A' },
      ]);
    });

    it('keeps both items of a paper that restarts its numbering', async () => {
      const both = [generic('3', 1, DRUGS), generic('3', 2, null)];
      expect(await pool([{ file: aedPaper('AC70 Pharm.pdf', 'AC70', 'paper', both), items: both }])).toMatchObject([{ topic: 1 }, { topic: 2 }]);
    });
  });

  it('shows students the option an official key names when options differ only in case', async () => {
    const q = { number: '12', stem: 'What is the genotype of the affected child?', options: ['AA', 'Aa', 'aa', 'Cannot be determined'], topic: 1, answer: null, gloss: null };
    const text = `12. ${q.stem} A. AA B. Aa C. aa D. Cannot be determined`;
    const gateway = recordedGateway({
      'deck.plan': [plan],
      'deck.cards': [cards],
      'deck.papers': [{ items: [q] }, { items: [{ ...q, answer: 'C' }] }],
      // The writer keeps an official key, as its prompt tells it to.
      'deck.answers': (req) => ({
        answers: [...req.content.flatMap((p) => (p.type === 'text' ? [p.text] : [])).join('\n').matchAll(/id (ac-\d+).*Official key: ([A-H]+)\./g)]
          .map(([, id, answer]) => ({ id, answer, explanation: 'The official key.', basis: 'key', recallNote: null, core: true })),
      }),
    });
    const papers: PaperFile[] = [
      { id: 'p', name: 'AC70 Genetics.pdf', path: '', year: 'AC70', kind: 'paper', pages: [{ page: 1, text }] },
      { id: 'k', name: 'AC70 Genetics key.pdf', path: '', year: 'AC70', kind: 'key', pages: [{ page: 1, text }] },
    ];
    const done = await runDeck(newDeckJob('g', [reg], { course: 'Genetics', brand: 'b', papers }), { ...deps(gateway), paperImage: async () => new Uint8Array([3]) }, 'answers');
    const shown = deckDoc(done, (s, p) => `img/${s}-${p}.jpg`).sections[0]!.items.find((it) => it.t === 'q') as { o: string[]; a: number };
    expect(shown.o[shown.a]).toBe('aa');
  });

  it('shows a key of two letters, or none, as an open question, and keeps two cards that share an id apart', () => {
    const base = newDeckJob('n', [reg], { course: 'CVS I', brand: 'Peer support 82' });
    const item = (id: string, topic: number) => ({ id, topic, stem: STEM, options: OPTS, gloss: null, years: ['AC70'], keyAnswer: null, sources: [{ file: 'p', number: '1' }] });
    const answer = (id: string, letters: string) => ({ id, answer: letters, explanation: 'From the key.', basis: 'key' as const, recallNote: null, core: true });
    const card = { title: 'The arc', lines: ['> {{CN IX}} → {{NTS}} → {{vagus}}'], figures: [] };
    const job: DeckJob = {
      ...base,
      plan: { sections: [plan.sections[0]!, { ...plan.sections[0]!, id: 'Q', short: 'Again' }] } as DeckJob['plan'],
      cards: [[{ ...card, id: 'R-C1' }], [{ ...card, id: 'R-C1' }]],
      pool: [item('ac-1', 1), item('ac-2', 2)],
      answers: [[answer('ac-1', 'AB')], [answer('ac-2', '')]],
    };
    const [first, second] = deckDoc(job, () => 'img.jpg').sections;
    expect(first!.items.map((i) => [i.t, i.id])).toEqual([['c', 'R-C1'], ['open', 'R1']]);
    expect(second!.items.map((i) => [i.t, i.id])).toEqual([['c', 'R-C1'], ['open', 'Q1']]);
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

  it('tells the answers writer the one-fact rule', async () => {
    const gateway = recordedGateway({
      'deck.plan': [plan],
      'deck.cards': [cards],
      'deck.papers': [{ items: [{ number: '1', stem: STEM, options: OPTS, topic: 1, answer: null, gloss: null }] }],
      'deck.answers': [{ answers: [{ id: 'ac-1', answer: 'B', explanation: 'The carotid sinus nerve is a branch of CN IX.', basis: 'handout', recallNote: null, core: true }] }],
    });
    const job = newDeckJob('q3', [reg], { course: 'CVS I', brand: 'Peer support 82', papers: [paper('AC70', 'AC70 CVS.pdf')] });
    await runDeck(job, deps(gateway), 'answers');
    expectRule(gateway.calls, 'deck.answers');
  });

  it('keeps an official key and shows an uncertain answer as uncertain, never as a guessed letter', () => {
    const item = { id: 'ac-1', topic: 1, stem: STEM, options: OPTS, gloss: null, years: ['AC70'], keyAnswer: 'A', sources: [{ file: 'k', number: '1' }] };
    expect(checkAnswers([{ id: 'ac-1', answer: 'B', explanation: 'CN IX.', basis: 'handout', recallNote: null, core: true }], [item])).toEqual([
      'AC item ac-1 has an official key (A); keep that answer with basis "key", and add a recall note if the lecture disagrees.',
    ]);
    // An official key that marks several letters is kept as it is, and only the key may have several.
    const several = { ...item, keyAnswer: 'AB' };
    expect(checkAnswers([{ id: 'ac-1', answer: 'AB', explanation: 'Both nerves.', basis: 'key', recallNote: null, core: true }], [several])).toEqual([]);
    expect(checkAnswers([{ id: 'ac-1', answer: 'A', explanation: 'CN X.', basis: 'key', recallNote: null, core: true }], [several])).toHaveLength(1);
    // A letter with a full stop is no letter, so the deck would show the question open; it goes back to the writer.
    expect(checkAnswers([{ id: 'ac-1', answer: 'A.', explanation: 'CN X.', basis: 'key', recallNote: null, core: true }], [item])).toEqual([
      'AC item ac-1 has an official key (A); keep that answer with basis "key", and add a recall note if the lecture disagrees.',
      'AC item ac-1 has 3 options, so its answer must be one letter from A to C.',
    ]);
    expect(checkAnswers([{ id: 'ac-1', answer: 'AB', explanation: 'Both nerves.', basis: 'handout', recallNote: null, core: true }], [{ ...item, keyAnswer: null }])).toEqual([
      'AC item ac-1 has 3 options, so its answer must be one letter from A to C.',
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
