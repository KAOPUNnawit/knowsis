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

interface Line { text: string; x: number; y: number; height: number; runs: TextRun[] }

/** Runs on one baseline, joined. A wide gap starts another line, because a picture's label can sit level with an option. */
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
      const last = line?.runs.at(-1);
      const gap = last ? run.x - last.x - last.width : Infinity;
      if (!line || gap > run.height * 2) {
        lines.push({ text: run.text, x: run.x, y: run.y, height: run.height, runs: [run] });
      } else {
        // A PDF splits words into runs at will, so only the gap says where a space is.
        line.text += (gap > run.height * 0.15 ? ' ' : '') + run.text;
        line.runs.push(run);
      }
    }
    return lines.map((line) => ({ ...line, text: line.text.replace(/\s+/g, ' ').trim() }));
  });
}

const LETTERS = 'ABCDEFGH';
const length = (text: string) => text.replace(/\s/g, '').length;

/** The runs that hold an option's text, without its letter, which a key can leave in another colour by accident. */
function textRuns(line: Line, text: string): TextRun[] {
  let left = length(text);
  return line.runs.toReversed().filter((run) => {
    const inText = left > 0;
    left -= length(run.text);
    return inText;
  });
}
const isColoured = (runs: TextRun[]) => {
  const total = runs.reduce((n, r) => n + r.width, 0);
  const ink = [0, 1, 2].map((c) => runs.reduce((sum, r) => sum + r.ink[c]! * r.width, 0) / total);
  return Math.max(...ink) - Math.min(...ink) > 80;
};

/**
 * Reads one page of a typed spot-test key: numbered questions, lettered options, and the answer printed in colour.
 * Nothing is guessed. `typed` is the text that is not part of the picture; undefined means the page holds no station.
 */
export function readStation(runs: TextRun[]): { items: SpotItem[]; typed: TextRun[] } | undefined {
  const questions: Array<{ number: string; stem: string; options: Array<{ text: string; runs: TextRun[] }> }> = [];
  const typed: TextRun[] = [];
  // The question or option that a line below may continue.
  let open: { line: Line; add: (line: Line) => void } | undefined;
  for (const line of linesOf(runs)) {
    const question = questions.at(-1);
    const asked = /^(\d{1,3})\s?[.)]\s?(.+)$/.exec(line.text);
    const option = /^([A-H])\s?[.)]\s?(.+)$/i.exec(line.text);
    if (/^station\b/i.test(line.text)) {
      open = undefined;
    } else if (asked) {
      const next = { number: asked[1]!, stem: asked[2]!, options: [] };
      questions.push(next);
      open = { line, add: (l) => (next.stem += ` ${l.text}`) };
    } else if (question && option && option[1]!.toUpperCase() === LETTERS[question.options.length]) {
      const next = { text: option[2]!, runs: textRuns(line, option[2]!) };
      question.options.push(next);
      open = {
        line,
        add: (l) => {
          next.text += ` ${l.text}`;
          next.runs = [...next.runs, ...l.runs];
        },
      };
    } else if (open && open.line.y - line.y < line.height * 2.2 && line.x > open.line.x && line.x < open.line.x + line.height * 4) {
      open.add(line);
      open = { ...open, line: { ...open.line, y: line.y } };
    } else {
      continue;
    }
    typed.push(...line.runs);
  }
  const items = questions
    .filter((q) => q.options.length >= 2)
    .map(({ number, stem, options }) => {
      const marked = options.flatMap((o, i) => (isColoured(o.runs) ? [LETTERS[i]!] : []));
      return { number, stem, options: options.map((o) => o.text), answer: marked.length === 1 ? marked[0]! : null };
    });
  return items.length ? { items, typed } : undefined;
}
