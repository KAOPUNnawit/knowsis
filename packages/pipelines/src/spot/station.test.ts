import { describe, expect, it } from 'vitest';
import { type TextRun, readStation } from './station.ts';

const BLACK: TextRun['ink'] = [20, 20, 20];
const RED: TextRun['ink'] = [230, 70, 60];
/** A run as a PDF gives it: 20 points high, 10 wide a character. */
const run = (text: string, x: number, y: number, ink = BLACK): TextRun => ({ text, x, y, width: text.length * 10, height: 20, ink });
/** A lettered option: its letter, then its text. */
const option = (letter: string, text: string, y: number, ink = BLACK, letterInk = ink) => [run(`${letter}.`, 100, y, letterInk), run(text, 123, y, ink)];
const question = (number: string, stem: string, y: number) => [run(`${number}.`, 50, y), run(stem, 83, y)];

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
    expect(readStation(page)!.items).toEqual([
      { number: '5', stem: 'Identify A', options: ['First', 'Second part'], answer: 'B' },
      { number: '6', stem: 'What is it for', options: ['One', 'Two', 'Three'], answer: 'C' },
    ]);
  });

  it('reads the same whatever order the runs come in', () => {
    expect(readStation(page.toReversed())!.items).toEqual(readStation(page)!.items);
  });

  it('leaves the picture’s own labels out of the typed text, even level with an option', () => {
    const labels = [run('A', 600, 430), run('B', 700, 455), run('A. B.', 600, 200)];
    const { items, typed } = readStation([...page, ...labels])!;
    expect(items).toEqual(readStation(page)!.items);
    expect(typed).toHaveLength(page.length);
    for (const label of labels) expect(typed).not.toContain(label);
  });

  it('joins a word the PDF split, and keeps the spaces between words', () => {
    const { items } = readStation([...question('5', 'Identify A', 460), run('a.', 100, 430), run('Fo', 123, 430), run('rmation', 143, 430), run('of', 218, 430), ...option('b', 'Other', 400)])!;
    expect(items[0]!.options).toEqual(['Formation of', 'Other']);
  });

  it('joins a question or an option that runs onto a second line', () => {
    const { items } = readStation([...question('5', 'Which part has this', 460), run('lining?', 83, 430), ...option('a', 'The upper part of', 400, RED), run('the cavity', 123, 370, RED), ...option('b', 'The lower part', 340)])!;
    expect(items[0]).toEqual({ number: '5', stem: 'Which part has this lining?', options: ['The upper part of the cavity', 'The lower part'], answer: 'A' });
  });

  it('judges an option by its text, not by a letter left in colour', () => {
    const { items } = readStation([...question('40', 'Which is it', 460), ...option('a', 'A', 430), ...option('b', 'B', 400, BLACK, RED), ...option('c', 'C', 370, RED)])!;
    expect(items[0]!.answer).toBe('C');
  });

  it('gives no answer when the key marks none, or more than one', () => {
    const ask = (...inks: Array<TextRun['ink']>) => readStation([...question('1', 'Which', 460), ...inks.flatMap((ink, i) => option('abcd'[i]!, `Option ${i}`, 430 - 30 * i, ink))])!.items[0]!.answer;
    expect(ask(BLACK, BLACK, BLACK)).toBeNull();
    expect(ask(RED, BLACK, RED)).toBeNull();
    expect(ask(BLACK, RED, BLACK)).toBe('B');
  });

  it('is no station without a question that has options', () => {
    expect(readStation([run('DEMO SPOT', 100, 300)])).toBeUndefined();
    expect(readStation([run('1. Read the instructions', 100, 300)])).toBeUndefined();
    expect(readStation([])).toBeUndefined();
  });
});
