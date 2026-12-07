import { describe, expect, it } from 'vitest';
import { type TextRun, readStation } from './station.ts';

const BLACK: TextRun['ink'] = [20, 20, 20];
const RED: TextRun['ink'] = [230, 70, 60];
/** A run as a PDF gives it: 20 points high, 10 wide a character. */
const run = (text: string, x: number, y: number, ink = BLACK): TextRun => ({ text, x, y, width: text.length * 10, height: 20, ink });
/** A lettered option: its letter, then its text. */
const option = (letter: string, text: string, y: number, ink = BLACK, letterInk = ink) => [run(`${letter}.`, 100, y, letterInk), run(text, 123, y, ink)];
const question = (number: string, stem: string, y: number) => [run(`${number}.`, 50, y), run(stem, 83, y)];

/** Every page of a key names its station above the questions. */
const named = (runs: TextRun[]) => (runs.some((r) => /^Station/.test(r.text)) ? runs : [run('Station 1', 40, 980), ...runs]);

const read = (runs: TextRun[]) => {
  const station = readStation(named(runs));
  if (!station || 'unreadable' in station) throw new Error(station?.unreadable ?? 'no station');
  return station;
};

describe('a spot-test key’s page', () => {
  const page = [
    run('Station 4', 40, 500),
    ...question('5', 'Identify A', 460),
    ...option('a', 'First', 430),
    ...option('b', 'Second part', 400, RED),
    ...question('6', 'What is it for', 370),
    ...option('a', 'One', 340),
    ...option('b', 'Two', 310),
    ...option('c', 'Three', 280, RED),
  ];

  it('gives each question with its options and the answer printed in colour', () => {
    expect(read(page).items).toEqual([
      { number: '5', stem: 'Identify A', options: ['First', 'Second part'], answer: 'B' },
      { number: '6', stem: 'What is it for', options: ['One', 'Two', 'Three'], answer: 'C' },
    ]);
  });

  it('reads the same whatever order the runs come in', () => {
    expect(read(page.toReversed()).items).toEqual(read(page).items);
  });

  it('leaves the picture’s own labels out of the typed text, even level with an option', () => {
    const labels = [run('A', 600, 430), run('B', 700, 455), run('C', 600, 200)];
    const { items, typed } = read([...page, ...labels]);
    expect(items).toEqual(read(page).items);
    expect(typed).toHaveLength(page.length);
    for (const label of labels) expect(typed).not.toContain(label);
  });

  it('joins a word the PDF split, and keeps the spaces between words', () => {
    const { items } = read([...question('5', 'Identify A', 460), run('a.', 100, 430), run('Fo', 123, 430), run('rmation', 143, 430), run('of', 218, 430), ...option('b', 'Other', 400)]);
    expect(items[0]!.options).toEqual(['Formation of', 'Other']);
  });

  it('joins a question or an option that runs onto a second line', () => {
    const { items } = read([...question('5', 'Which part has this', 460), run('lining?', 83, 430), ...option('a', 'The upper part of', 400, RED), run('the cavity', 123, 370, RED), ...option('b', 'The lower part', 340)]);
    expect(items[0]).toEqual({ number: '5', stem: 'Which part has this lining?', options: ['The upper part of the cavity', 'The lower part'], answer: 'A' });
  });

  it('judges an option by its text, not by a letter left in colour', () => {
    const { items } = read([...question('40', 'Which is it', 460), ...option('a', 'A', 430), ...option('b', 'B', 400, BLACK, RED), ...option('c', 'C', 370, RED)]);
    expect(items[0]!.answer).toBe('C');
  });

  it('gives no answer when the key marks none, or more than one', () => {
    const ask = (...inks: Array<TextRun['ink']>) => read([...question('1', 'Which', 460), ...inks.flatMap((ink, i) => option('abcd'[i]!, `Option ${i}`, 430 - 30 * i, ink))]).items[0]!.answer;
    expect(ask(BLACK, BLACK, BLACK)).toBeNull();
    expect(ask(RED, BLACK, RED)).toBeNull();
    expect(ask(BLACK, RED, BLACK)).toBe('B');
  });

  it('is no station without a question that has options', () => {
    expect(readStation([run('DEMO SPOT', 100, 300)])).toBeUndefined();
    expect(readStation([run('1. Read the instructions', 100, 300)])).toBeUndefined();
    expect(readStation([])).toBeUndefined();
  });

  it('keeps a decimal that starts a second line', () => {
    const { items } = read([...question('5', 'Which lies about', 460), run('2.5 cm below A', 83, 430), ...option('a', 'First', 400), ...option('b', 'Second', 370, RED)]);
    expect(items[0]!.stem).toBe('Which lies about 2.5 cm below A');
  });

  it('leaves a large letter beside an option in the picture', () => {
    const letter: TextRun = { ...run('A', 190, 425), width: 33, height: 50 };
    const { items, typed } = read([...question('5', 'Identify A', 460), ...option('a', 'One', 430), ...option('b', 'Two', 400, RED), { ...letter, x: 400 }]);
    expect(items[0]!.options).toEqual(['One', 'Two']);
    expect(typed.some((r) => r.height === 50)).toBe(false);
  });
});

// Each of these once gave a wrong answer or wrong wording, so the whole page is refused.
describe('a page that does not read for certain', () => {
  const two = [...option('a', 'First', 430), ...option('b', 'Second', 400, RED)];
  it.each<[string, TextRun[]]>([
    ['two questions side by side', [...question('1', 'Identify A', 460), ...two, ...[...question('2', 'Identify B', 460), ...option('a', 'Third', 430), ...option('b', 'Fourth', 400, RED)].map((r) => ({ ...r, x: r.x + 300 }))]],
    ['options in two columns', [...question('1', 'Identify A', 460), ...option('a', 'First', 430), run('c.', 220, 430, RED), run('Third', 243, 430, RED), ...option('b', 'Second', 400), run('d.', 220, 400), run('Fourth', 243, 400)]],
    ['options in two columns so close that they join', [...question('1', 'Identify A', 460), ...option('a', 'First', 430), run('c. Third', 181, 430, RED), ...option('b', 'Second', 400), run('d. Fourth', 191, 400)]],
    ['a coloured note under the options', [...question('1', 'Identify A', 460), ...option('a', 'First', 430), ...option('b', 'Second', 400), run('Answer: A, see lecture 3', 123, 370, RED)]],
    ['a question whose second line starts under its number', [...question('1', 'All of these pass through A,', 460), run('EXCEPT', 50, 430), ...option('a', 'First', 400), ...option('b', 'Second', 370, RED)]],
    ['questions numbered 1.1 and 1.2', [run('1.1', 50, 490), run('Identify A', 90, 490), ...question('2', 'Identify B', 460), ...two, run('2.2 Identify C', 50, 370), ...option('a', 'Third', 340), ...option('b', 'Fourth', 310, RED)]],
    ['a numbered list inside a question', [...question('5', 'Which are right about A?', 520), ...question('1', 'It is an artery', 490), ...question('2', 'It is a vein', 460), ...two]],
    ['an option that lost its dot', [...question('1', 'Identify A', 460), ...option('a', 'First', 430, RED), ...option('b', 'Second', 400), run('c Third', 100, 370), ...option('d', 'Fourth', 340)]],
    ['a subscript, which has its own size', [...question('1', 'Which ion', 460), run('a.', 100, 430, RED), run('HCO', 123, 430, RED), { ...run('3', 153, 426, RED), width: 6, height: 12 }, run('ion', 164, 430, RED), ...option('b', 'Second', 400)]],
    ['options in pairs, whose second halves stand far apart', [...question('1', 'Nerve and muscle?', 460), ...option('a', 'First', 430), run('Muscle one', 400, 430), ...option('b', 'First', 400, RED), run('Muscle two', 400, 400, RED)]],
    ['two stations on one page', [run('Station 1', 40, 700), ...question('1', 'Identify A', 660), ...option('a', 'First', 630, RED), ...option('b', 'Second', 600), run('Station 2', 40, 300), ...question('2', 'Identify A', 260), ...option('a', 'Third', 230, RED), ...option('b', 'Fourth', 200)]],
    ['two stations with a picture between them', [...question('1', 'Identify A', 700), ...option('a', 'First', 670, RED), ...option('b', 'Second', 640), ...question('2', 'Identify A', 400), ...option('a', 'Third', 370, RED), ...option('b', 'Fourth', 340)]],
    ['more questions than a station asks', [1, 2, 3, 4].flatMap((n) => [...question(String(n), 'Identify A', 900 - 90 * n), ...option('a', 'First', 870 - 90 * n, RED), ...option('b', 'Second', 840 - 90 * n)])],
    ['options in pairs whose second half is a letter and a number', [...question('1', 'Nerve and root?', 460), ...option('a', 'Radial', 430), run('C7', 260, 430), ...option('b', 'Ulnar', 400, RED), run('C8', 260, 400, RED)]],
    ['a smaller note under an option', [...question('1', 'Identify A', 460), ...option('a', 'First nerve here', 430, RED), { ...run('Ref: plate 45', 123, 412, RED), height: 14 }, ...option('b', 'Second', 390)]],
    ['options with no numbered question', [run('Identify A', 50, 460), ...two]],
    ['a station’s open question', [run('Station 1', 40, 500), ...question('1', 'Identify A', 460), run('An answer', 83, 430, RED)]],
    ['a question with one option', [...question('1', 'Identify A', 460), ...option('a', 'First', 430, RED)]],
    ['question numbers that skip', [...question('1', 'Identify A', 460), ...two, ...question('4', 'Identify B', 370), ...option('a', 'Third', 340), ...option('b', 'Fourth', 310, RED)]],
  ])('is refused: %s', (_, runs) => {
    expect(readStation(named(runs))).toMatchObject({ unreadable: expect.any(String) });
  });

  it('is refused when it does not name one station above its questions', () => {
    const page = [...question('1', 'Identify structure A', 700), ...two.map((r) => ({ ...r, y: r.y + 240 })), ...question('2', 'Identify structure A', 610), ...option('a', 'Third', 580, RED), ...option('b', 'Fourth', 550)];
    // Two one-question stations, each with its picture beside it, as in a two-column table.
    expect(readStation([...page, run('A', 500, 690), run('A', 500, 600)])).toEqual({ unreadable: 'The page does not name one station, as “Station 5”, above its questions.' });
    expect(readStation([run('Station 1', 40, 760), run('Station 2', 400, 760), ...page])).toMatchObject({ unreadable: expect.any(String) });
    // A table's header, or a title over several stations, names no one station.
    for (const heading of ['Station No.', 'Station 1–3', 'Station 1, 2, 3', 'Stations']) expect(readStation([run(heading, 40, 760), ...page]), heading).toMatchObject({ unreadable: expect.any(String) });
    expect(readStation([run('Station 1', 40, 760), ...page])).toMatchObject({ items: [{ number: '1' }, { number: '2' }] });
  });

  it('says when it starts with the options of the page before, which then lost them', () => {
    expect(readStation([run('e. Fifth', 100, 700), ...question('2', 'Identify B', 460), ...two])).toMatchObject({ continues: true });
    expect(readStation([run('e. Fifth', 100, 700)])).toMatchObject({ continues: true });
    expect(readStation([...question('2', 'Identify B', 460), run('a. First', 100, 430)])).not.toHaveProperty('continues');
  });
});
