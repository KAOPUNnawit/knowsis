import { type Claim, type Flag, type Review } from '@knowsis/core';
import { type ClaimGroup, doseFlag, verdictFlag, verifyClaims } from '@knowsis/factcheck';
import { logAnswers } from '../handout/job.ts';
import { keepMarks, reviewedText } from '../handout/review.ts';
import { PLACEMENT, PREFIX } from './cards.ts';
import type { DeckDeps, DeckJob } from './job.ts';
import { sectionQuestions } from './order.ts';

/**
 * A checkable statement of the deck. Its id names its place: a card's line (`H-C1.l2`), Thai key point (`.k1`),
 * Thai explanation (`.x1`) or tutor note (`.n1`); a question's answer (`H1.a`) or Thai answer bullet (`H1.b1`);
 * a section's Thai big picture (`H.big`) or exam trap (`H.t1`).
 */
export interface DeckClaim {
  claim: Claim;
  label: string;
  section: number;
  /** A table row is checked with its header; a fix cannot be written back cell by cell, so it goes in the message. */
  tableRow?: true;
}

const plain = (text: string) => text.replace(/<br\s*\/?>/g, ' ').replace(/<\/?(b|i|sub|sup)>/g, '').replace(/\{\{|\}\}/g, '');
const cells = (row: string) => plain(row).replace(/^\|\s*|\s*\|\s*$/g, '').split(/\s*\|\s*/);
const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
const LETTERS = 'ABCDEFGH';
const letters = (options: string[]) => options.map((o, i) => `${LETTERS[i]}. ${o}`).join('; ');
// Claims carry their card, question or section in a closing parenthesis; a fix that repeats it, in any quote marks, is trimmed back.
const CONTEXT = /\s*\((?:card |question [^:]*: |section )["“'‘][\s\S]*$/;
// The marks a deck text can carry. The verifier sees the text without them, so a fix gets each back where its word survives.
const MARKS = [['{{', '}}'], ['<b>', '</b>'], ['<i>', '</i>'], ['<sub>', '</sub>'], ['<sup>', '</sup>']] as const;
const pagesOf = (cards: Array<{ figures: Array<{ page: number }> }>) => cards.flatMap((c) => c.figures.map((f) => f.page));

/**
 * Every checkable statement of the deck. Tutor notes and textbook answers are outside knowledge; the rest cite the
 * section's slides, the figures of their own card first (a question's card is the one it follows), so a Flag never
 * points at the section's title slide when a slide with the content exists.
 */
export function deckClaims(job: DeckJob): DeckClaim[] {
  const out: DeckClaim[] = [];
  (job.plan?.sections ?? []).forEach((section, i) => {
    const pages = range(section.from, section.to);
    const cite = (first: number[] = []) => [...new Set([...first, ...pages])].map((page) => ({ locator: { kind: 'page' as const, sourceId: section.source, page } }));
    const add = (id: string, text: string, label: string, outside: boolean, citations = cite(), tableRow = false) =>
      out.push({ claim: { id, text, citations: outside ? [] : citations, outsideKnowledge: outside }, label, section: i, ...(tableRow ? { tableRow } : {}) });
    const layers = job.layers[i];
    const cards = job.cards[i] ?? [];
    for (const card of cards) {
      const at = `Section ${section.id}, card ${card.id} “${card.title}”`;
      const onCard = cite(pagesOf([card]));
      let heading = '';
      card.lines.forEach((line, k) => {
        if (PLACEMENT.test(line.trim())) return;
        if (line.startsWith('## ')) return void (heading = plain(line.slice(3)));
        const context = ` (card “${card.title}”${heading ? `, under “${heading}”` : ''})`;
        if (line.startsWith('|')) {
          const head = card.lines.slice(0, k).findLastIndex((l) => !l.startsWith('|')) + 1;
          if (head === k) return;
          const header = cells(card.lines[head]!);
          const text = cells(line).map((c, n) => (header[n] ? `${header[n]}: ${c}` : c)).join('; ');
          return add(`${card.id}.l${k + 1}`, `${text}${context}`, `${at}, table row`, false, onCard, true);
        }
        add(`${card.id}.l${k + 1}`, `${plain(line.replace(PREFIX, ''))}${context}`, `${at}, line ${k + 1}`, false, onCard);
      });
      const thai = layers?.cards.find((c) => c.id === card.id);
      const context = ` (card “${card.title}”)`;
      thai?.keyPoints.forEach((t, n) => add(`${card.id}.k${n + 1}`, `${plain(t)}${context}`, `${at}, Thai key point ${n + 1}`, false, onCard));
      thai?.explain.forEach((t, n) => add(`${card.id}.x${n + 1}`, `${plain(t)}${context}`, `${at}, Thai explanation ${n + 1}`, false, onCard));
      thai?.notes.forEach((note, n) => add(`${card.id}.n${n + 1}`, `${plain(note.text)}${context}`, `${at}, tutor note ${n + 1}`, true));
    }
    for (const q of sectionQuestions(job, i)) {
      const at = `Section ${section.id}, question ${q.id} (${q.item.years.join(' · ')})`;
      const ask = `${q.item.stem}${q.item.options ? ` Options: ${letters(q.item.options)}.` : ''}`;
      const settled = q.answer && q.answer.basis !== 'uncertain';
      const outside = !settled || q.answer!.basis === 'textbook';
      const onCard = cite(pagesOf([cards[q.card]!]));
      if (settled) add(`${q.id}.a`, `Question: ${ask} Answer: ${q.answer!.answer}. ${q.answer!.explanation}`, `${at}, answer`, outside, onCard);
      layers?.questions.find((x) => x.id === q.id)?.bullets.forEach((b, n) => add(`${q.id}.b${n + 1}`, `${plain(b)} (question ${q.id}: “${ask}”)`, `${at}, Thai answer bullet ${n + 1}`, outside, onCard));
    }
    if (layers) {
      const at = `Section ${section.id} “${section.short}”`;
      const onCards = cite(pagesOf(cards));
      add(`${section.id}.big`, `${plain(layers.big)} (section “${section.title}”)`, `${at}, Thai big picture`, false, onCards);
      layers.traps.forEach((t, n) => add(`${section.id}.t${n + 1}`, `${plain(t)} (section “${section.title}”)`, `${at}, exam trap ${n + 1}`, false, onCards));
    }
  });
  return out;
}

/** Rule checks that still failed after the writer's repairs, as Flags for the tutor. */
const issueFlag = (issue: DeckJob['issues'][number], index: number): Flag => ({
  id: `flag-rule-${issue.stage}-${index + 1}`,
  origin: 'rule',
  severity: 'medium',
  kind: issue.stage === 'answers' ? 'unsupported' : 'layout',
  message: `${issue.section ? `Section ${issue.section}: ` : ''}${issue.message}`,
});

/** The fact-check Stage: each section's Claims go to the verifier with only that section's slides (ADR 0004). */
export async function factcheckDeck(job: DeckJob, deps: DeckDeps): Promise<DeckJob> {
  const claims = deckClaims(job);
  const groups: ClaimGroup[] = [];
  for (const [i, section] of (job.plan?.sections ?? []).entries()) {
    const mine = claims.filter((c) => c.section === i && !c.claim.outsideKnowledge).map((c) => c.claim);
    if (!mine.length) continue;
    const source = job.sources.find((s) => s.id === section.source)!;
    const pages = await Promise.all(
      range(section.from, section.to).map(async (page) => ({ page, text: source.pages[page - 1]?.text ?? '', image: await deps.image(source.id, page, 'view') })),
    );
    groups.push({ claims: mine, pages });
  }
  const outside = claims.filter((c) => c.claim.outsideKnowledge).map((c) => c.claim);
  const { verdicts, answers } = await verifyClaims(deps.gateway, { groups, outside, deck: true }, (done, total) =>
    deps.progress?.(`Checking claims: part ${done} of ${total}`, done / total),
  );
  const byId = new Map(claims.map((c) => [c.claim.id, c]));
  const uncertain = (job.plan?.sections ?? []).flatMap((section, i) =>
    sectionQuestions(job, i)
      .filter((q) => !q.answer || q.answer.basis === 'uncertain')
      .map((q): Flag => ({
        id: `flag-answer-${q.item.id}`,
        origin: 'rule',
        severity: 'medium',
        kind: 'answer-uncertain',
        message: `Section ${section.id}, question ${q.id} (${q.item.years.join(' · ')}): the answer could not be settled from a key, the lecture or a textbook, so the deck shows it as an open question.`,
      })),
  );
  const flags = [
    ...uncertain,
    ...job.issues.map(issueFlag),
    ...claims.flatMap((c) => doseFlag(c.claim, c.label) ?? []),
    ...verdicts.flatMap((v): Flag[] => {
      const c = byId.get(v.claimId)!;
      const flag = verdictFlag(v, c.claim, c.label);
      if (!flag || !c.tableRow || !flag.suggestion) return flag ? [flag] : [];
      const { suggestion, ...rest } = flag;
      return [{ ...rest, message: `${rest.message} Suggested wording: ${suggestion}` }];
    }),
  ];
  return { ...job, verdicts, flags, log: [...job.log, ...logAnswers('factcheck', answers, deps.now?.() ?? new Date())] };
}

interface Place { text: string; write: (text: string) => DeckJob }

const ID = /^(.+)\.(big|a|[lkxnbt])(\d*)$/;
const swap = <T>(list: T[], at: number, change: (old: T) => T) => list.map((x, k) => (k === at ? change(x) : x));
const withMarks = (old: string, text: string) => MARKS.reduce((t, [open, close]) => keepMarks(old, t, open, close), text);
/** A place whose fix gets the old text's blanks and marks back wherever their words survive. */
const marked = (old: string, write: (text: string) => DeckJob): Place => ({ text: old, write: (fix) => write(withMarks(old, fix)) });

/**
 * The key and the reason an answer fix gives. A multiple-choice fix keys only in the form "Answer: B. <why>"; an open
 * one gives the words up to the first full stop after "Answer:". Undefined otherwise, or when the fix says "Answer:"
 * more than once, so a fix never moves the key by a guess.
 */
function readAnswer(text: string, options: string[] | null, old: string): { answer: string; explanation: string } | undefined {
  if ((text.match(/answer\s*[:：]/gi) ?? []).length !== 1) return undefined;
  if (options) {
    const [, answer = '', explanation = ''] = /(?:^|\s)Answer: ([A-H])\. (\S[\s\S]*)$/.exec(text) ?? [];
    return answer && LETTERS.indexOf(answer) < options.length ? { answer, explanation: explanation.trim() } : undefined;
  }
  const said = /(?:^|\s)Answer:\s*([\s\S]*)$/i.exec(text)?.[1]?.trim() ?? '';
  // The old answer stays whole when the fix repeats it, full stops and all.
  const answer = [old, plain(old)].find((whole) => said.startsWith(`${whole}.`)) ?? /^(.+?)(?=\.\s|\.?$)/s.exec(said)?.[1];
  const explanation = said.slice(answer?.length ?? 0).replace(/^[\s.]*/, '').trim();
  return answer && explanation ? { answer, explanation } : undefined;
}

/** Where a Claim id points in the deck: the text there now, and how to write new text in its place. */
function placeOf(job: DeckJob, claimId: string): Place | undefined {
  const m = ID.exec(claimId);
  if (!m) return undefined;
  const [, at = '', part = '', num = ''] = m;
  const n = Number(num) - 1;
  const withLayers = (i: number, change: (l: NonNullable<DeckJob['layers'][number]>) => DeckJob['layers'][number]) => ({ ...job, layers: swap(job.layers, i, (l) => (l ? change(l) : l)) });
  if ('lkxn'.includes(part)) {
    const i = job.cards.findIndex((cards) => cards?.some((c) => c.id === at));
    const card = job.cards[i]?.find((c) => c.id === at);
    if (!card) return undefined;
    if (part === 'l') {
      const old = card.lines[n];
      if (old === undefined) return undefined;
      const line = (text: string) => {
        if (old.startsWith('|')) return text.trim().startsWith('|') ? text.trim() : `| ${text.trim()} |`;
        return PREFIX.test(text) ? text : `${PREFIX.exec(old)?.[0] ?? ''}${text}`;
      };
      return marked(old, (text) => ({ ...job, cards: swap(job.cards, i, (cards) => cards!.map((c) => (c.id === at ? { ...c, lines: swap(c.lines, n, () => line(text)) } : c))) }));
    }
    const thai = job.layers[i]?.cards.find((c) => c.id === at);
    const old = part === 'k' ? thai?.keyPoints[n] : part === 'x' ? thai?.explain[n] : thai?.notes[n]?.text;
    if (old === undefined) return undefined;
    const update = (text: string) => (c: NonNullable<typeof thai>) =>
      part === 'k' ? { ...c, keyPoints: swap(c.keyPoints, n, () => text) }
      : part === 'x' ? { ...c, explain: swap(c.explain, n, () => text) }
      : { ...c, notes: swap(c.notes, n, (note) => ({ ...note, text })) };
    return marked(old, (text) => withLayers(i, (l) => ({ ...l, cards: l.cards.map((c) => (c.id === at ? update(text)(c) : c)) })));
  }
  if (part === 'a' || part === 'b') {
    const i = (job.plan?.sections ?? []).findIndex((_, k) => sectionQuestions(job, k).some((q) => q.id === at));
    const q = sectionQuestions(job, i).find((x) => x.id === at);
    if (!q?.answer) return undefined;
    if (part === 'b') {
      const old = job.layers[i]?.questions.find((x) => x.id === at)?.bullets[n];
      if (old === undefined) return undefined;
      return marked(old, (text) => withLayers(i, (l) => ({ ...l, questions: l.questions.map((x) => (x.id === at ? { ...x, bullets: swap(x.bullets, n, () => text) } : x)) })));
    }
    const answer = q.answer;
    const options = q.item.options;
    const write = (text: string) => {
      const said = readAnswer(text, options, answer.answer);
      if (!said) throw new Error(`Question ${q.id}: write the fix as "Answer: ${options ? `<letter A to ${LETTERS[options.length - 1]}>` : '<short answer>'}. <why>", with "Answer:" written once, to change its answer.`);
      // An open answer gets its own marks back first, so a fix that only drops them does not move it.
      const key = options ? said.answer : withMarks(answer.answer, said.answer);
      const moved = key !== answer.answer;
      // The recall note, the Thai reasons and the SAY line argued for the old key; without them the deck shows the new explanation.
      // Marks come back inside the explanation only, so an old bold "B" can never land on the key letter.
      const explanation = withMarks(answer.explanation, said.explanation);
      const answers = swap(job.answers, i, (list) => list!.map((a) => (a.id === answer.id ? { ...answer, ...said, answer: key, explanation, ...(moved ? { recallNote: null } : {}) } : a)));
      if (!moved) return { ...job, answers };
      return { ...withLayers(i, (l) => ({ ...l, questions: l.questions.map((x) => (x.id === at ? { ...x, bullets: [], say: null } : x)) })), answers };
    };
    return { text: `Answer: ${answer.answer}. ${answer.explanation}`, write };
  }
  const i = (job.plan?.sections ?? []).findIndex((s) => s.id === at);
  const layers = job.layers[i];
  const old = part === 'big' ? layers?.big : layers?.traps[n];
  if (old === undefined) return undefined;
  return marked(old, (text) => withLayers(i, (l) => (part === 'big' ? { ...l, big: text } : { ...l, traps: swap(l.traps, n, () => text) })));
}

/** The text a Claim id points at, with its blanks and bold, for the Edit box. */
export const deckRawText = (job: DeckJob, claimId: string) => placeOf(job, claimId)?.text;

/**
 * Writes new text where a Claim id points; a card line keeps its block marker, and every text keeps its blanks and
 * marks wherever their words survive (an answer, inside its explanation). Throws on an answer fix that is not in the
 * "Answer: <key>. <why>" form.
 */
export function writeDeckClaim(job: DeckJob, claimId: string, text: string): DeckJob {
  return placeOf(job, claimId)?.write(text.replace(CONTEXT, '').trim()) ?? job;
}

/** Records a Review and writes an approved fix or an edit into the deck; a rejection changes nothing in the deck. Throws as writeDeckClaim does, so the caller keeps the Flag open. */
export function applyDeckReview(job: DeckJob, review: Review): DeckJob {
  const flag = job.flags.find((f) => f.id === review.flagId);
  if (!flag) throw new Error(`No Flag ${review.flagId} on this deck.`);
  const next = { ...job, reviews: [...job.reviews.filter((r) => r.flagId !== review.flagId), review] };
  const text = reviewedText(flag, review);
  return text && flag.claimId ? writeDeckClaim(next, flag.claimId, text) : next;
}
