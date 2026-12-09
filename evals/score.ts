import type { Flag } from '@knowsis/core';
import { type CheckedVerdict, isStandIn } from '@knowsis/factcheck';
import type { KnownIssue, LectureSet, Seeded, SeededSet } from './sets.ts';

const secs = (t: string) => t.split(':').map(Number).reduce((total, n) => total * 60 + n, 0);
const stamp = (s: number) => [s / 3600, (s % 3600) / 60, s % 60].map((n) => String(Math.floor(n)).padStart(2, '0')).join(':');
const startOf = (f: Flag) => (f.locator?.kind === 'time' ? f.locator.start : undefined);
const pct = (n: number | undefined) => (n === undefined ? 'n/a' : `${Math.round(n * 100)}%`);
const cell = (t: string) => t.replace(/\|/g, '\\|').replace(/\s+/g, ' ').trim();
const kilo = (n: number) => (n >= 1000 ? `${Math.round(n / 1000)}k` : String(n));

export type Tokens = { input: number; output: number };
const tokens = (t: Tokens) => `${kilo(t.input)} in, ${kilo(t.output)} out`;

export interface LectureScore {
  rows: Array<{ known: KnownIssue; found: Flag | undefined }>;
  extra: Flag[];
  recall: number;
}

/**
 * A known issue is found by the nearest Flag that starts within the tolerance of one of its times. Each Flag finds at
 * most one known issue; the Flags left over are extra, for a tutor to judge.
 */
export function scoreLecture(flags: Flag[], known: KnownIssue[], toleranceSec: number): LectureScore {
  const used = new Set<string>();
  const rows = known.map((k) => {
    const gap = (f: Flag) => {
      const at = startOf(f);
      return at === undefined ? Infinity : Math.min(...k.times.map((t) => Math.abs(secs(t) - at)));
    };
    const found = flags.filter((f) => !used.has(f.id) && gap(f) <= toleranceSec).sort((a, b) => gap(a) - gap(b))[0];
    if (found) used.add(found.id);
    return { known: k, found };
  });
  return { rows, extra: flags.filter((f) => !used.has(f.id)), recall: rows.filter((r) => r.found).length / Math.max(known.length, 1) };
}

export interface SeededScore {
  rows: Array<{ seeded: Seeded; found: Flag | undefined }>;
  extra: Flag[];
  recall: number;
  /** Of the verifier's Flags, the share on a planted Claim; undefined when it raised none. */
  precision: number | undefined;
}

/**
 * A seeded error is found when the verifier raises a Flag on the Claim it was planted in. Rule Flags do not count, nor the
 * Flag of a stand-in Verdict, which no model judged.
 */
export function scoreSeeded(flags: Flag[], seeded: Seeded[], verdicts: CheckedVerdict[]): SeededScore {
  const unjudged = new Set(verdicts.filter(isStandIn).map((v) => v.claimId));
  const verifier = flags.filter((f) => f.origin === 'verifier' && !unjudged.has(f.claimId ?? ''));
  const planted = new Set(seeded.map((s) => s.claim));
  const onPlanted = (f: Flag) => f.claimId !== undefined && planted.has(f.claimId);
  const rows = seeded.map((s) => ({ seeded: s, found: verifier.find((f) => f.claimId === s.claim) }));
  return {
    rows,
    extra: verifier.filter((f) => !onPlanted(f)),
    recall: rows.filter((r) => r.found).length / Math.max(seeded.length, 1),
    precision: verifier.length ? verifier.filter(onPlanted).length / verifier.length : undefined,
  };
}

export interface LectureRun {
  preset: string;
  /** Which model filled each Role that ran, as the Job log names them. */
  models: string;
  date: string;
  tokens: Tokens;
}

export function lectureScorecard(set: LectureSet, run: LectureRun, score: LectureScore): string {
  const found = score.rows.filter((r) => r.found).length;
  return [
    `# ${set.name}`,
    '',
    `Run on ${run.date} with the ${run.preset} Preset (${run.models}). Tokens: ${tokens(run.tokens)}.`,
    `Known corrections: ${set.source}`,
    '',
    `**Recall: ${found} of ${score.rows.length} (${pct(score.recall)}).** Extra Flags: ${score.extra.length}, for a tutor to judge.`,
    '',
    `A known correction counts as found when a Flag starts within ${set.toleranceSec} seconds of one of its times, and each Flag finds at most one. Read each found row: its Flag should name the same mistake.`,
    '',
    '| # | Known correction | Time | Result | Flag |',
    '| --- | --- | --- | --- | --- |',
    ...score.rows.map(
      (r, i) =>
        `| ${i + 1} | ${cell(r.known.what)} | ${r.known.times.join(', ')} | ${r.found ? `found at ${stamp(startOf(r.found) ?? 0)}` : 'missed'} | ${r.found ? cell(r.found.message) : ''} |`,
    ),
    '',
    '## Extra Flags',
    '',
    ...(score.extra.length
      ? ['| Time | Kind | Flag |', '| --- | --- | --- |', ...score.extra.map((f) => `| ${stamp(startOf(f) ?? 0)} | ${f.kind} | ${cell(f.message)} |`)]
      : ['None.']),
    '',
  ].join('\n');
}

export interface SeededRun {
  /** The condition and the verifier model, such as "Cross-family: Gemini 4 Hydrogen". */
  label: string;
  tokens: Tokens;
  score: SeededScore;
}

export function seededScorecard(set: SeededSet, run: { preset: string; writtenBy: string; date: string }, runs: SeededRun[]): string {
  const checkers = [...new Set(set.seeded.map((s) => s.checkedBy.trim()))].join(', ');
  const result = (f: Flag | undefined) => (f ? `found (${f.kind})` : 'missed');
  return [
    `# ${set.name}`,
    '',
    `Run on ${run.date} with the ${run.preset} Preset. Handout written by ${run.writtenBy}. Seeded errors checked against the handout by ${checkers}.`,
    '',
    ...runs.map(
      (r) =>
        `- **${r.label}**: found ${r.score.rows.filter((x) => x.found).length} of ${r.score.rows.length} (${pct(r.score.recall)}), precision ${pct(r.score.precision)}, extra Flags ${r.score.extra.length}. Tokens: ${tokens(r.tokens)}.`,
    ),
    '',
    'A seeded error counts as found when the verifier raises a Flag on the Claim it was planted in; a Claim no model judged is not a find. Precision is the share of the verifier’s Flags that sit on a planted Claim. An extra Flag can still be a real problem in the handout, so a person reads them below.',
    '',
    `| # | Seeded error | Claim | ${runs.map((r) => r.label).join(' | ')} |`,
    `| --- | --- | --- | ${runs.map(() => '---').join(' | ')} |`,
    ...set.seeded.map((s, i) => `| ${i + 1} | ${cell(s.what)} | ${s.claim} | ${runs.map((r) => result(r.score.rows[i]?.found)).join(' | ')} |`),
    '',
    ...runs.flatMap((r) => [
      `## Extra Flags: ${r.label}`,
      '',
      ...(r.score.extra.length ? r.score.extra.map((f) => `- ${f.claimId ?? f.id} (${f.kind}): ${cell(f.message)}`) : ['None.']),
      '',
    ]),
  ].join('\n');
}
