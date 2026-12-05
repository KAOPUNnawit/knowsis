import { recordedGateway } from '@synapse/ai';
import { renderDeck } from '@synapse/engines';
import { describe, expect, it } from 'vitest';
import type { LectureSource } from '../handout/source.ts';
import { type DeckJob, deckDoc, newDeckJob, runDeck } from './job.ts';
import { sectionQuestions } from './order.ts';
import { checkLayers, checkVideoPlan } from './layers.ts';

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
  cards: [{ id: 'R-C1', keyPoints: thai(2), explain: thai(3, '<b>Baroreflex</b> BP ↑ → vagus ↑ → HR ลดลง'), notes: [{ text: 'เปรียบเหมือน thermostat', settled: true }, { text: 'อาจเป็นเพราะ vagal tone สูงขณะพัก', settled: false }, { text: 'carotid massage → HR ลดลง', settled: true }], diagram: 'BP -> sinus -> NTS -> vagus', say: 'Follow the arrows from stretch to heart rate.' }],
  questions: [{ id: 'R1', bullets: ['Carotid sinus nerve มาจาก <b>CN IX</b>'], say: 'Which nerve is it?' }],
};

describe('Thai and tutor layers', () => {
  it('numbers the questions the way the deck shows them', () => {
    expect(sectionQuestions(answered(), 0).map((q) => [q.id, q.card])).toEqual([['R1', 'R-C1']]);
  });

  it('names each broken layer rule', () => {
    const qs = [{ id: 'R1', text: 'Which nerve?', core: true }];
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
      'question R7: give 1 to 3 Thai answer bullets.',
      'Question R1 has no answer bullets.',
    ]);
    expect(checkVideoPlan({ videos: [{ label: 'Video 1', sections: ['R', 'Q'], covers: 'All.', minutes: '20 min' }] }, ['R'])).toEqual(['The plan names section Q, which the deck does not have.']);
  });

  it('writes the layers with a repair round, plans the videos, and the decks show them', async () => {
    const orphan = { ...good, questions: [] };
    const gateway = recordedGateway({ 'deck.layers': [orphan, good], 'deck.videos': [{ videos: [{ label: 'Video 1', sections: ['R'], covers: 'The baroreceptor reflex.', minutes: '10–15 min' }] }] });
    const job = await runDeck(answered(), { gateway, pdf: async () => new Uint8Array([1]), image: async () => new Uint8Array([2]), save: async () => {} }, 'layers');
    expect(job.done.at(-1)).toBe('layers');
    expect(job.issues).toEqual([]);
    expect(JSON.stringify(gateway.calls[1]!.content)).toContain('Question R1 has no answer bullets.');
    const doc = deckDoc(job, (s, p) => `img/${s}-${p}.jpg`);
    const student = renderDeck(doc, 'student');
    const tutor = renderDeck(doc, 'tutor');
    expect(student).toContain('window.THAI_Q = {"R1":["Carotid sinus nerve มาจาก <b>CN IX<\\/b>"]}');
    expect(student).not.toContain('TUTOR_NOTES');
    expect(tutor).toContain('"R-C1":{"b":["เปรียบเหมือน thermostat","อาจเป็นเพราะ vagal tone สูงขณะพัก","carotid massage → HR ลดลง"],"d":"BP -&gt; sinus -&gt; NTS -&gt; vagus"}');
    expect(tutor).toContain('"part":"Video 1","time":"10–15 min","open":"Today we follow one reflex."');
    expect(tutor).toContain('"say":{"R-C1":"Follow the arrows from stretch to heart rate.","R1":"Which nerve is it?"}');
  });
});
