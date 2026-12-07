import { recordedGateway } from '@knowsis/ai';
import { Item } from '@knowsis/core';
import { describe, expect, it } from 'vitest';
import { type HandoutJob, handoutHtml, newHandoutJob, runHandout } from './job.ts';
import { decideNumbering } from './numbering.ts';
import type { TopicPage } from './pages.ts';
import { appearsIn, buildPool, capPerTopic, type PaperFile, paperKind, paperYear, type PoolItem, readPaper, topicOutline } from './papers.ts';
import type { TopicPlan } from './plan.ts';
import type { LectureSource } from './source.ts';

const source: LectureSource = {
  id: 'src', name: '13 GI Secretion.pdf', pageCount: 5,
  pages: ['GI secretion', 'Gastrin from G cells', 'Parietal cell receptors', 'Pancreatic secretion', 'References'].map((text, i) => ({ page: i + 1, text, landscape: true })),
};
const plan: TopicPlan = {
  lecture: null,
  topics: [{ title: 'Gastric acid', from: 2, to: 3 }, { title: 'Pancreatic juice', from: 4, to: 4 }],
  skipped: [{ page: 1, reason: 'Title page' }, { page: 5, reason: 'References' }],
};
const STEM = 'Which of the following receptors, when stimulated, will result in an increase in gastric acid production?';
const OPTIONS = ['H2 receptor', '5-HT receptor', 'H1 receptor', 'Somatostatin receptor', 'CCK2 receptor'];
const paperText = `AC GI MCQs final Y.2 term1 MDCU72\n3. Which of the following receptors, when stimulated, will result in an\nincrease in gastric acid production?\nA. H2 receptor\nB. 5-HT receptor\nC. H1 receptor\nD. Somatostatin receptor\nE. CCK2 receptor`;
const file = (over: Partial<PaperFile> = {}): PaperFile => ({
  id: 'f1', name: 'AC GI MCQs mdcu72.pdf', path: 'Y1_2/3000268 ALIMENTARY SYS I/MDCU72', year: 'AC72', kind: 'paper',
  pages: [{ page: 1, text: paperText }], ...over,
});
const extracted = (over = {}) => ({ number: '3', stem: STEM, options: OPTIONS, topic: 1, answer: null, gloss: null, ...over });

describe('AC drive file names', () => {
  it.each([
    ['AC GI MCQs mdcu72.pdf', 'Y1_2/3000268 ALIMENTARY SYS I/MDCU72', 'AC72'],
    ['AC Spot test GI -md70.pdf', '', 'AC70'],
    ['GI [TEST].pdf', 'Y1_2/3000268 ALIMENTARY SYS I/MDCU68', 'AC68'],
    ['AC73-79 GI compiled by chapter.pdf', '', 'AC73–79'],
    ['GI_AC72.pdf', '', 'AC72'],
    ['KEYAC 79 Repro I.docx', '', 'AC79'],
    ['lecture notes.pdf', 'Downloads', null],
  ])('reads the year of %s', (name, path, year) => {
    expect(paperYear(name, path)).toBe(year);
  });

  it.each([
    ['GI [KEY].pdf', 'key'],
    ['AC GI MCQs mdcu72 key.pdf', 'key'],
    ['เฉลย GI 75.pdf', 'key'],
    ['GI-MCQ.pdf', 'paper'],
  ])('tells a key from a paper: %s', (name, kind) => {
    expect(paperKind(name)).toBe(kind);
  });
});

describe('word for word', () => {
  it('ignores only whitespace', () => {
    expect(appearsIn(STEM, paperText)).toBe(true);
    expect(appearsIn(STEM.replace('increase', 'rise'), paperText)).toBe(false);
    expect(appearsIn('Cell ใดมี histamine และ gastrin receptor', 'Cell ใดมี  histamine\nและ gastrin receptor')).toBe(true);
  });

  it('asks again for items that do not match the file, and drops what still does not', async () => {
    const gateway = recordedGateway({
      'handout.papers': [
        { items: [extracted(), extracted({ number: '4', stem: 'Which hormone raises acid most?' })] },
        { items: [extracted({ number: '4', stem: 'Which hormone raises acid most?' })] },
      ],
    });
    const { kept, dropped } = await readPaper(gateway, { file: file(), outline: topicOutline(plan.topics, source), topicCount: plan.topics.length, image: async () => new Uint8Array() });
    expect(kept.map((i) => i.number)).toEqual(['3']);
    expect(dropped).toEqual([{ number: '4', reason: 'the stem is not word for word in the file' }]);
    expect(gateway.calls).toHaveLength(2);
  });

  it('shows the model a key’s pages as images, because keys mark answers by highlighting', async () => {
    const gateway = recordedGateway({ 'handout.papers': [{ items: [extracted({ answer: 'A' })] }] });
    await readPaper(gateway, { file: file({ kind: 'key', name: 'AC GI MCQs mdcu72 key.pdf' }), outline: topicOutline(plan.topics, source), topicCount: plan.topics.length, image: async () => new Uint8Array([9]) });
    expect(gateway.calls[0]!.content.some((p) => p.type === 'image')).toBe(true);
  });
});

describe('pool', () => {
  it('attaches a key’s answer and merges repeats across years', () => {
    const { pool, merged } = buildPool([
      { file: file({ kind: 'key', name: 'mdcu72 key.pdf' }), items: [extracted({ answer: 'A' })] },
      { file: file(), items: [extracted()] },
      { file: file({ id: 'f2', name: 'GI-MCQ.pdf', year: 'AC70' }), items: [extracted({ number: '12', options: OPTIONS.slice(0, 4) })] },
    ]);
    expect(pool).toHaveLength(1);
    expect(pool[0]).toMatchObject({ years: ['AC70', 'AC72'], keyAnswer: 'A', options: OPTIONS });
    expect(merged).toBe(1);
  });

  it('places a key by the option it marks, whatever order another year gives the options', () => {
    const o70 = ['Vagus nerve', 'Glossopharyngeal nerve', 'Facial nerve'];
    const o72 = ['Glossopharyngeal nerve', 'Vagus nerve', 'Facial nerve'];
    const item = (options: string[] | null, answer: string | null = null) => extracted({ stem: 'Which nerve carries the carotid sinus afferents?', options, answer });
    const shuffled = (answer: string) =>
      buildPool([
        { file: file({ year: 'AC70' }), items: [item(o70)] },
        { file: file({ kind: 'key', year: 'AC72' }), items: [item(o72, answer)] },
      ]).pool;
    expect(shuffled('A. Glossopharyngeal nerve')).toMatchObject([{ options: o70, years: ['AC70', 'AC72'], keyAnswer: 'B' }]);
    const longer = (answer: string) =>
      buildPool([
        { file: file({ year: 'AC70' }), items: [item(o70)] },
        { file: file({ year: 'AC72' }), items: [item(['Hypoglossal nerve', ...o72])] },
        { file: file({ kind: 'key', year: 'AC70' }), items: [item(null, answer)] },
      ]).pool;
    expect(longer('B. Glossopharyngeal nerve')).toMatchObject([{ options: ['Hypoglossal nerve', ...o72], keyAnswer: 'B' }]);
    // A letter alone cannot tell another year's order from a drifted list: no key rather than a guess.
    expect(shuffled('A')[0]!.keyAnswer).toBeNull();
    expect(longer('B')[0]!.keyAnswer).toBeNull();
    const unplaced = buildPool([
      { file: file({ year: 'AC70' }), items: [item(o70)] },
      { file: file({ kind: 'key', year: 'AC72' }), items: [item(null, 'A')] },
    ]).pool;
    expect(unplaced[0]!.keyAnswer).toBeNull();
  });

  it('places a key written out as its option, alone or after its own letter', () => {
    const o70 = ['Vagus nerve', 'Glossopharyngeal nerve', 'Facial nerve'];
    const item = (options: string[] | null, answer: string | null = null) => extracted({ stem: 'Which nerve carries the carotid sinus afferents?', options, answer });
    const key = (year: string, options: string[] | null, answer: string) =>
      buildPool([
        { file: file({ year: 'AC70' }), items: [item(o70)] },
        { file: file({ kind: 'key', year }), items: [item(options, answer)] },
      ]).pool[0]!.keyAnswer;
    // Written out, the answer names its option in any year's order, so a key from a year with no paper still places it.
    expect(key('AC72', null, 'Glossopharyngeal nerve')).toBe('B');
    expect(key('AC70', o70, 'B. Glossopharyngeal nerve')).toBe('B');
    // The letter and the text name different options: no key rather than either guess.
    expect(key('AC70', o70, 'A. Glossopharyngeal nerve')).toBeNull();
  });

  it('keeps apart items that share only a generic stem', () => {
    const generic = (options: string[]) => extracted({ stem: 'Which of the following statements is true?', options });
    const { pool } = buildPool([
      { file: file({ year: 'AC70' }), items: [generic(['Gastrin raises acid', 'Secretin raises acid', 'CCK raises acid'])] },
      { file: file({ year: 'AC72' }), items: [generic(['Bile emulsifies fat', 'Lipase needs bile', 'Bile salts are recycled'])] },
    ]);
    expect(pool).toHaveLength(2);
  });

  it.each([
    ['its options end with a full stop', extracted(), extracted({ options: OPTIONS.map((o) => `${o}.`) })],
    ['one year types a curly apostrophe', extracted({ stem: "Which receptor raises the parietal cell's acid output?" }), extracted({ stem: 'Which receptor raises the parietal cell’s acid output?' })],
  ])('merges a repeat when %s, so the copy keeps no other item off the page', (_, first, again) => {
    const others = [
      ['Which cell secretes gastrin?', 'G cell', 'D cell'],
      ['What does somatostatin do to acid output?', 'Lowers it', 'Raises it'],
      ['Where is intrinsic factor made?', 'Parietal cells', 'Chief cells'],
      ['Which receptor does histamine use on parietal cells?', 'H2 receptor', 'H1 receptor'],
    ].map(([stem, ...options], i) => extracted({ number: String(i + 4), stem, options }));
    const { pool } = buildPool([
      { file: file({ year: 'AC70' }), items: [first, ...others] },
      { file: file({ year: 'AC72' }), items: [again] },
    ]);
    expect(pool).toHaveLength(5);
    expect(pool[0]!.years).toEqual(['AC70', 'AC72']);
    expect(capPerTopic(pool).kept.map((p) => p.stem)).toEqual([first.stem, ...others.slice(0, 3).map((o) => o.stem)]);
  });

  const GENOTYPES = ['AA', 'Aa', 'aa', 'Cannot be determined'];
  it.each([
    ['its own year', 'AC70', GENOTYPES, 'C'],
    ['a year that lists "aa" first', 'AC72', ['aa', 'Aa', 'AA', 'Cannot be determined'], 'A'],
    ['a year that writes the answer out', 'AC72', null, 'aa'],
  ])('places a key from %s on "aa", not on "AA"', (_, year, options, answer) => {
    const genotype = (options: string[] | null, answer: string | null = null) => extracted({ stem: 'What is the genotype of the affected child?', options, answer });
    const { pool } = buildPool([
      { file: file({ year: 'AC70' }), items: [genotype(GENOTYPES)] },
      { file: file({ kind: 'key', year }), items: [genotype(options, answer)] },
    ]);
    expect(pool).toMatchObject([{ options: GENOTYPES, keyAnswer: 'C' }]);
  });

  it('places a key whose option has a straight apostrophe where the paper has a curly one', () => {
    const consent = (apostrophe: string, answer: string | null = null) =>
      extracted({ stem: 'Which is required before the procedure?', options: [`The patient${apostrophe}s written consent`, 'A chest X-ray', 'Fasting for 2 hours'], answer });
    const { pool } = buildPool([
      { file: file({ year: 'AC72' }), items: [consent('’')] },
      { file: file({ kind: 'key', year: 'AC72' }), items: [consent("'", 'A')] },
    ]);
    expect(pool).toMatchObject([{ keyAnswer: 'A' }]);
  });

  it.each([
    ['a space before the closing "?"', 'Which drug is first line for absence seizures ?', 'Which drug is first line for absence seizures?'],
    ['spaces inside brackets and before a comma', 'A girl ( staring spells ) , 3 Hz spike-wave. Drug of choice?', 'A girl (staring spells), 3 Hz spike-wave. Drug of choice?'],
  ])('merges a repeat across years that differs only by %s, and places its key', (_, spaced, tight) => {
    const options = ['Ethosuximide', 'Valproate', 'Carbamazepine', 'Phenytoin'];
    const { pool } = buildPool([
      { file: file({ year: 'AC70' }), items: [extracted({ stem: spaced, options })] },
      { file: file({ year: 'AC72' }), items: [extracted({ number: '8', stem: tight, options })] },
      { file: file({ kind: 'key', year: 'AC70' }), items: [extracted({ stem: tight, options, answer: 'A' })] },
    ]);
    expect(pool).toMatchObject([{ years: ['AC70', 'AC72'], keyAnswer: 'A' }]);
  });

  it('puts no key on another card when two files of one year ask the same stem under the same number', () => {
    const stem = 'Which of the following is the drug of choice for this patient?';
    const midterm = extracted({ number: '5', stem, options: ['Ethosuximide', 'Valproate', 'Carbamazepine', 'Phenytoin'], topic: 1 });
    const final = extracted({ number: '5', stem, options: ['Valproate', 'Ethosuximide', 'Lamotrigine', 'Topiramate'], topic: 2 });
    const { pool } = buildPool(
      [
        { file: file({ id: 'm', name: 'AC70 midterm.pdf', year: 'AC70' }), items: [midterm] },
        { file: file({ id: 'f', name: 'AC70 final.pdf', year: 'AC70' }), items: [final] },
        { file: file({ id: 'mk', name: 'AC70 midterm key.pdf', kind: 'key', year: 'AC70' }), items: [{ ...midterm, topic: 3, answer: 'A' }] },
        { file: file({ id: 'fk', name: 'AC70 final key.pdf', kind: 'key', year: 'AC70' }), items: [{ ...final, topic: 3, answer: 'A' }] },
      ],
      () => true,
    );
    expect(pool.filter((p) => p.topic !== 3)).toMatchObject([
      { topic: 1, keyAnswer: null },
      { topic: 2, keyAnswer: null },
    ]);
  });

  describe('when only the final of a year is uploaded and the midterm asks the same stem as item 5 on another card', () => {
    const stem = 'Which of the following is the drug of choice for this patient?';
    const absence = ['Ethosuximide', 'Valproate', 'Carbamazepine', 'Phenytoin'];
    const myoclonic = ['Valproate', 'Ethosuximide', 'Lamotrigine', 'Topiramate'];
    const final = { file: file({ id: 'f', name: 'AC70 final.pdf', year: 'AC70' }), items: [extracted({ number: '5', stem, options: myoclonic, topic: 2 })] };
    const key = (id: string, ...items: ReturnType<typeof extracted>[]) => ({ file: file({ id, name: `${id}.pdf`, kind: 'key', year: 'AC70' }), items });
    const finalItem = (read: Parameters<typeof buildPool>[0]) => buildPool(read, () => true).pool.find((p) => p.sources.some((s) => s.file === 'AC70 final.pdf'));

    it('leaves the final’s item unkeyed with the midterm key alone, whether it lists options or only letters', () => {
      expect(finalItem([final, key('midterm key', extracted({ number: '5', stem, options: absence, topic: 1, answer: 'A' }))])?.keyAnswer).toBeNull();
      expect(finalItem([final, key('midterm key', extracted({ number: '5', stem, options: null, topic: 1, answer: 'C' }))])?.keyAnswer).toBeNull();
    });

    it('leaves the final’s item unkeyed when the midterm key lands on the final’s own card', () => {
      expect(finalItem([final, key('midterm key', extracted({ number: '5', stem, options: absence, topic: 2, answer: 'A' }))])?.keyAnswer).toBeNull();
    });

    it('keys the final’s item from its own key, in one key file or two, whichever comes first', () => {
      const midtermKey = extracted({ number: '5', stem, options: absence, topic: 1, answer: 'A' });
      const finalKey = extracted({ number: '5', stem, options: myoclonic, topic: 2, answer: 'A' });
      expect(finalItem([final, key('key', midtermKey, finalKey)])?.keyAnswer).toBe('A');
      expect(finalItem([final, key('midterm key', midtermKey), key('final key', finalKey)])?.keyAnswer).toBe('A');
    });
  });

  describe('when the key lists the options differently from the printed paper and answers with the printed letter C', () => {
    const stem = 'Which drug is first line for absence seizures?';
    const printed = ['Valproate', 'Lamotrigine', 'Ethosuximide', 'Carbamazepine', 'Phenytoin'];
    const without = (i: number) => printed.filter((_, j) => j !== i);
    const paper = (year: string, options = printed) => ({ file: file({ id: year, name: `${year} paper.pdf`, year }), items: [extracted({ number: '5', stem, options })] });
    const key = (options: string[] | null, answer = 'C') => ({ file: file({ id: 'k', name: 'AC70 key.pdf', kind: 'key', year: 'AC70' }), items: [extracted({ number: '5', stem, options, answer })] });
    const marks = (read: Parameters<typeof buildPool>[0]) =>
      buildPool(read).pool.flatMap((p) => [...(p.keyAnswer ?? '')].map((l) => p.options?.['ABCDEFGH'.indexOf(l)]));

    it('marks no wrong option when the key dropped an option before C', () => {
      expect(marks([paper('AC70'), key(without(1))])).not.toContain('Carbamazepine');
    });

    it('marks no wrong option when the key ran two options together', () => {
      expect(marks([paper('AC70'), key(['Valproate B. Lamotrigine', ...printed.slice(2)])])).not.toContain('Carbamazepine');
    });

    it('marks no wrong option when only another year’s paper repeats the item', () => {
      expect(marks([paper('AC72'), key(without(1))])).not.toContain('Carbamazepine');
    });

    it('marks no wrong option when the key drifts but keeps the count, against its own year’s paper', () => {
      // Dropped B and split E; dropped B where the paper dropped E; kept every printed letter and dropped B.
      expect(marks([paper('AC70'), key([...without(1).slice(0, 3), 'Pheny', 'toin'])])).not.toContain('Carbamazepine');
      expect(marks([paper('AC70', without(4)), key(without(1))])).not.toContain('Carbamazepine');
      expect(marks([paper('AC70'), key(without(1).map((o) => `${'ABCDE'[printed.indexOf(o)]}. ${o}`))]).join()).not.toContain('Carbamazepine');
    });

    it('marks no wrong option with letters alone read against a list another year writes otherwise', () => {
      // Several letters from a key-only year whose drifted list keeps another year's count; a key that lists no options
      // while its year's paper call dropped B.
      expect(marks([paper('AC72', without(4)), key(without(1), 'A, C')])).not.toContain('Carbamazepine');
      expect(marks([paper('AC70', without(1)), paper('AC72'), key(null)])).not.toContain('Carbamazepine');
    });

    it('marks no wrong option with letters alone when another file on the card lists the item longer', () => {
      const firstLine = { file: file({ id: 'AC72', name: 'AC72 paper.pdf', year: 'AC72' }), items: [extracted({ number: '5', stem: stem.replace('first line', 'first-line'), options: printed })] };
      const typed = { file: file({ id: 'AC70b', name: 'AC70 typed.pdf', year: 'AC70' }), items: [extracted({ number: '5', stem, options: printed })] };
      const key72 = { file: file({ id: 'k72', name: 'AC72 key.pdf', kind: 'key', year: 'AC72' }), items: [extracted({ number: '5', stem, options: printed, answer: 'C' })] };
      // The AC70 paper and key calls both dropped B; AC72 spells the stem "first-line"; the AC72 key is read after the AC70 key;
      // a second AC70 file lists all five.
      expect(marks([paper('AC70', without(1)), paper('AC72'), key(without(1))])).not.toContain('Carbamazepine');
      expect(marks([paper('AC70', without(1)), firstLine, key(null)])).not.toContain('Carbamazepine');
      expect(marks([paper('AC70', without(1)), key(null), key72])).not.toContain('Carbamazepine');
      expect(marks([paper('AC70', without(1)), typed, key(null)])).not.toContain('Carbamazepine');
    });

    it('marks no wrong option with letters alone when stems link only through a third, a borrowed list is longer, or a later key lists options', () => {
      const spelt = (id: string, year: string, kind: 'paper' | 'key', s: string, options: string[] | null, answer: string | null = null) =>
        ({ file: file({ id, name: `${id}.pdf`, kind, year }), items: [extracted({ number: '5', stem: s, options, answer })] });
      // "seizure" and "drugs" each differ from the stem by one word and from each other by two.
      const seizure = stem.replace('seizures', 'seizure');
      const drugs = stem.replace('drug', 'drugs');
      // AC72 printed four; the AC70 paper call spells "seizure", and the AC70 key call spells "drugs" and drops B.
      expect(marks([paper('AC72', without(1)), spelt('p70', 'AC70', 'paper', seizure, printed), spelt('k70', 'AC70', 'key', drugs, without(1), 'C')])).not.toContain('Carbamazepine');
      // An AC70 scan call splits B and puts a stray space in the Thai stem; the typed copy lists all five; the key lists none.
      const thai = 'ยาใดเป็นยาตัวแรกที่ใช้รักษาโรคลมชักชนิดเหม่อลอย';
      const scan = spelt('scan', 'AC70', 'paper', thai.replace('โรคลม', 'โรคลม '), [printed[0]!, 'Lamot', 'rigine', ...printed.slice(2)]);
      expect(marks([scan, spelt('typed', 'AC70', 'paper', thai, printed), spelt('k70', 'AC70', 'key', thai, null, 'C')])).not.toContain('rigine');
      // The AC72 key lists none and is read before an AC70 key-only call that swaps B and C, both spelt "seizure".
      const swapped = [printed[0]!, printed[2]!, printed[1]!, ...printed.slice(3)];
      expect(marks([paper('AC72'), spelt('k72', 'AC72', 'key', seizure, null, 'C'), spelt('k70', 'AC70', 'key', seizure, swapped, 'C')])).not.toContain('Lamotrigine');
    });

    it('places a drifted key by the option it writes out after the letter', () => {
      expect(marks([paper('AC70'), key(without(1), 'C. Ethosuximide')])).toEqual(['Ethosuximide']);
    });

    it('leaves off a key written with a full-width letter', () => {
      const blood = ['O', 'A', 'B', 'AB'];
      const read = (answer: string) => buildPool([{ ...paper('AC70', blood) }, key(blood, answer)]).pool.map((p) => p.keyAnswer);
      expect(read('Ｂ')).toEqual([null]);
    });

    it('leaves off a key that reads both as letters and as an option it names', () => {
      const blood = ['O', 'A', 'B', 'AB'];
      const read = (answer: string) => buildPool([{ ...paper('AC70', blood) }, key(blood, answer)]).pool.map((p) => p.keyAnswer);
      expect(read('AB')).toEqual([null]);
      expect(read('D. AB')).toEqual(['D']);
    });

    it('lets no later key place what a key left off as letters or an option, and reads "A. E" as no option unless its list gives A as "E"', () => {
      const blood = ['O', 'A', 'B', 'AB'];
      const key72 = (options: string[], answer: string) => ({ file: file({ id: 'k72', name: 'AC72 key.pdf', kind: 'key', year: 'AC72' }), items: [extracted({ number: '5', stem, options, answer })] });
      // The AC70 key's "A" is O or the option A; AC72 printed A, B, AB, O, but its key call lists AC70's order, so its D reads AB.
      expect(buildPool([paper('AC70', blood), key(blood, 'A'), key72(blood, 'D')]).pool.map((p) => p.keyAnswer)).toEqual([null]);
      // "A. E" is a typo for the letters A and E; AC72 printed the viruses otherwise, so the key's letters have no list.
      const hep = ['A', 'B', 'C', 'D', 'E'];
      expect(buildPool([paper('AC70', hep), paper('AC72', [...hep.slice(1), 'A']), key(hep, 'A. E')]).pool.map((p) => p.keyAnswer)).toEqual([null]);
      // "A. C" is the letters A and C, or A written out as an option it is not; AC72 printed Lamotrigine first, so its "B, E" is
      // Ethosuximide and Valproate, but its key call lists AC70's order.
      expect(marks([paper('AC70'), key(printed, 'A. C'), key72(printed, 'B, E')])).toEqual([]);
    });

    it('still keys the item when the key repeats the printed options', () => {
      expect(marks([paper('AC70'), key(printed)])).toEqual(['Ethosuximide']);
      expect(marks([paper('AC72'), key(printed)])).toEqual(['Ethosuximide']);
    });
  });

  it('merges a repeat whose stem ends in a full-width question mark', () => {
    const options = ['Ethosuximide', 'Valproate', 'Carbamazepine', 'Phenytoin'];
    const { pool } = buildPool([
      { file: file({ year: 'AC70' }), items: [extracted({ stem: 'Which drug is first line for absence seizures？', options })] },
      { file: file({ year: 'AC72' }), items: [extracted({ number: '8', stem: 'Which drug is first line for absence seizures?', options })] },
    ]);
    expect(pool).toMatchObject([{ years: ['AC70', 'AC72'] }]);
  });

  it('keeps a key for an "atypical antipsychotic" item off "a typical antipsychotic"', () => {
    const typical = extracted({ stem: 'Which of the following is a typical antipsychotic?', options: ['Haloperidol', 'Clozapine', 'Risperidone', 'Olanzapine'] });
    const atypical = extracted({ number: '6', stem: 'Which of the following is atypical antipsychotic?', options: ['Clozapine', 'Haloperidol', 'Chlorpromazine', 'Fluphenazine'] });
    const { pool } = buildPool([
      { file: file({ year: 'AC70' }), items: [typical] },
      { file: file({ year: 'AC72' }), items: [atypical] },
      { file: file({ kind: 'key', year: 'AC72' }), items: [{ ...atypical, answer: 'A' }] },
    ]);
    expect(pool).toMatchObject([
      { stem: typical.stem, years: ['AC70'], keyAnswer: null },
      { stem: atypical.stem, years: ['AC72'], keyAnswer: 'A' },
    ]);
  });

  it('keeps four items a topic: those asked in more years, then the newest', () => {
    const item = (id: string, years: string[]): PoolItem => ({ id, topic: 1, stem: id, options: null, gloss: null, years, keyAnswer: null, sources: [{ file: 'f', number: id }] });
    const { kept, excluded } = capPerTopic([
      item('a', ['AC70']), item('b', ['AC70', 'AC74', 'AC81']), item('c', ['AC79']), item('d', ['AC72', 'AC75']), item('e', ['AC81']), item('f', ['AC68']),
    ]);
    expect(kept.map((i) => i.id)).toEqual(['b', 'd', 'e', 'c']);
    expect(excluded.map((i) => i.id).sort()).toEqual(['a', 'f']);
  });

  it('never lets a Check Item carry AC years', () => {
    const check = { id: 'c1', origin: 'check', stem: 'Quiz', answer: 'A', explanation: 'Because.', citations: [], years: ['AC72'] };
    expect(Item.safeParse(check).success).toBe(false);
    expect(Item.safeParse({ ...check, years: undefined }).success).toBe(true);
  });
});

describe('past-paper Stage in the Job', () => {
  const sections = [{ heading: 'Parietal cell', bullets: [{ text: 'Histamine acts on [[H2 receptors]] → ↑ [[proton pump]] activity.', contrast: null, pages: [3] }] }];
  const base: TopicPage = { sections, mnemonic: null, lookalike: null, usmle: null, diagram: null, checks: [], acKey: [] };
  const job = (): HandoutJob => ({
    ...newHandoutJob('job', source, {
      papers: [
        file(),
        file({ id: 'f2', name: 'GI-MCQ.pdf', path: 'MDCU70', year: 'AC70' }),
        file({ id: 'f3', name: 'notes.pdf', path: '', year: null }),
        file({ id: 'f4', name: 'GI recall.docx', path: 'MDCU70', year: 'AC70', pages: [] }),
      ],
    }),
    done: ['inventory', 'plan'],
    numbering: decideNumbering(5, new Map([[1, null], [2, '2'], [3, '3'], [4, '4'], [5, '5']])),
    plan,
    pages: [null, null],
  });
  const pancreas: TopicPage = { ...base, sections: [{ heading: 'Pancreas', bullets: [{ text: 'Secretin raises [[bicarbonate]].', contrast: null, pages: [4] }] }], checks: [
    { stem: 'Which hormone raises bicarbonate?', options: null, answer: 'Secretin', explanation: 'From S cells.', pages: [4] },
  ] };
  const summary = { pages: [{ title: 'Summary', sections, quiz: [
    { stem: 'Quiz: Which receptor?', options: null, answer: 'H2', explanation: 'Histamine.', pages: [3] },
    { stem: 'Think: Why?', options: null, answer: 'Acid', explanation: 'Parietal.', pages: [3] },
  ] }] };

  it('reports files read and skipped, then puts each AC Item on its page with every year', async () => {
    const gateway = recordedGateway({
      'handout.papers': [{ items: [extracted()] }, { items: [extracted({ number: '12' })] }],
      'handout.page': [
        { ...base, acKey: [{ id: 'ac-1', answer: 'B', explanation: 'Histamine acts on H2.', basis: 'key', recallNote: null }] },
        { ...base, acKey: [{ id: 'ac-1', answer: 'A', explanation: 'Histamine acts on parietal H2 receptors; H1 is not on parietal cells.', basis: 'handout', recallNote: null }] },
        pancreas,
      ],
      'handout.summary': [summary],
    });
    const deps = { gateway, pdf: async () => new Uint8Array(), image: async () => new Uint8Array([1]), save: async () => {}, paperImage: async () => new Uint8Array([2]) };
    const done = await runHandout(job(), deps, 'pages');
    expect(done.paperReport).toMatchObject({
      read: [{ file: 'AC GI MCQs mdcu72.pdf', year: 'AC72', kept: 1 }, { file: 'GI-MCQ.pdf', year: 'AC70', kept: 1 }],
      skipped: [{ file: 'notes.pdf', reason: expect.stringContaining('No class year') }, { file: 'GI recall.docx', reason: 'Not a PDF or a photo.' }],
      merged: 1,
    });
    expect(gateway.calls.filter((c) => c.task === 'handout.papers')).toHaveLength(2);
    expect(done.pool).toHaveLength(1);
    expect(done.pool[0]!.years).toEqual(['AC70', 'AC72']);
    // The first key line claimed an official key that does not exist, so it went back to the writer.
    const writes = gateway.calls.filter((c) => c.task === 'handout.page');
    expect(writes).toHaveLength(3);
    expect(JSON.stringify(writes[1]!.content)).toContain('has no official key');
    const html = handoutHtml(done);
    expect(html).toContain('<span class="src">AC70 · AC72</span>');
    expect(html).toContain('<p><b>1. A</b> Histamine acts on parietal H2 receptors');
    expect(html).toContain('<span class="src">Check</span>');
  });

  it('never reads a mock test as a past paper, whatever year its name gives', async () => {
    const mock = { ...job(), papers: [file({ name: 'Demo Spot MDCU82.pdf', year: 'AC82' })] };
    const gateway = recordedGateway({});
    const none = async () => new Uint8Array();
    const done = await runHandout(mock, { gateway, pdf: none, image: none, save: async () => {} }, 'papers');
    expect(done.paperReport!.skipped).toEqual([{ file: 'Demo Spot MDCU82.pdf', reason: 'A mock test, which is no past exam, with no typed station to read.' }]);
    expect(gateway.calls).toHaveLength(0);
  });

  it('turns an answer it could not settle into a Flag', async () => {
    const gateway = recordedGateway({
      'handout.papers': [{ items: [extracted()] }, { items: [] }],
      'handout.page': [
        { ...base, acKey: [{ id: 'ac-1', answer: 'answer uncertain', explanation: 'The recall is broken and the lecture does not settle it.', basis: 'uncertain', recallNote: 'Options appear garbled.' }] },
        pancreas,
      ],
      'handout.summary': [summary],
    });
    const deps = { gateway, pdf: async () => new Uint8Array(), image: async () => new Uint8Array([1]), save: async () => {}, paperImage: async () => new Uint8Array([2]) };
    const done = await runHandout(job(), deps, 'pages');
    expect(done.flags).toEqual([expect.objectContaining({ kind: 'answer-uncertain', severity: 'medium', claimId: 't1.ac.ac-1' })]);
  });
});
