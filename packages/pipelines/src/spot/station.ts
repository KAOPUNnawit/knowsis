import { z } from 'zod';

/** One question of a spot-test station, word for word, with the answer its key marks. */
export const SpotItem = z.object({
  /** As the key prints it. */
  number: z.string().min(1),
  stem: z.string().min(1),
  options: z.array(z.string().min(1)).min(2).max(8),
  /** The letter of the one marked option; null when the key marks none, or more than one. */
  answer: z.string().regex(/^[A-H]$/).nullable(),
});
export type SpotItem = z.infer<typeof SpotItem>;

/** One station of a typed spot-test key: the page that shows it, and its questions. */
export const SpotStation = z.object({ page: z.number().int().positive(), items: z.array(SpotItem).min(1) });
export type SpotStation = z.infer<typeof SpotStation>;

/** A piece of a page's text layer, in PDF points (y counts up from the bottom), with the colour it is drawn in. */
export interface TextRun {
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
  ink: [red: number, green: number, blue: number];
}

interface Line { text: string; x: number; y: number; right: number; height: number; runs: TextRun[] }

/** Runs of one size side by side on a baseline, joined. A wide gap or another size starts another line, such as a picture's label. */
function linesOf(runs: TextRun[]): Line[] {
  const rows: TextRun[][] = [];
  for (const run of runs.filter((r) => r.text.trim()).sort((a, b) => b.y - a.y)) {
    const row = rows.at(-1);
    if (row && row[0]!.y - run.y < run.height * 0.4) row.push(run);
    else rows.push([run]);
  }
  return rows.flatMap((row) => {
    const lines: Line[] = [];
    for (const run of row.sort((a, b) => a.x - b.x)) {
      const line = lines.at(-1);
      const gap = line ? run.x - line.right : Infinity;
      if (!line || gap > line.height || Math.abs(run.height - line.height) > line.height * 0.15) {
        lines.push({ text: run.text, x: run.x, y: run.y, right: run.x + run.width, height: run.height, runs: [run] });
      } else {
        // A PDF splits words into runs at will, so only the gap says where a space is.
        line.text += (gap > line.height * 0.15 ? ' ' : '') + run.text;
        line.right = run.x + run.width;
        line.runs.push(run);
      }
    }
    return lines.map((line) => ({ ...line, text: line.text.replace(/\s+/g, ' ').trim() }));
  });
}

const LETTERS = 'ABCDEFGH';
const MAX_QUESTIONS = 3;
const QUESTION = /^(\d{1,3})\s?[.)](?!\d)\s?(\S.*)$/;
const OPTION = /^([A-H])\s?[.)]\s?(\S.*)$/i;
const length = (text: string) => text.replace(/\s/g, '').length;

/** The runs of a line after its number or letter, which a key can leave in another colour by accident. */
function textRuns(line: Line, text: string): TextRun[] {
  let left = length(text);
  return line.runs.toReversed().filter((run) => {
    const inText = left > 0;
    left -= length(run.text);
    return inText;
  });
}

function inkOf(runs: TextRun[]): number[] {
  const total = runs.reduce((n, r) => n + r.width, 0);
  return [0, 1, 2].map((c) => runs.reduce((sum, r) => sum + r.ink[c]! * r.width, 0) / total);
}
const isColoured = (runs: TextRun[]) => Math.max(...inkOf(runs)) - Math.min(...inkOf(runs)) > 80;

/** A question or option being read: where its text starts, which its next line must match. */
interface Block { text: string; x: number; runs: TextRun[]; last: Line }

function blockOf(line: Line, text: string): Block {
  const runs = textRuns(line, text);
  const first = runs.at(-1)!;
  // When the number and the text share a run, the text starts part of the way along it.
  const shared = runs.length === line.runs.length ? first.width * (1 - length(text) / length(line.text)) : 0;
  return { text, x: first.x + shared, runs, last: line };
}

/**
 * Reads one page of a typed spot-test key, which holds one station: its name ("Station 5"), a picture, and one column of up
 * to three numbered questions with lettered options, the answer printed in colour. It is for an exam, so it never guesses: below the first question, a page with any text that does not fit that
 * shape, but for a picture's labels of a letter or two, is `unreadable` as a whole. `typed` is the text that is not part
 * of the picture. `continues` means the page starts with options that belong to the page before. Undefined means it holds
 * no question.
 */
export function readStation(runs: TextRun[]): { items: SpotItem[]; typed: TextRun[] } | { unreadable: string; continues?: true } | undefined {
  const lines = linesOf(runs);
  const unreadable = (line: Line) => ({ unreadable: `“${line.text}” does not fit the questions and options around it.` });
  const start = lines.findIndex((line) => QUESTION.test(line.text));
  const option = lines.findIndex((line) => OPTION.test(line.text));
  if (option >= 0 && (start < 0 || option < start)) return { ...unreadable(lines[option]!), continues: true };
  if (start < 0) return undefined;
  // A question with no options is something to read at a station, and an instruction anywhere else.
  if (option < 0) return lines.some((line) => /^station\b/i.test(line.text)) ? unreadable(lines[start]!) : undefined;

  const questions: Array<{ number: number; stem: Block; options: Block[] }> = [];
  // A page counts as one station only when it says so: a layout can put several stations' pictures anywhere, but it names each one.
  // The line is the name alone, "Station 5": a "Station No." header or a "Station 1–3" title names no one station.
  const typed = lines.slice(0, start).filter((line) => /^station\s*\d{1,3}$/i.test(line.text));
  if (typed.length !== 1) return { unreadable: 'The page does not name one station, as “Station 5”, above its questions.' };
  const first = lines[start]!;
  const near = (a: number, b: number) => Math.abs(a - b) < first.height * 0.6;
  /** How far right the typed column reaches: only a line that gets near it can run onto the next one. */
  const edge = Math.max(...lines.slice(start).filter((line) => line.x < first.x + first.height * 5).map((line) => line.right));
  let open: Block | undefined;
  for (const line of lines.slice(start)) {
    const question = questions.at(-1);
    const asked = QUESTION.exec(line.text);
    const option = OPTION.exec(line.text);
    const same = Math.abs(line.height - first.height) < first.height * 0.15;
    // A wider gap has room for a picture, which would make this the next station.
    const follows = !open || open.last.y - line.y < first.height * 4;
    if (asked && same && follows && questions.length < MAX_QUESTIONS && (!question || (Number(asked[1]) === question.number + 1 && question.options.length >= 2 && near(blockOf(line, asked[2]!).x, questions[0]!.stem.x)))) {
      open = blockOf(line, asked[2]!);
      questions.push({ number: Number(asked[1]), stem: open, options: [] });
    } else if (option && same && follows && question && option[1]!.toUpperCase() === LETTERS[question.options.length] && line.x > first.x && near(blockOf(line, option[2]!).x, questions[0]!.options[0]?.x ?? blockOf(line, option[2]!).x)) {
      open = blockOf(line, option[2]!);
      question.options.push(open);
    } else if (
      open && same && !asked && !option && near(line.x, open.x) && open.last.y - line.y < line.height * 2.2 && open.last.right - first.x > (edge - first.x) * 0.75 &&
      inkOf(line.runs).every((c, i) => Math.abs(c - inkOf(open!.runs)[i]!) < 60)
    ) {
      open.text += ` ${line.text}`;
      open.runs = [...open.runs, ...line.runs];
      open.last = line;
    } else if (length(line.text) > 2) {
      return unreadable(line);
    } else {
      continue;
    }
    typed.push(line);
  }

  for (const line of typed) {
    // Text beside a typed line and not in it, such as a subscript or the other half of a pair, is a part of it that was not read.
    const loose = lines.find((l) => !typed.includes(l) && l.x < line.right + line.height * 8 && l.right > line.x && l.y < line.y + line.height * 0.9 && l.y > line.y - line.height * 0.6);
    if (loose) return unreadable(loose);
  }
  const items: SpotItem[] = [];
  for (const { number, stem, options } of questions) {
    // "Vagus c. Phrenic nerve" is two options on one line.
    const doubled = options.find((option, i) => new RegExp(`\\s[${LETTERS.slice(i + 1)}]\\s?[.)](\\s|$)`, 'i').test(option.text));
    if (options.length < 2 || options.length > LETTERS.length || doubled) return unreadable((doubled ?? stem).last);
    const marked = options.flatMap((option, i) => (isColoured(option.runs) ? [LETTERS[i]!] : []));
    items.push({ number: String(number), stem: stem.text, options: options.map((option) => option.text), answer: marked.length === 1 ? marked[0]! : null });
  }
  return { items, typed: typed.flatMap((line) => line.runs) };
}
