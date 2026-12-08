import type { Claim, Flag, Locator, SpecialtyProfile } from '@knowsis/core';
import type { Issue } from './job.ts';
import { bareAnswer, type CheckItem, type SummaryPage, type TopicPage } from './pages.ts';
import type { PoolItem } from './papers.ts';
import type { PlacedHook } from './hooks.ts';
import type { TopicPlan } from './plan.ts';

/** A Claim with where it sits on the handout, so a Flag can point at it and a Review can change it. */
export interface HandoutClaim {
  claim: Claim;
  label: string;
  kind: 'bullet' | 'aid' | 'answer' | 'hook' | 'summary';
  /** 1-based topic or summary page number. */
  topic?: number;
  summary?: number;
  /** Text evidence when the Claim cites a drama-list row instead of lecture pages. */
  evidence?: string;
  /** What the Review tells the reviewer before they decide on a Flag of this Claim. */
  note?: string;
}

const OFFICIAL_KEY = 'This answer follows the official key. A fix that changes it moves the handout away from the key, so approve one only when the key itself is wrong; the page then says what the key says.';

export const plainText = (text: string) => text.replace(/\[\[|\]\]/g, '');

const pageCites = (sourceId: string, pages: number[]) =>
  [...new Set(pages)].map((page) => ({ locator: { kind: 'page', sourceId, page } satisfies Locator }));

const questionText = (item: CheckItem) => {
  const options = item.options?.map((o, k) => `${'ABCDEFGH'[k]}. ${o}`).join('; ');
  return `Question: ${item.stem}${options ? ` Options: ${options}.` : ''} Answer: ${item.answer}. ${item.explanation}`;
};

const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);

/** Every checkable statement of a written handout, each with a stable id that encodes its place. */
export function handoutClaims(input: {
  sourceId: string;
  plan: TopicPlan;
  pages: Array<TopicPage | null>;
  summaries: SummaryPage[];
  pool: PoolItem[];
  hooks: PlacedHook[];
  profile: SpecialtyProfile;
}): HandoutClaim[] {
  const { boardNote, exam, hooks: hookSource } = input.profile;
  const out: HandoutClaim[] = [];
  input.plan.topics.forEach((topic, t) => {
    const page = input.pages[t];
    if (!page) return;
    const n = t + 1;
    page.sections.forEach((section, s) =>
      section.bullets.forEach((bullet, b) => {
        const text = plainText(bullet.contrast ? `${bullet.text} ${bullet.contrast}` : bullet.text);
        out.push({
          claim: { id: `t${n}.s${s + 1}.b${b + 1}`, text, citations: pageCites(input.sourceId, bullet.pages), outsideKnowledge: false },
          label: `Topic ${n}, “${section.heading}”`,
          kind: 'bullet',
          topic: n,
        });
      }),
    );
    for (const [key, line, name] of [['m', page.mnemonic, 'mnemonic'], ['x', page.lookalike, 'lookalike'], ['u', page.usmle, `${boardNote} line`]] as const) {
      if (line) out.push({ claim: { id: `t${n}.${key}`, text: plainText(line), citations: [], outsideKnowledge: true }, label: `Topic ${n}, ${name}`, kind: 'aid', topic: n });
    }
    for (const item of input.pool.filter((p) => p.topic === n)) {
      const key = page.acKey.find((k) => k.id === item.id);
      if (!key || key.basis === 'uncertain') continue;
      const options = item.options?.map((o, i) => `${'ABCDEFGH'[i]}. ${o}`).join('; ');
      const text = `Question: ${item.stem}${options ? ` Options: ${options}.` : ''} Answer: ${key.answer}. ${key.explanation}`;
      const outside = key.basis === 'textbook';
      out.push({
        claim: { id: `t${n}.ac.${item.id}`, text, citations: outside ? [] : pageCites(input.sourceId, range(topic.from, topic.to)), outsideKnowledge: outside },
        label: `Topic ${n}, ${exam.label} item (${item.years.join(' · ')})`,
        kind: 'answer',
        topic: n,
        ...(item.keyAnswer && bareAnswer(key.answer) === bareAnswer(item.keyAnswer) ? { note: OFFICIAL_KEY } : {}),
      });
    }
    page.checks.forEach((item, i) => {
      out.push({
        claim: {
          id: `t${n}.check.${i + 1}`,
          text: questionText(item),
          citations: pageCites(input.sourceId, item.pages),
          outsideKnowledge: false,
        },
        label: `Topic ${n}, Check item ${i + 1}`,
        kind: 'answer',
        topic: n,
      });
    });
    const hook = input.hooks.find((h) => h.topic === n);
    if (hook) {
      out.push({
        claim: { id: `t${n}.hook`, text: hook.summary, citations: [{ locator: { kind: 'item', sourceId: 'dramas', itemId: hook.row.id } }], outsideKnowledge: false },
        label: `Topic ${n}, ${hookSource?.heading ?? 'Hook'} (${hook.row.id})`,
        kind: 'hook',
        topic: n,
        evidence: `Drama list row ${hook.row.id} “${hook.row.title}”. Topic: ${hook.row.topic}. Case: ${hook.row.case}. Summary: ${hook.row.summary}`,
      });
    }
  });
  input.summaries.forEach((summary, p) => {
    summary.sections.forEach((section, s) =>
      section.bullets.forEach((bullet, b) => {
        out.push({
          claim: {
            id: `sum${p + 1}.s${s + 1}.b${b + 1}`,
            text: plainText(bullet.contrast ? `${bullet.text} ${bullet.contrast}` : bullet.text),
            citations: pageCites(input.sourceId, bullet.pages),
            outsideKnowledge: false,
          },
          label: `Summary, “${section.heading}”`,
          kind: 'summary',
          summary: p + 1,
        });
      }),
    );
    summary.quiz.forEach((item, i) =>
      out.push({
        claim: { id: `sum${p + 1}.quiz${i + 1}`, text: questionText(item), citations: pageCites(input.sourceId, item.pages), outsideKnowledge: false },
        label: `Summary, quiz item ${i + 1}`,
        kind: 'summary',
        summary: p + 1,
      }),
    );
  });
  return out;
}

/** Rule checks that still failed after the writer's repairs become Flags for the person. */
export function issueFlag(issue: Issue, index: number): Flag {
  const citation = issue.message.includes('cites PDF page');
  const dose = issue.message.includes('dose');
  return {
    id: `flag-rule-${issue.stage}-${index + 1}`,
    origin: 'rule',
    severity: dose ? 'high' : citation ? 'medium' : issue.stage === 'build' ? 'low' : 'medium',
    kind: dose ? 'uncertain' : citation ? 'unsupported' : 'layout',
    message: `${issue.topic ? `Topic ${issue.topic}: ` : ''}${issue.message}`,
  };
}
