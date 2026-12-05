import type { HandoutDoc, ItemView } from '../handout/render.ts';

// The question-bank sheet the Anatomy Zombie Quiz loads (PanuwitPuk/roblox-peer-support, "Load your questions"):
// Category, Text, Choice1 to Choice4, CorrectIndex (1-based), ImageId and Explanation, one row per Item.

export const QUESTION_BANK_COLUMNS = ['Category', 'Text', 'Choice1', 'Choice2', 'Choice3', 'Choice4', 'CorrectIndex', 'ImageId', 'Explanation'];

export interface QuestionBank {
  csv: string;
  rows: number;
  /** Items the sheet cannot hold, with the reason, for the person to see. */
  skipped: Array<{ category: string; stem: string; reason: string }>;
}

// RFC 4180: a cell with a comma, quote or line break is quoted, with its quotes doubled.
const cell = (value: string) => (/[",\n\r]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value);

function row(category: string, item: ItemView): string[] | string {
  const options = item.options ?? [];
  if (options.length < 2) return 'it has no answer options';
  if (options.length > 4) return `it has ${options.length} options and the game shows four`;
  const letter = item.answer.trim();
  const correct = /^[A-D]$/.test(letter) ? 'ABCD'.indexOf(letter) : -1;
  if (correct < 0 || correct >= options.length) return 'its answer is not one of the options';
  const text = item.gloss ? `${item.stem} (${item.gloss.replace(/^\(|\)$/g, '')})` : item.stem;
  const choices = [0, 1, 2, 3].map((i) => options[i] ?? '');
  return [category, text, ...choices, String(correct + 1), '', item.explanation];
}

/** Every Item of the handout's topics and summary pages that fits the game: two to four options and a lettered answer. */
export function questionBank(doc: HandoutDoc): QuestionBank {
  const rows: string[][] = [];
  const skipped: QuestionBank['skipped'] = [];
  const sources = [...doc.topics.map((t) => ({ category: t.title, items: t.items })), ...doc.summaries.map((s) => ({ category: s.title, items: s.items }))];
  for (const { category, items } of sources) {
    for (const item of items) {
      const result = row(category, item);
      if (typeof result === 'string') skipped.push({ category, stem: item.stem, reason: result });
      else rows.push(result);
    }
  }
  const csv = [QUESTION_BANK_COLUMNS, ...rows].map((r) => r.map(cell).join(',')).join('\r\n');
  return { csv: `${csv}\r\n`, rows: rows.length, skipped };
}
