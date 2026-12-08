import type { Answer } from '@knowsis/ai';
import { type CaseSlide, type Claim, type Flag, type Review } from '@knowsis/core';
import { type CheckedVerdict, type ClaimGroup, verdictFlag, verifyClaims } from '@knowsis/factcheck';
import { fallbackWriters, logAnswers, stillStands } from '../handout/job.ts';
import { keepMarks, reviewedText } from '../handout/review.ts';
import { evidence, lookup, validRefs } from './doc.ts';
import type { CaseDeps, CaseJob } from './job.ts';
import { type Ref, plain } from './write.ts';

/**
 * A checkable statement of the case. Its id is its slide and its place in it, joined by dots (`q2.why.0`: the first
 * explanation line of slide q2; `f3.o.0`: the answer of a poll; `flow.e2`: the third arrow of the flowchart).
 */
export interface CaseClaim {
  claim: Claim;
  label: string;
  /** What the claim is checked against: its slide's id, "flow", or "cover" for the plan's SAY line. */
  group: string;
  /** The pages it cites that exist. */
  refs: Ref[];
  /** Whether a fix can be written into the slide: a plain line, not a key, a table row, a finding or an arrow. */
  writable: boolean;
}

type Line = { path: string; text: string; label: string; writable: boolean };
type Block = Extract<CaseSlide, { kind: 'concept' }>['body'][number];
const LETTERS = 'ABCDEFGH';

function blockLines(b: Block, at: string, add: (path: string, text: string, label: string, writable?: boolean) => void): void {
  switch (b.block) {
    case 'table':
      if (b.caption) add(`${at}.caption`, b.caption, 'table caption');
      return b.rows.forEach((row, r) => add(`${at}.rows.${r}`, row.map((c, j) => (b.head[j] ? `${b.head[j]}: ${c}` : c)).join('; '), `table row ${r + 1}`, false));
    case 'list':
    case 'search':
      if (b.block === 'search') add(`${at}.heading`, b.heading, 'heading');
      b.items.forEach((t, k) => add(`${at}.items.${k}`, t, `item ${k + 1}`));
      if (b.block === 'search') add(`${at}.text`, b.text, 'note');
      return;
    case 'note':
    case 'srcline':
      return add(`${at}.text`, b.text, 'note');
    case 'cards':
      return b.cards.forEach((c, k) => add(`${at}.cards.${k}.text`, `${c.heading}: ${c.text}`, `card ${k + 1}`, false));
    case 'two':
      return blockLines(b.right, `${at}.right`, add);
  }
}

/** The studied lines of a slide: what a student reads to learn from it, and what the presenter says. Distractors are not claims. */
function slideLines(s: CaseSlide): Line[] {
  const about = 'q' in s ? `question “${plain(s.q)}”` : `slide “${plain(s.title)}”`;
  const out: Line[] = [];
  const add = (path: string, text: string, label: string, writable = true) => out.push({ path, text: `${plain(text)} (${about})`, label, writable });
  add('say', s.say, 'SAY line');
  if ('why' in s) s.why.forEach((t, k) => add(`why.${k}`, t, `explanation ${k + 1}`));
  switch (s.kind) {
    case 'concept':
    case 'end':
      s.body.forEach((b, i) => blockLines(b, `body.${i}`, add));
      break;
    case 'poll':
    case 'flowpoll':
      if (s.o[s.a] !== undefined) {
        const opts = s.o.map((o, i) => `${LETTERS[i]}. ${plain(o)}`).join('; ');
        out.push({ path: `o.${s.a}`, text: `Question: ${plain(s.q)} Options: ${opts}. Answer: ${LETTERS[s.a]}. ${plain(s.o[s.a]!)}`, label: 'answer', writable: false });
      }
      break;
    case 'tap':
      [...s.text.matchAll(/\[\[\+(.+?)\]\]/g)].forEach((m, k) => add(`finding.${k}`, `“${m[1]}” is one of the case's symptoms or signs`, `finding ${k + 1}`, false));
      break;
    case 'flowtap':
      s.chips.forEach((c, k) => c.ok && add(`chips.${k}`, `${s.q}: ${c.t}`, `chip ${k + 1}`, false));
      break;
    case 'trace':
      s.traces.forEach((t, k) => {
        add(`traces.${k}.line`, t.line, `trace ${k + 1}`);
        out.push({ path: `traces.${k}.note`, text: `${plain(t.note)} (${plain(t.t)}, ${about})`, label: `trace ${k + 1} note`, writable: true });
      });
      break;
  }
  return out;
}

/** Every checkable statement of the case: the flowchart's arrows, then each slide's studied lines, each citing the pages its slide cites. */
export function caseClaims(job: CaseJob): CaseClaim[] {
  const out: CaseClaim[] = [];
  const push = (group: string, cites: Ref[], line: Line, label: string) => {
    const refs = validRefs(job, cites);
    out.push({ claim: { id: `${group}.${line.path}`, text: line.text, citations: refs.map((r) => ({ locator: lookup(job, r)!.locator })), outsideKnowledge: false }, label, group, refs, writable: line.writable });
  };
  if (job.plan) {
    const pages = [{ source: 'case', page: 1 }, ...job.plan.flow, ...job.plan.slides.flatMap((s) => s.pages)];
    push('cover', pages, { path: 'say', text: `${plain(job.plan.cover.say)} (slide “${plain(job.plan.title)}”)`, label: 'SAY line', writable: true }, 'Cover slide, SAY line');
  }
  if (job.flow) {
    const { nodes, edges } = job.flow.flow;
    const box = (name: string) => `${nodes[name]!.t}${nodes[name]!.sub ? ` (${nodes[name]!.sub})` : ''}`;
    edges.forEach(([from, to], k) => {
      if (Object.hasOwn(nodes, from) && Object.hasOwn(nodes, to)) {
        push('flow', job.flow!.cites, { path: `e${k}`, text: `${box(from)} → ${box(to)} (mechanism flowchart of “${job.plan!.title}”)`, label: 'arrow', writable: false }, `Flowchart arrow ${k + 1}`);
      }
    });
  }
  for (const { slide, cites } of job.slides.flatMap((e) => (e ? [e] : []))) {
    for (const line of slideLines(slide)) push(slide.id, cites, line, `Slide ${slide.id}, ${line.label}`);
  }
  return out;
}

/**
 * The fact-check Stage: each slide's Claims go to the verifier with only the pages that slide cites (ADR 0004), so a
 * Claim with no cited page that exists is never sent; the rule Flag of its slide says why. A retry sends only the Claims
 * that have no Verdict yet. The Flags are the rules the writers still broke, then the verifier's.
 */
export async function factcheckCase(job: CaseJob, deps: CaseDeps): Promise<CaseJob> {
  const claims = caseClaims(job);
  const byId = new Map(claims.map((c) => [c.claim.id, c]));
  // The units a Claim's text came from: the plan writes the cover and names the flowchart in each arrow; each slide is
  // written from the plan and the flowchart. A plan older code saved may name a slide "cover", whose Claims share the
  // cover's group, so that group then lists the slide's units.
  const unitsOf = (group: string) => (group === 'cover' && !job.plan?.slides.some((s) => s.id === 'cover') ? ['plan'] : group === 'flow' ? ['plan', 'flow'] : ['plan', 'flow', group]);
  const writers = fallbackWriters(job.log);
  const kept = job.verdicts.filter((v) => byId.has(v.claimId) && stillStands(v, writers(unitsOf(byId.get(v.claimId)!.group))));
  const todo = claims.filter((c) => c.refs.length && !kept.some((v) => v.claimId === c.claim.id));
  const groups: ClaimGroup[] = [];
  for (const group of new Set(todo.map((c) => c.group))) {
    const mine = todo.filter((c) => c.group === group);
    groups.push({ claims: mine.map((c) => c.claim), pages: await evidence(job, mine[0]!.refs, deps.image) });
  }
  const fresh: CheckedVerdict[] = [];
  const paid: Answer<unknown>[] = [];
  const checked = (): CaseJob => ({ ...job, verdicts: [...kept, ...fresh], log: [...job.log, ...logAnswers('factcheck', paid, deps.now?.() ?? new Date())] });
  await verifyClaims(deps.gateway, { groups, outside: [], rules: 'case', avoid: (claim) => writers(unitsOf(byId.get(claim.id)!.group)) }, async (done, total, finished) => {
    fresh.push(...finished.verdicts);
    if (finished.answer) paid.push(finished.answer);
    deps.progress?.(`Checking claims: part ${done} of ${total}`, done / total);
    await deps.save(checked());
  });
  const rules = job.issues.map((issue, n): Flag => ({
    id: `flag-rule-${issue.slide}-${n + 1}`,
    origin: 'rule',
    severity: issue.severity,
    kind: issue.severity === 'high' ? 'unsupported' : 'layout',
    message: `${issue.slide === 'flow' ? 'The flowchart' : `Slide ${issue.slide}`}: ${issue.message}`,
  }));
  const flags = [
    ...rules,
    ...[...kept, ...fresh].flatMap((v): Flag[] => {
      const c = byId.get(v.claimId)!;
      const flag = verdictFlag(v, c.claim, c.label);
      if (!flag || c.writable || !flag.suggestion) return flag ? [flag] : [];
      const { suggestion, ...rest } = flag;
      return [{ ...rest, message: `${rest.message} Suggested wording: ${suggestion}` }];
    }),
  ];
  return { ...checked(), flags };
}

// A fix that repeats the context a claim carries in its closing parenthesis is trimmed back.
const CONTEXT = /\s*\([^()]*\b(?:question|slide) ["“'‘][\s\S]*$/;
const MARKS = [['{{', '}}'], ['<b>', '</b>'], ['<i>', '</i>'], ['<sub>', '</sub>'], ['<sup>', '</sup>'], ['<code>', '</code>']] as const;

/** The raw text a writable Claim id points at, with its marks intact, for the Review screen's Edit box. */
export function caseRawText(job: CaseJob, claimId: string): string | undefined {
  const [id = '', ...path] = claimId.split('.');
  if (!caseClaims(job).find((c) => c.claim.id === claimId)?.writable) return undefined;
  if (id === 'cover') return job.plan?.cover.say;
  const slide = job.slides.find((e) => e?.slide.id === id)?.slide as Record<string, unknown> | undefined;
  const value = path.reduce<unknown>((node, key) => (node && typeof node === 'object' ? (node as Record<string, unknown>)[key] : undefined), slide);
  return typeof value === 'string' ? value : undefined;
}

/** Writes text where a Claim id points, in a plain line; the old line's marks come back wherever their words survive. Nothing changes for a Claim a fix cannot be written into. */
function writeCaseClaim(job: CaseJob, claimId: string, text: string): CaseJob {
  const [id = '', ...path] = claimId.split('.');
  const claim = caseClaims(job).find((c) => c.claim.id === claimId);
  const fix = text.replace(CONTEXT, '').trim();
  if (!claim?.writable || !fix) return job;
  const restore = (from: string) => MARKS.reduce((t, [open, close]) => keepMarks(from, t, open, close), fix);
  if (id === 'cover' && job.plan) return { ...job, plan: { ...job.plan, cover: { ...job.plan.cover, say: restore(job.plan.cover.say) } } };
  const at = job.slides.findIndex((e) => e?.slide.id === id);
  const raw = job.slides[at]?.slide;
  const slide = raw ? (JSON.parse(JSON.stringify(raw)) as Record<string, unknown>) : undefined;
  if (!slide) return job;
  const holder = path.slice(0, -1).reduce<Record<string, unknown>>((node, key) => node[key] as Record<string, unknown>, slide);
  const last = path.at(-1)!;
  holder[last] = restore(String(holder[last]));
  return { ...job, slides: job.slides.map((e, k) => (k === at ? { ...e!, slide: slide as CaseSlide } : e)) };
}

/** Records a Review and writes an approved fix or an edit into the slide the Claim sits in; a rejection changes nothing in the case. */
export function applyCaseReview(job: CaseJob, review: Review): CaseJob {
  const flag = job.flags.find((f) => f.id === review.flagId);
  if (!flag) throw new Error(`No Flag ${review.flagId} on this case.`);
  const next = { ...job, reviews: [...job.reviews.filter((r) => r.flagId !== review.flagId), review] };
  const text = reviewedText(flag, review);
  return text && flag.claimId ? writeCaseClaim(next, flag.claimId, text) : next;
}
