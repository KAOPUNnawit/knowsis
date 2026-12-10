import { type RecordedGateway, recordedGateway } from '@knowsis/ai';
import { renderDeck } from '@knowsis/engines';
import { describe, expect, it } from 'vitest';
import type { LectureSource } from '../handout/source.ts';
import { type DeckJob, deckDoc, newDeckJob, runDeck } from './job.ts';
import { sectionQuestions } from './order.ts';
import { checkLayers, checkVideoPlan } from './layers.ts';
import { expectRule } from '../one-fact.fixture.ts';

const reg: LectureSource = {
  id: 'reg', name: 'Regulation of BP.pdf', pageCount: 2,
  pages: ['Regulation of blood pressure', 'Baroreceptor reflex: carotid sinus (CN IX) → NTS'].map((text, i) => ({ page: i + 1, text, landscape: true })),
};
const card = { id: 'R-C1', title: 'The pressure reflex arc', lines: ['> BP ↑ → carotid sinus ({{CN IX}}) → {{NTS}}', '! the sinus is a {{baroreceptor}}'], figures: [{ page: 2, caption: 'The arc' }] };
const pool = [{ id: 'ac-1', topic: 1, stem: 'Which nerve carries the carotid sinus afferents?', options: ['Vagus', 'Glossopharyngeal'], gloss: null, years: ['AC70'], keyAnswer: null, sources: [{ file: 'p', number: '1' }] }];
const answered = (): DeckJob => ({
  ...newDeckJob('l1', [reg], { course: 'CVS I', brand: 'Peer support 82' }),
  done: ['plan', 'cards', 'papers', 'answers'],
  plan: { sections: [{ id: 'R', short: 'Regulation', title: 'Regulation of blood pressure', kind: 'Lecture', blurb: 'Reflexes.', source: 'reg', from: 1, to: 2 }] },
  cards: [[card]],
  pool,
  answers: [[{ id: 'ac-1', answer: 'B', explanation: 'The carotid sinus nerve is a branch of CN IX.', basis: 'handout', recallNote: null, core: true }]],
});
const thai = (n: number, text = 'ความดันขึ้น → ชีพจรลดลง') => Array.from({ length: n }, (_, i) => `${text} ${i + 1}`);
const good = {
  big: 'ความดันขึ้น → baroreceptor ส่งสัญญาณ → ปรับกลับ',
  traps: thai(3, 'carotid body ไม่ใช่ baroreceptor'),
  open: 'Today we follow one reflex.',
  summary: ['Stretch drives the reflex.', 'CN IX carries the sinus.', 'CN X carries the arch.', 'The NTS integrates.', 'Vagus slows the heart.'],
  cards: [{ id: 'R-C1', keyPoints: thai(2), explain: thai(3, '<b>Baroreflex</b> BP ↑ → vagus ↑ → HR ลดลง'), notes: [{ text: 'เปรียบเหมือน thermostat', settled: true }, { text: 'อาจเป็นเพราะ vagal tone สูงขณะพัก', settled: false }, { text: 'carotid massage → HR ลดลง', settled: true }], diagram: 'BP -> sinus\n  |\n  v\nNTS -> vagus', say: 'Follow the arrows from stretch to heart rate.' }],
  questions: [{ id: 'R1', bullets: ['Carotid sinus nerve มาจาก <b>CN IX</b>'], say: 'Which nerve is it?' }],
};

const plan = { videos: [{ label: 'Video 1', sections: ['R'], covers: 'The baroreceptor reflex.', minutes: '10–15 min' }] };
const deps = (gateway: RecordedGateway) => ({ gateway, pdf: async () => new Uint8Array([1]), image: async () => new Uint8Array([2]), save: async () => {} });
const studentDeck = (job: DeckJob) => renderDeck(deckDoc(job, (s, p) => `img/${s}-${p}.jpg`), 'student');

describe('Thai and tutor layers', () => {
  it('numbers the questions the way the deck shows them', () => {
    expect(sectionQuestions(answered(), 0).map((q) => [q.id, q.card])).toEqual([['R1', 0]]);
  });

  it('flags " · " between facts in any layer line and passes the split bullets', () => {
    const qs = [{ id: 'R1', text: 'Which nerve?', core: true, uncertain: false }];
    const dotted = { ...good, traps: ['ก · ข', ...good.traps.slice(1)] };
    const withDot = checkLayers({ ...dotted, questions: [{ id: 'R1', bullets: ['ไวกัส · กลอสโซ'], say: 'Say.' }] }, [card], qs);
    expect(withDot).toHaveLength(2);
    expect(withDot[0]).toContain('joins facts with " · "');
    expect(withDot[0]).toContain('give each fact its own bullet or line, or drop the minor fact');
    expect(checkLayers(good, [card], qs)).toEqual([]);
  });

  it('names each broken layer rule', () => {
    const qs = [{ id: 'R1', text: 'Which nerve?', core: true, uncertain: false }];
    expect(checkLayers(good, [card], qs)).toEqual([]);
    const bad = {
      ...good,
      traps: ['only English traps'],
      cards: [{ ...good.cards[0]!, id: 'R-C9', notes: [{ text: 'เพราะ vagal tone สูง', settled: false }], diagram: 'BP → ชีพจร' }],
      questions: [{ id: 'R7', bullets: ['English only'], say: null }],
    };
    expect(checkLayers(bad, [card], qs)).toEqual([
      'Give 3 to 5 common exam traps, in Thai.',
      'Layers name card R-C9, which is not a card of this section.',
      'card R-C9: the tutor notes are 3 to 5 brief Thai bullets.',
      'card R-C9: a tutor note marked unsettled must say อาจเป็นเพราะ.',
      'card R-C9: the diagram is plain English and ASCII; Thai marks break its alignment.',
      'Card R-C1 has no layers.',
      'Layers name question R7, which is not a question of this section.',
      'Question R1 has no answer bullets.',
    ]);
    expect(checkVideoPlan({ videos: [{ label: 'Video 1', sections: ['R', 'Q'], covers: 'All.', minutes: '20 min' }] }, ['R'])).toEqual(['The plan names section Q, which the deck does not have.']);
  });

  it('tells the layers writer the one-fact rule', async () => {
    const gateway = recordedGateway({ 'deck.layers': [good], 'deck.videos': [plan] });
    await runDeck(answered(), deps(gateway), 'layers');
    expectRule(gateway.calls, 'deck.layers');
  });

  it('writes the layers with a repair round, plans the videos, and the decks show them', async () => {
    const orphan = { ...good, questions: [] };
    const gateway = recordedGateway({ 'deck.layers': [orphan, good], 'deck.videos': [plan] });
    const job = await runDeck(answered(), deps(gateway), 'layers');
    expect(job.done.at(-1)).toBe('layers');
    expect(job.issues).toEqual([]);
    expect(JSON.stringify(gateway.calls[0]!.content)).toContain('- question R1 (core): Which nerve carries the carotid sinus afferents? Options: A. Vagus; B. Glossopharyngeal. Answer: B. The carotid sinus nerve is a branch of CN IX.');
    expect(JSON.stringify(gateway.calls[1]!.content)).toContain('Question R1 has no answer bullets.');
    const doc = deckDoc(job, (s, p) => `img/${s}-${p}.jpg`);
    const student = renderDeck(doc, 'student');
    const tutor = renderDeck(doc, 'tutor');
    expect(student).toContain('window.THAI_Q = {"R1":["Carotid sinus nerve มาจาก <b>CN IX<\\/b>"]}');
    expect(student).not.toContain('TUTOR_NOTES');
    expect(tutor).toContain('"R-C1":{"b":["เปรียบเหมือน thermostat","อาจเป็นเพราะ vagal tone สูงขณะพัก","carotid massage → HR ลดลง"],"d":["BP -> sinus","  |","  v","NTS -> vagus"]}');
    expect(tutor).toContain('"part":"Video 1","time":"10–15 min","open":"Today we follow one reflex."');
    expect(tutor).toContain('"say":{"R-C1":"Follow the arrows from stretch to heart rate.","R1":"Which nerve is it?"}');
  });

  it('gives an unsettled answer no Thai bullets, so the deck keeps "Answer uncertain." and its recall note', async () => {
    const asked = [{ id: 'R1', text: 'Which nerve?', core: true, uncertain: true }];
    expect(checkLayers({ ...good, questions: [{ id: 'R1', bullets: [], say: 'What would you answer, and why?' }] }, [card], asked)).toEqual([]);
    expect(checkLayers(good, [card], asked)).toEqual(['Question R1 has no settled answer, so it takes no answer bullets; never state an answer for it.']);
    expect(checkLayers({ ...good, questions: [] }, [card], asked)).toEqual(['Question R1 is core, so it needs a SAY line.']);
    expect(checkLayers({ ...good, questions: [] }, [card], [{ ...asked[0]!, core: false }])).toEqual([]);

    // The writer is told the answer is unsettled and never sees a guess. One that answers it anyway through every repair
    // round keeps the issue listed, and its bullets never reach the deck.
    const job = answered();
    const unsettled = { ...job, answers: [[{ ...job.answers[0]![0]!, answer: 'answer uncertain', basis: 'uncertain' as const, recallNote: 'AC72 recall says B, another says A.' }]] };
    const gateway = recordedGateway({ 'deck.layers': [good, good, good], 'deck.videos': [plan] });
    const done = await runDeck(unsettled, deps(gateway), 'layers');
    const request = JSON.stringify(gateway.calls[0]!.content);
    expect(request).toContain('- question R1 (core) (answer uncertain): Which nerve carries the carotid sinus afferents? Options: A. Vagus; B. Glossopharyngeal.');
    expect(request).not.toContain('Answer:');
    expect(done.issues).toEqual([{ stage: 'layers', section: 'R', message: 'Question R1 has no settled answer, so it takes no answer bullets; never state an answer for it.' }]);
    const student = studentDeck(done);
    expect(student).toContain('window.THAI_Q = {};');
    expect(student).toContain('"ans":"Answer uncertain. AC72 recall says B, another says A."');
    // Its SAY line went with its bullets: the writer that answered in one would answer in the other.
    expect(renderDeck(deckDoc(done, (s, p) => `img/${s}-${p}.jpg`), 'tutor')).not.toContain('Which nerve is it?');
  });

  it('keeps the recall note of a settled open answer beside its Thai bullets', async () => {
    const job = answered();
    const open = { ...job, pool: [{ ...pool[0]!, options: null }], answers: [[{ ...job.answers[0]![0]!, answer: 'Glossopharyngeal nerve', recallNote: 'One recall names the vagus.' }]] };
    const done = await runDeck(open, deps(recordedGateway({ 'deck.layers': [good], 'deck.videos': [plan] })), 'layers');
    const student = studentDeck(done);
    expect(student).toContain('window.THAI_Q = {"R1":["Carotid sinus nerve มาจาก <b>CN IX<\\/b>"]}');
    expect(student).toContain('"ans":"Glossopharyngeal nerve. The carotid sinus nerve is a branch of CN IX.","flag":"One recall names the vagus."');
  });

  it("keeps each section's layers on its own cards when the writer names another section's card", async () => {
    const job = answered();
    const two: DeckJob = {
      ...job,
      plan: { sections: [job.plan!.sections[0]!, { ...job.plan!.sections[0]!, id: 'L', short: 'Lab', title: 'The lab', kind: 'Lab' }] },
      cards: [[card], [{ ...card, id: 'L-C1', title: 'Reading the trace' }]],
      answers: [job.answers[0]!, []],
    };
    const stray = { ...good, cards: [{ ...good.cards[0]!, keyPoints: ['จุดสำคัญของ lab'] }], questions: [] };
    const gateway = recordedGateway({ 'deck.layers': [good, stray, stray, stray], 'deck.videos': [{ videos: [{ ...plan.videos[0]!, sections: ['R', 'L'] }] }] });
    const done = await runDeck(two, deps(gateway), 'layers');
    expect(done.issues.map((i) => `${i.section}: ${i.message}`)).toEqual(['L: Layers name card R-C1, which is not a card of this section.', 'L: Card L-C1 has no layers.']);
    expect(studentDeck(done)).toContain(`window.THAI_CONCEPT = ${JSON.stringify({ 'R-C1': good.cards[0]!.keyPoints })};`);
  });

  it('flags a mark left open, and an explanation far past 400 characters without counting its marks', () => {
    const qs = [{ id: 'R1', text: 'Which nerve?', core: true, uncertain: false }];
    const explain = (explain: string[]) => ({ ...good, cards: [{ ...good.cards[0]!, explain }] });
    expect(checkLayers(explain(['<b>Baroreflex BP ↑ → HR ลดลง', ...thai(2)]), [card], qs)).toEqual(['Close every <b>, <i>, <sub> and <sup> you open, in: <b>Baroreflex BP ↑ → HR ลดลง']);
    const line = (n: number) => `<b>ก</b>${'ข'.repeat(n - 1)}`;
    expect(checkLayers(explain([line(200), line(200), line(100)]), [card], qs)).toEqual([]);
    expect(checkLayers(explain([line(200), line(200), line(101)]), [card], qs)).toEqual(['card R-C1: the Thai explanation runs to 501 characters, past about 400; shorten it.']);
  });

  it('gives the video plan two repair rounds', async () => {
    const wrong = { videos: [{ ...plan.videos[0]!, sections: ['Q'] }] };
    const gateway = recordedGateway({ 'deck.layers': [good], 'deck.videos': [wrong, wrong, plan] });
    const done = await runDeck(answered(), deps(gateway), 'layers');
    expect(done.issues).toEqual([]);
    expect(done.videoPlan).toEqual(plan);
    expect(gateway.calls.filter((c) => c.task === 'deck.videos')).toHaveLength(3);
  });
});
