import { describe, expect, it } from 'vitest';
import { deckRawText, writeDeckClaim } from '../deck/factcheck.ts';
import { type DeckJob, newDeckJob } from '../deck/job.ts';
import { type HandoutJob, newHandoutJob } from './job.ts';
import { rawTextAt, writeClaim } from './review.ts';

// Answer fixes crossed with each other, so no shape of answer or reason is missed. The keys and reasons hold every
// answer and reason of the earlier shape probes (#206), and these shape probes: an answer that ends in a lone capital,
// a number, a dotted abbreviation, a bracket, a Thai word, a Roman numeral or a unit, and a reason that opens
// lower-case, with a capital, a number, a bracket, "e.g.", "because", a Thai word or an initial; and the names shortened
// before a capital of #324. No fact is asserted.
const KEYS = [
  'E. coli', 'S. aureus', 'N. meningitidis', 'C. difficile toxin', 'Staph. aureus', 'C. difficile', 'U.S. Food and Drug Administration', 'e.g. aspirin',
  'i.e. aspirin', 'Aspirin, i.e. ASA', '8 a.m', 'Amoxicillin p.o', 'Amoxicillin p.o. b.i.d', 'Made in the U.S', 'Aspirin vs. heparin', 'Twice daily (b.i.d.)',
  'Vagus nerve, e.g. CN X', 'Hep. B', 'Vit. K', 'Staph. Aureus', 'Fig. 3', 'No. 2', 'Hep. B vaccine', 'Vit. K deficiency', 'approx. 5 mg', 'Dr. Snow',
  'St. Louis encephalitis', '0.5 mg', '5.5 mmol/L', 'T10', 'Atropine 0.5 mg IV', 'UROD', 'Vagus nerve', 'Glossopharyngeal nerve', 'B', 'Warfarin', 'C',
  'เส้นประสาทเวกัส', 'AC', 'Vagus nerve (CN X)', 'พาราเซตามอล 500 มก. ทุก 6 ชม', '5 มก./กก./วัน', '10 มก./กก. ทุก 8 ชม', 'ภาวะขาดวิตามินบี 12', 'ร.พ. ศิริราช',
  'กรุงเทพฯ', 'ไซยาไนด์', 'พ.ศ. 2560', '2 ซม. ใต้ขอบชายโครง', '0.9% NaCl', 'pH 7.35', 'pH 7.35-7.45', '0.5', '1.5 mg/kg', '.5 mg', '5', '5 mg/kg/day',
  'Amoxicillin 500 mg t.d.s', 'Amoxicillin 500 mg b.i.d. for 7 days', '1 mg/kg IV q.6h', 'Morphine 2.5-5 mg s.c. prn', '10 mL/kg', '3.5-5.0 mmol/L', '3.5 to 5',
  'b.i.d', 'Twice daily, i.e. b.i.d', 'q.d. dosing', 'Infection with B. fragilis', 'Bacteroides (B. fragilis)', 'Treat H. pylori', 'Treat H. Pylori',
  'Described by J. Snow', 'E. coli and S. aureus', 'Hepatitis B', 'Vitamin K', 'Factor X', 'CN V', 'Type I', 'Category X', 'Vitamin A', 'No',
  'Heparin vs. Warfarin', 'Heparin vs. warfarin', 'CN IX (glossopharyngeal)', 'Stage 2', 'Vagus nerve or CN X', '5 mg/kg', 'Treat H. Pylori eradication', 'E.coli',
  'CN IX', 'CN X', 'Type II', 'Factor VIII', 'Hepatitis B (HBV)', 'ภาวะขาดวิตามินบี', '120 mmHg', '40 mg', 'Vitamin B12', 'Lead poisoning',
  'Staph. Aureus infection', 'Strep. Pyogenes', 'Bacteroides (B. Fragilis)',
];
const REASONS = [
  'Gram negative rod.', 'It is the commonest cause.', 'See slide 3.', 'It causes colitis.', 'Gram negative rod. See slide 3.', '2 slides say so.',
  'See slide 3. It is on the list.', 'See slide 3. It approves drugs.', 'A vaccine exists.', 'He mapped the pump.', 'A mosquito spreads it.',
  'UROD is deficient; give .5 of the dose.', '2 slides say so. See slide 3.', '10% of the slides say so. See slide 3.', '(See slide 3.)', '“Slide 3” says so.',
  "'Slide 3' says so.", 'เพราะสไลด์ 3 บอกไว้', 'because the slide says so.', 'because the slide says so. See slide 3.', 'eGFR is on slide 3. See slide 4.',
  'e.g. slide 3 shows it. See slide 4.', '๓ สไลด์บอกไว้', 'It carries the carotid sinus afferents. See slide 2.',
  'The carotid sinus nerve is a branch of the glossopharyngeal nerve (CN IX).', 'A. fib is the reason.', 'A branch carries it.', 'X. See slide 3.',
  'Because the slide says so. See slide 3.', 'เพราะสไลด์ 3', 'It carries the carotid sinus afferents.', 'Because the slide says so.', 'Old reason.',
  'ดูสไลด์ 3. See slide 3.', 'Both are marked.', 'CN X. See slide 3.', 'เพราะไข้สูง', 'ให้วันละครั้ง', 'ดูสไลด์ 3', 'ยับยั้ง cytochrome c oxidase. ดูสไลด์ 3',
  'เพราะ 2 สไลด์บอกไว้. See slide 3.', 'Isotonic saline is the first fluid.', 'Below it is acidaemia.', '2 doses a day.', '1 L over 1 h.', 'Give it in two doses.',
  'given in two doses. See slide 3.', 'Repeat every 3-5 min.', '20 mL/kg in shock.', 'He mapped cholera.', 'It spreads by blood.',
  'because warfarin blocks it. See slide 3.', 'spread by blood. See slide 3.', 'activated by both pathways. See slide 3.', 'sensory to the face. See slide 3.',
  'mediated by IgE. See slide 3.', 'teratogenic in pregnancy. See slide 3.', 'because warfarin blocks it.', 'deficiency causes night blindness. See slide 3.',
  'e.g. warfarin blocks it. See slide 3.', 'The slide says otherwise.', 'because it is. See slide 3.', '3 slides say so. See slide 4.', 'because\nthe slide says so.',
  '2 slides say so\nSee slide 3.', 'carotid sinus nerve is a branch of CN IX\n(slide 3)', 'given twice a day\nfor 10 days.', 'It carries taste\nfrom the epiglottis.',
  'Two slides say so.', '(slide 3) shows it. See slide 4.', 'S. aureus is the commonest cause. See slide 3.', 'E. coli makes it. See slide 3.',
  'i.e. the vagus. See slide 3.', 'vs. the vagus, it is. See slide 3.', 'approx. 5 mg is given. See slide 3.', 'St. Louis is near. See slide 3.',
  'Dr. Snow said so. See slide 3.', 'U.S. guidance says so. See slide 3.', 'p.o. is fine. See slide 3.', 'B. fragilis is anaerobic. See slide 3.',
  'IX is its number. See slide 3.', 'ใช้ CN IX. ดูสไลด์ 3',
];

const source = { id: 'reg', name: 'Regulation of BP.pdf', pageCount: 2, pages: ['Regulation of blood pressure', 'Carotid sinus (CN IX) → NTS'].map((text, i) => ({ page: i + 1, text, landscape: true })) };

/** The open AC item ac-1 on handout topic 1, answered `answer` with `explanation`; `keyAnswer` is the official key. */
const handout = (answer: string, keyAnswer: string | null, explanation: string): HandoutJob => ({
  ...newHandoutJob('job', source),
  pool: [{ id: 'ac-1', topic: 1, stem: 'Which nerve is it?', options: null, gloss: null, years: ['AC80'], keyAnswer, sources: [{ file: 'a', number: '1' }] }],
  pages: [{
    sections: [{ heading: 'Afferents', bullets: [{ text: 'The sinus uses [[CN IX]].', contrast: null, pages: [2] }] }],
    mnemonic: null, lookalike: null, usmle: null, diagram: null, checks: [],
    acKey: [{ id: 'ac-1', answer, explanation, basis: keyAnswer ? 'key' : 'handout', recallNote: null }],
  }],
});

/** The same item as deck question R1, with its Thai answer bullet and SAY line. */
const deck = (answer: string, keyAnswer: string | null, explanation: string): DeckJob => ({
  ...newDeckJob('f1', [source], { course: 'CVS I', brand: 'Peer support 82' }),
  done: ['plan', 'cards', 'papers', 'answers', 'layers'],
  plan: { sections: [{ id: 'R', short: 'Regulation', title: 'Regulation of blood pressure', kind: 'Lecture', blurb: 'Reflexes.', source: 'reg', from: 1, to: 2 }] },
  cards: [[{ id: 'R-C1', title: 'The pressure reflex arc', lines: ['## Afferent limb', '> carotid sinus ({{CN IX}}) → {{NTS}}', '! the sinus is a {{baroreceptor}}'], figures: [] }]],
  pool: [{ id: 'ac-1', topic: 1, stem: 'Which nerve is it?', options: null, gloss: null, years: ['AC70'], keyAnswer, sources: [{ file: 'p', number: '1' }] }],
  answers: [[{ id: 'ac-1', answer, explanation, basis: keyAnswer ? 'key' : 'handout', recallNote: null, core: true }]],
  layers: [{
    big: 'ความดันขึ้น → baroreceptor ส่งสัญญาณ', traps: [], open: 'Today we follow one reflex.', summary: ['Stretch drives the reflex.'],
    cards: [{ id: 'R-C1', keyPoints: ['sinus ใช้ CN IX'], explain: [], notes: [], diagram: null, say: 'Follow the arrows.' }],
    questions: [{ id: 'R1', bullets: ['carotid sinus nerve มาจาก CN IX'], say: 'Which nerve is it?' }],
  }],
  issues: [],
});

type Stored = { answer: string; explanation: string; basis: string; recallNote: string | null; thai?: string[] };
/** A write path as the Studio drives it: the item as stored, the Edit box's text, and a save of new text. */
interface WritePath<J> {
  name: string;
  job: (answer: string, keyAnswer: string | null, explanation: string) => J;
  box: (job: J) => string;
  save: (job: J, text: string) => J;
  stored: (job: J) => Stored;
}
const HANDOUT: WritePath<HandoutJob> = {
  name: 'handout',
  job: handout,
  box: (job) => rawTextAt(job, 't1.ac.ac-1')!,
  save: (job, text) => writeClaim(job, 't1.ac.ac-1', text.trim()),
  stored: (job) => job.pages[0]!.acKey[0]!,
};
const DECK: WritePath<DeckJob> = {
  name: 'deck',
  job: deck,
  box: (job) => deckRawText(job, 'R1.a')!,
  save: (job, text) => writeDeckClaim(job, 'R1.a', text.trim()),
  stored: (job) => ({ ...job.answers[0]![0]!, thai: job.layers[0]!.questions[0]!.bullets }),
};
/** Saves `text`, or gives the refusal's message. */
const attempt = <J>(p: WritePath<J>, job: J, text: string): J | string => {
  try {
    return p.save(job, text);
  } catch (error) {
    return (error as Error).message;
  }
};
const save = <J>(p: WritePath<J>, job: J, text: string): J | undefined => {
  const after = attempt(p, job, text);
  return typeof after === 'string' ? undefined : after;
};

/** `answer` as a refusal says to type it: with no space after a full stop it names inside the answer, if it says so. */
function typedAs(message: string, answer: string): string {
  const [, named] = /after "([^"]*)" may end the answer or be part of it\.[^]*no space after it/.exec(message) ?? [];
  return named !== undefined && answer.startsWith(`${named}. `) ? `${named}.${answer.slice(named.length + 2)}` : answer;
}
/**
 * The fix a refusal tells the person to type for `answer` and `reason`, built from the form its message names, or none
 * when it names no form this test can follow. A message that names a form which is refused again fails the properties.
 */
function retyped(message: string, answer: string, reason: string): string | undefined {
  if (message.includes('on a line of its own under "Answer:"')) return `Answer:\n${typedAs(message, answer)}\n${reason}`;
  if (/start the reason after it with a capital letter|<Why, starting with a capital letter>/.test(message)) return `Answer: ${answer}. ${reason.charAt(0).toUpperCase()}${reason.slice(1)}`;
  return undefined;
}
/** Saves `text`, or, when it is refused, the fix retyped as its message says. */
const saveOrRetype = <J>(p: WritePath<J>, job: J, text: string, answer: string, reason: string): { after: J | undefined; refused: boolean } => {
  const first = attempt(p, job, text);
  if (typeof first !== 'string') return { after: first, refused: false };
  const again = retyped(first, answer, reason);
  return { after: again === undefined ? undefined : save(p, job, again), refused: true };
};
const show = (s: Stored) => `${JSON.stringify(s.answer)} basis ${s.basis}${s.recallNote ? `, note ${JSON.stringify(s.recallNote)}` : ''}${s.thai?.length === 0 ? ', Thai bullets gone' : ''}`;

/** Every fix `form(key, reason)` on an item keyed so that stores anything but the key, or, if `refusable` is false, is refused. */
function keyMoved<J>(p: WritePath<J>, form: (key: string, reason: string) => string, refusable: boolean): string[] {
  const wrong: string[] = [];
  for (const key of KEYS) {
    for (const written of [key, `${key}.`]) {
      const job = p.job(key, written, 'Old reason.');
      for (const reason of REASONS) {
        const fix = form(key, reason);
        const after = save(p, job, fix);
        const s = after && p.stored(after);
        if (s ? s.answer !== key || s.basis !== 'key' || s.recallNote !== null || s.thai?.length === 0 : !refusable) wrong.push(`${p.name}, key ${JSON.stringify(written)}: ${JSON.stringify(fix)} -> ${s ? show(s) : 'refused'}`);
      }
    }
  }
  return wrong;
}

/**
 * Every fix `form(answer, reason)` that gives a new answer on an item that held another, and stores anything but that
 * answer and reason, saved as typed or, when refused, retyped as its message says. A lone letter is left out: on an item
 * with no letter key, "B. because …" reads as an initial, as #257 left it.
 */
function answerMoved<J>(p: WritePath<J>, form: (answer: string, reason: string) => string): string[] {
  const wrong: string[] = [];
  for (const answer of KEYS.filter((a) => !/^\p{Lu}$/u.test(a))) {
    for (const reason of REASONS) {
      const job = p.job('West Nile virus', null, 'Old reason.');
      const fix = form(answer, reason);
      const first = attempt(p, job, fix);
      const refused = typeof first === 'string';
      const again = refused ? retyped(first, answer, reason) : undefined;
      const after = refused ? (again === undefined ? undefined : save(p, job, again)) : first;
      const meant = refused ? typedAs(first, answer) : answer;
      const s = after && p.stored(after);
      if (s?.answer !== meant || s.explanation.toLowerCase() !== reason.toLowerCase()) {
        wrong.push(`${p.name}: ${JSON.stringify(fix)}${refused ? ` refused, retyped ${JSON.stringify(again)}` : ''} -> ${s ? `${JSON.stringify(s.answer)}, reason ${JSON.stringify(s.explanation)}` : 'refused'}`);
      }
    }
  }
  return wrong;
}

/**
 * Every stored answer whose Edit box, saved unchanged or typed again as its refusal says, stores another or is refused
 * again; and how many unchanged saves are refused. The
 * answer is stored as the writer left it on the key, or by a fix in one line on an item with or without a key, or by
 * a fix with the answer on its own line, which reads the same with or without one.
 */
function boxMoved<J>(p: WritePath<J>): { moved: string[]; refused: number; saved: number } {
  const moved: string[] = [];
  let refused = 0;
  let saved = 0;
  for (const answer of KEYS) {
    for (const reason of REASONS) {
      const forms: Array<[string, J | undefined]> = [
        ['the key as the writer stored it', p.job(answer, answer, reason)],
        ['the key after a fix in one line', save(p, p.job(answer, answer, 'Old reason.'), `Answer: ${answer}. ${reason}`)],
        ['no key, after a fix in one line', save(p, p.job('West Nile virus', null, 'Old reason.'), `Answer: ${answer}. ${reason}`)],
        ['the key after a fix with the answer on its own line', save(p, p.job(answer, answer, 'Old reason.'), `Answer:\n${answer}\n${reason}`)],
      ];
      for (const [how, job] of forms) {
        if (!job) continue;
        const before = p.stored(job);
        // A refused box has a way out, the one its message names.
        const { after, refused: again } = saveOrRetype(p, job, p.box(job), before.answer, before.explanation);
        saved++;
        if (again) refused++;
        if (!after || show(p.stored(after)) !== show(before)) {
          moved.push(`${p.name}, ${how}, ${JSON.stringify(reason)}: ${show(before)} -> box ${JSON.stringify(p.box(job))}${again ? ' refused, retyped as its message says' : ''} -> ${after ? show(p.stored(after)) : 'refused'}`);
        }
      }
    }
  }
  return { moved, refused, saved };
}

/** Reasons that open, after a key letter's full stop, with a dotted abbreviation, a number or a capital word. */
const LETTER_REASONS = [
  ...REASONS, 'I.V. is faster.', 'U.S. guidance says so.', 'E.g. slide 3 shows it.', 'I.e. the vagus.', 'P.o. is fine.', '2 doses are given.',
  'Two doses are given.', 'mRNA vaccines exist.', 'เพราะเป็น DNA virus',
];

/**
 * Every fix "Answer: <letter>. <reason>" on an open item keyed by that letter, stored as the key or as another letter,
 * that stores anything but the key with that reason, saved as typed or, when refused, retyped as its message says.
 */
function letterMoved<J>(p: WritePath<J>): string[] {
  const moved: string[] = [];
  for (const key of ['B', 'C']) {
    for (const written of [key, `${key}.`]) {
      for (const stored of [key, 'D']) {
        for (const reason of LETTER_REASONS) {
          const fix = `Answer: ${key}. ${reason}`;
          const { after, refused: again } = saveOrRetype(p, p.job(stored, written, 'Old reason.'), fix, key, reason);
          const s = after && p.stored(after);
          // The Thai reasons argued for the stored answer, so they go when it moves.
          const meant = s && s.answer === key && s.basis === 'key' && s.recallNote === null && s.explanation.toLowerCase() === reason.toLowerCase() && (stored !== key || s.thai?.length !== 0);
          if (!meant) moved.push(`${p.name}, stored ${stored}, key ${JSON.stringify(written)}: ${JSON.stringify(fix)}${again ? ' refused, retyped as its message says' : ''} -> ${s ? `${show(s)}, reason ${JSON.stringify(s.explanation)}` : 'refused'}`);
        }
      }
    }
  }
  return moved;
}

describe('an answer fix on an open item', () => {
  // The premise two fixes failed on (#206): a rule on the letters around a full stop may say it belongs to the answer.
  // Tested directly where a wrong answer costs most: whatever reason follows the official key repeated whole, the fix
  // keeps the key, as written in the key file with or without a closing full stop, or is refused.
  it('stores the official key repeated whole, then any reason, as the key on the handout and in the deck, or refuses it (property)', () => {
    const fix = (key: string, reason: string) => `Answer: ${key}. ${reason}`;
    expect([...keyMoved(HANDOUT, fix, true), ...keyMoved(DECK, fix, true)]).toEqual([]);
  }, 30_000);

  // The way out a refusal names, typed with the key: it is always the key, so a refusal never leaves the key unreachable.
  it('stores the official key typed on a line of its own, then any reason on the next, as the key on the handout and in the deck (property)', () => {
    const fix = (key: string, reason: string) => `Answer:
${key}
${reason}`;
    expect([...keyMoved(HANDOUT, fix, false), ...keyMoved(DECK, fix, false)]).toEqual([]);
  }, 30_000);

  // A saved Job opened again: the Edit box shows the answer stored, as the writer left it or as a fix stored it, and
  // saving it unchanged never moves the answer. It may be refused, which costs the person a retype in the form the
  // refusal names, and that keeps the answer.
  it('saves the Edit box of any stored answer unchanged, or retyped as its refusal says, without moving it, on the handout and in the deck (property)', () => {
    expect([...boxMoved(HANDOUT).moved, ...boxMoved(DECK).moved]).toEqual([]);
  }, 30_000);

  // The letter class: an open item keyed by one letter, as when the paper lost its options. "B. <reason>" may be refused,
  // as "B." may be an initial; retyped as the refusal says, it is the key with that reason, whatever the reason opens with.
  it('stores the key letter, then any reason, as the key on an open item keyed by a letter, typed so or retyped as its refusal says (property)', () => {
    expect([...letterMoved(HANDOUT), ...letterMoved(DECK)]).toEqual([]);
  }, 30_000);

  // A new answer, not the key, so no old answer holds its full stops (#324): typed in one line or on a line of its own,
  // it is the answer typed, or it is refused, and retyped as the refusal says it is the answer typed so.
  it('stores a new answer typed in one line or on a line of its own as typed, or refuses it and stores it retyped as its message says, on the handout and in the deck (property)', () => {
    const oneLine = (answer: string, reason: string) => `Answer: ${answer}. ${reason}`;
    const ownLine = (answer: string, reason: string) => `Answer:\n${answer}\n${reason}`;
    expect([...answerMoved(HANDOUT, oneLine), ...answerMoved(DECK, oneLine), ...answerMoved(HANDOUT, ownLine), ...answerMoved(DECK, ownLine)]).toEqual([]);
  }, 30_000);

  // The forms of #324: a Thai abbreviation or dose, or a name shortened in the middle of the answer, typed as a new answer.
  it.each([
    ['Treat H. Pylori', 'See slide 3.'],
    ['Hep. B vaccine', 'See slide 3.'],
    ['Staph. Aureus infection', 'See slide 3.'],
    ['พาราเซตามอล 500 มก. ทุก 6 ชม', 'เพราะสไลด์ 3 บอกไว้'],
    ['2 ซม. ใต้ขอบชายโครง', 'See slide 3.'],
    ['1 มล. ทุก 6 ชม', 'See slide 3.'],
    ['Atropine 0.5 มก. IV', 'See slide 3.'],
    ['MRSA (Staph. Aureus)', 'See slide 3.'],
  ])('stores "%s" whole or refuses it with the line form, typed in one line or on a line of its own, never cut at a full stop (#324)', (answer, reason) => {
    const read = <J>(p: WritePath<J>, fix: string) => {
      const after = attempt(p, p.job('West Nile virus', null, 'Old reason.'), fix);
      return typeof after === 'string' ? after : p.stored(after);
    };
    for (const fix of [`Answer: ${answer}. ${reason}`, `Answer:\n${answer}\n${reason}`]) {
      for (const said of [read(HANDOUT, fix), read(DECK, fix)]) {
        if (typeof said === 'string') expect(said).toContain('Put the answer on a line of its own under "Answer:"');
        else expect(said).toMatchObject({ answer, explanation: reason });
      }
    }
  });

  it('names the full stop after a shortened word, and stores the answer typed with no space after it as the refusal says', () => {
    const job = handout('West Nile virus', null, 'Old reason.');
    expect(attempt(HANDOUT, job, 'Answer: Treat H. Pylori. See slide 3.')).toBe(
      'This question: the full stop after "Treat H" may end the answer or be part of it. Put the answer on a line of its own under "Answer:", with no full stop after it, and the reason on the next line; if that full stop is part of the answer, write no space after it, as in "E.coli".',
    );
    expect(HANDOUT.stored(HANDOUT.save(job, 'Answer:\nTreat H.Pylori\nSee slide 3.'))).toMatchObject({ answer: 'Treat H.Pylori', explanation: 'See slide 3.' });
    expect(HANDOUT.stored(HANDOUT.save(job, 'Answer:\nVitamin K\nSee slide 3.'))).toMatchObject({ answer: 'Vitamin K', explanation: 'See slide 3.' });
  });

  // A word that takes a letter or a numeral as a name: the full stop after that capital ends the answer, as on main.
  it.each([
    'Vitamin K', 'Vit K', 'Factor X', 'Hepatitis B', 'Hep B', 'Type I', 'CN X', 'Category X', 'Group A', 'Class I', 'Grade I', 'Stage I',
    'Protein C', 'Hemophilia A', 'Haemophilia B', 'Influenza A',
  ])('stores "%s" typed in one line before a reason that opens with a capital, on the handout and in the deck', (answer) => {
    const fixed = <J>(p: WritePath<J>) => p.stored(p.save(p.job('West Nile virus', null, 'Old reason.'), `Answer: ${answer}. See slide 3.`));
    for (const s of [fixed(HANDOUT), fixed(DECK)]) expect(s).toMatchObject({ answer, explanation: 'See slide 3.' });
  });

  it('still refuses an initial after a word that names no letter, as in "Treat H. Pylori" and "Described by J. Snow"', () => {
    for (const [named, rest] of [['Treat H', 'Pylori'], ['Described by J', 'Snow']]) {
      const said = <J>(p: WritePath<J>) => attempt(p, p.job('West Nile virus', null, 'Old reason.'), `Answer: ${named}. ${rest}. See slide 3.`);
      for (const s of [said(HANDOUT), said(DECK)]) expect(s).toContain(`the full stop after "${named}" may end the answer or be part of it.`);
    }
  });

  it('keeps the longest old answer a fix repeats whole, so "Staph. Aureus", stored cut short as "Staph", is the key again', () => {
    const fixed = <J>(p: WritePath<J>) => p.stored(p.save(p.job('Staph', 'Staph. Aureus', 'Old reason.'), 'Answer: Staph. Aureus. See slide 3.'));
    for (const s of [fixed(HANDOUT), fixed(DECK)]) expect(s).toMatchObject({ answer: 'Staph. Aureus', explanation: 'See slide 3.', basis: 'key', recallNote: null });
  });

  it('reads a line under "Answer:" that only starts with an old answer as no old answer, so "Vit. K. Warfarin blocks it" is "Vit. K" and a reason', () => {
    const fixed = <J>(p: WritePath<J>) => p.stored(p.save(p.job('Vit. K', 'Vit. K', 'Old reason.'), 'Answer:\nVit. K. Warfarin blocks it\nSee slide 3.'));
    for (const s of [fixed(HANDOUT), fixed(DECK)]) expect(s).toMatchObject({ answer: 'Vit. K', explanation: 'Warfarin blocks it\nSee slide 3.', basis: 'key' });
  });

  // A short full stop in the line may end the answer before a reason typed on that line, so the line is not the answer.
  it.each([['Staph', 'See slide 3'], ['500 มก', 'เพราะสไลด์ 3 บอกไว้']])('refuses the line "%s. %s" under "Answer:" rather than store it whole', (answer, rest) => {
    const fixed = <J>(p: WritePath<J>) => attempt(p, p.job('West Nile virus', null, 'Old reason.'), `Answer:\n${answer}. ${rest}\nIt is on the list.`);
    for (const s of [fixed(HANDOUT), fixed(DECK)]) expect(s).toContain(`the full stop after "${answer}" may end the answer or be part of it.`);
  });
});

