import type { Answer } from '@knowsis/ai';
import type { Claim, Flag, Review } from '@knowsis/core';
import { type CheckedVerdict, type ClaimGroup, verdictFlag, verifyClaims } from '@knowsis/factcheck';
import { fallbackWriters, logAnswers, stillStands } from '../handout/job.ts';
import { reviewedText } from '../handout/review.ts';
import type { SpotDeps, SpotJob } from './job.ts';
import { answerText, keyed } from './write.ts';

/** A line of a station's answer page that the verifier checks. Only an explanation can take a fix; the key, a map and a table never do. */
export interface SpotClaim {
  claim: Claim;
  /** The station's index in the Job. */
  station: number;
  label: string;
  writable: boolean;
}

const ARROWS = { branch: '→', both: '↔', beside: '┄' } as const;
const LETTERS = 'ABCDEFGH';

/** Every explanation, handout caption, map link and table row, citing the handout pages its station shows; a station that shows none states textbook fact. */
export function spotClaims(job: SpotJob): SpotClaim[] {
  return job.stations.flatMap((station, i) => {
    const written = job.written[i];
    if (!written) return [];
    const citations = written.lecture.map((ref) => ({ locator: { kind: 'page' as const, sourceId: ref.source, page: ref.page } }));
    const line = (id: string, text: string, label: string, writable = false): SpotClaim => ({
      claim: { id: `s${station.number}.${id}`, text, citations, outsideKnowledge: !citations.length },
      station: i,
      label: `Station ${station.number}, ${label}`,
      writable,
    });
    const out = station.items.flatMap((item, k) => {
      const answer = written.answers[k];
      return answer ? [line(`q${k}`, `${answer.explanation} (explains Q${item.number} “${item.stem}”, whose key is ${keyed(item)})`, `Q${item.number}`, true)] : [];
    });
    // A caption names one handout page, so it cites that page alone.
    written.lecture.forEach(({ source, page, shows }, j) => {
      const text = `${job.sources.find((s) => s.id === source)?.name ?? source} page ${page} shows ${shows}`;
      out.push({ claim: { id: `s${station.number}.p${j}`, text, citations: [citations[j]!], outsideKnowledge: false }, station: i, label: `Station ${station.number}, handout caption ${j + 1}`, writable: false });
    });
    const board = written.board;
    if (board?.kind === 'map') {
      const box = (n: number) => `${board.nodes[n]!.name}${board.nodes[n]!.note ? ` (${board.nodes[n]!.note})` : ''}`;
      board.links.forEach(({ from, to, type }, j) => {
        if (board.nodes[from] && board.nodes[to] && from !== to) out.push(line(`l${j}`, `${box(from)} ${ARROWS[type]} ${box(to)} (connection map “${board.title}”)`, `map link ${j + 1}`));
      });
    } else if (board) {
      board.rows.forEach((row, j) => out.push(line(`r${j}`, `${board.title}: ${board.columns.map((column, x) => `${column}: ${row[x] ?? ''}`).join('; ')}`, `table row ${j + 1}`)));
    }
    return out;
  });
}

/** The Flags a person decides: every doubt about the key, then every rule a station still breaks. The key's answers never change. */
export function spotFlags(job: SpotJob): Flag[] {
  const doubts = job.stations.flatMap((station, i) =>
    (job.written[i]?.answers ?? []).flatMap(({ doubt }, k): Flag[] => {
      const item = station.items[k];
      const other = item?.options[LETTERS.indexOf(doubt?.answer ?? '')];
      // A doubt that still names the key's own letter, or no option, after the writer's repairs says nothing to decide.
      if (!doubt || !item || !other || doubt.answer === item.answer) return [];
      return [{
        id: `flag-key-${station.number}-${item.number}`,
        origin: 'rule',
        severity: 'high',
        kind: 'answer-uncertain',
        message: `Station ${station.number}, Q${item.number}: the key marks ${item.answer}${answerText(item).length > 1 ? ` (${answerText(item)})` : ''}; the writer would answer ${doubt.answer}${other.length > 1 ? ` (${other})` : ''}. ${doubt.reason} The PDF keeps the key's answer; approve to print this doubt as a note under it.`,
      }];
    }),
  );
  const rules = job.issues.map((issue, n): Flag => ({ id: `flag-rule-${issue.station}-${n + 1}`, origin: 'rule', severity: 'medium', kind: 'layout', message: `Station ${issue.station}: ${issue.message}` }));
  return [...doubts, ...rules];
}

/**
 * The fact-check Stage: each station's Claims go to the verifier with only its picture and the handout pages it shows
 * (ADR 0004). A retry sends only the Claims that have no Verdict yet.
 */
export async function factcheckSpot(job: SpotJob, deps: SpotDeps): Promise<SpotJob> {
  const claims = spotClaims(job);
  const byId = new Map(claims.map((c) => [c.claim.id, c]));
  const writers = fallbackWriters(job.log);
  // A station's writer wrote all of its Claims; the write Stage logs it as "s" and the station's number.
  const avoid = (claim: Claim) => writers([`s${job.stations[byId.get(claim.id)!.station]!.number}`]);
  const kept = job.verdicts.filter((v) => byId.has(v.claimId) && stillStands(v, avoid(byId.get(v.claimId)!.claim)));
  const todo = claims.filter((c) => !kept.some((v) => v.claimId === c.claim.id));
  const groups: ClaimGroup[] = [];
  for (const i of new Set(todo.map((c) => c.station))) {
    const station = job.stations[i]!;
    const pages = [{ page: station.page, label: "the station's picture", text: '', image: await deps.photo(station.page) }];
    for (const ref of job.written[i]!.lecture) {
      const source = job.sources.find((s) => s.id === ref.source)!;
      pages.push({ page: ref.page, label: `${source.name} page ${ref.page}`, text: source.pages.find((p) => p.page === ref.page)?.text ?? '', image: await deps.image(ref.source, ref.page) });
    }
    groups.push({ claims: todo.filter((c) => c.station === i).map((c) => c.claim), pages });
  }
  const fresh: CheckedVerdict[] = [];
  const paid: Answer<unknown>[] = [];
  const checked = (): SpotJob => ({ ...job, verdicts: [...kept, ...fresh], log: [...job.log, ...logAnswers('factcheck', paid, deps.now?.() ?? new Date())] });
  await verifyClaims(deps.gateway, { groups, outside: [], rules: 'spot', avoid }, async (done, total, finished) => {
    fresh.push(...finished.verdicts);
    if (finished.answer) paid.push(finished.answer);
    deps.progress?.(`Checking claims: part ${done} of ${total}`, done / total);
    await deps.save(checked());
  });
  const verdicts = [...kept, ...fresh].flatMap((v): Flag[] => {
    const c = byId.get(v.claimId)!;
    const flag = verdictFlag(v, c.claim, c.label);
    if (!flag || c.writable || !flag.suggestion) return flag ? [flag] : [];
    const { suggestion, ...rest } = flag;
    return [{ ...rest, message: `${rest.message} Suggested wording: ${suggestion}` }];
  });
  return { ...checked(), flags: [...spotFlags(job), ...verdicts] };
}

// A fix that repeats the context a Claim carries in its closing parenthesis is trimmed back.
const CONTEXT = /\s*\(explains Q[\s\S]*$/;

/** Records a Review. An approved fix or an edit replaces the explanation it names; a doubt about the key changes no answer. */
export function applySpotReview(job: SpotJob, review: Review): SpotJob {
  const flag = job.flags.find((f) => f.id === review.flagId);
  if (!flag) throw new Error(`No Flag ${review.flagId} on this spot test.`);
  const next = { ...job, reviews: [...job.reviews.filter((r) => r.flagId !== review.flagId), review] };
  const text = reviewedText(flag, review)?.replace(CONTEXT, '').trim();
  const claim = spotClaims(job).find((c) => c.claim.id === flag.claimId);
  if (!text || !claim?.writable) return next;
  const k = Number(/\.q(\d+)$/.exec(claim.claim.id)![1]);
  const written = next.written[claim.station]!;
  const answers = written.answers.map((a, n) => (n === k ? { ...a, explanation: text } : a));
  return { ...next, written: next.written.map((w, n) => (n === claim.station ? { ...written, answers } : w)) };
}

/** The explanation a writable Claim id points at, without the context its Claim carries, for the Review screen's Edit box; undefined for a map link, a table row or a doubt about the key. */
export function spotRawText(job: SpotJob, claimId: string): string | undefined {
  const claim = spotClaims(job).find((c) => c.claim.id === claimId);
  return claim?.writable ? job.written[claim.station]?.answers[Number(/\.q(\d+)$/.exec(claimId)![1])]?.explanation : undefined;
}

/** The note an approved or edited doubt prints under the key's answer; none for a rejected or undecided one. */
export function keyNote(job: SpotJob, station: number, item: string): string | undefined {
  const id = `flag-key-${station}-${item}`;
  const review = job.reviews.find((r) => r.flagId === id);
  if (!review || review.decision === 'reject') return undefined;
  if (review.decision === 'edit') return review.editedText.trim();
  const i = job.stations.findIndex((s) => s.number === station);
  const k = job.stations[i]?.items.findIndex((it) => it.number === item) ?? -1;
  const doubt = job.written[i]?.answers[k]?.doubt;
  const option = doubt && job.stations[i]!.items[k]!.options[LETTERS.indexOf(doubt.answer)];
  return doubt && option ? `${doubt.answer}${option.length > 1 ? ` (${option})` : ''} may also be right: ${doubt.reason}` : undefined;
}
