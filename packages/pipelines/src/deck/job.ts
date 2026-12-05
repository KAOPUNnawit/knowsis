import type { Gateway } from '@synapse/ai';
import { JobEvent } from '@synapse/core';
import type { DeckDoc, DeckFigure } from '@synapse/engines';
import { z } from 'zod';
import { logAnswers } from '../handout/job.ts';
import { LectureSource } from '../handout/source.ts';
import { ConceptCards, writeCards } from './cards.ts';
import { SectionPlan, planSections } from './plan.ts';

/** The deck builder's Stages so far, in order: the section plan, then each section's concept cards. */
export const DECK_STAGES = ['plan', 'cards'] as const;
export type DeckStage = (typeof DECK_STAGES)[number];

const Card = ConceptCards.shape.cards.element.extend({ id: z.string().min(1) });
export const DeckIssue = z.object({ stage: z.enum(DECK_STAGES), section: z.string().optional(), message: z.string().min(1) });

export const DeckJob = z.object({
  id: z.string().min(1),
  kind: z.literal('deck'),
  createdAt: z.iso.datetime(),
  /** The deck prompt's inputs: course or block, and the branding line. */
  course: z.string().min(1),
  brand: z.string().min(1),
  sources: z.array(LectureSource).min(1),
  done: z.array(z.enum(DECK_STAGES)),
  plan: SectionPlan.optional(),
  /** One entry per planned section; null until its cards are written, so a reload resumes mid-Stage. */
  cards: z.array(z.array(Card).nullable()).default([]),
  issues: z.array(DeckIssue).default([]),
  log: z.array(JobEvent).default([]),
});
export type DeckJob = z.infer<typeof DeckJob>;

export interface DeckDeps {
  gateway: Gateway;
  pdf: (sourceId: string) => Promise<Uint8Array>;
  /** A page as JPEG: 'view' (1024 px) for planning, 'full' (1600 px) for writing cards. */
  image: (sourceId: string, page: number, size?: 'view' | 'full') => Promise<Uint8Array>;
  save: (job: DeckJob) => Promise<void>;
  progress?: (text: string, fraction: number) => void;
  now?: () => Date;
}

export function newDeckJob(id: string, sources: LectureSource[], input: { course: string; brand: string; now?: Date }): DeckJob {
  return DeckJob.parse({ id, kind: 'deck', createdAt: (input.now ?? new Date()).toISOString(), course: input.course, brand: input.brand, sources, done: [] });
}

type Runner = (job: DeckJob, deps: DeckDeps) => Promise<DeckJob>;
const clock = (deps: DeckDeps) => deps.now?.() ?? new Date();
const issuesFor = (job: DeckJob, stage: DeckStage, section: string | undefined, messages: string[]) => [
  ...job.issues.filter((i) => !(i.stage === stage && i.section === section)),
  ...messages.map((message) => ({ stage, ...(section ? { section } : {}), message })),
];

const RUNNERS: Record<DeckStage, Runner> = {
  async plan(job, deps) {
    const { plan, problems, answers } = await planSections(deps.gateway, { sources: job.sources, pdf: deps.pdf, image: (s, p) => deps.image(s, p, 'view') });
    const next = { ...job, plan, cards: plan.sections.map(() => null), log: [...job.log, ...logAnswers('plan', answers, clock(deps)).map((e) => ({ ...e, stage: 'plan' }))] };
    return { ...next, issues: issuesFor(next, 'plan', undefined, problems) };
  },
  async cards(job, deps) {
    if (!job.plan) throw new Error('Concept cards need the section plan.');
    let current = job;
    for (const [i, section] of job.plan.sections.entries()) {
      if (current.cards[i]) continue;
      deps.progress?.(`Writing the cards of section ${section.id}, ${i + 1} of ${job.plan.sections.length}`, i / job.plan.sections.length);
      const source = job.sources.find((s) => s.id === section.source)!;
      const { cards, problems, answers } = await writeCards(deps.gateway, { section, source, image: (p) => deps.image(source.id, p, 'full') });
      const all = [...current.cards];
      all[i] = cards;
      current = {
        ...current,
        cards: all,
        issues: issuesFor(current, 'cards', section.id, problems),
        log: [...current.log, ...logAnswers('pages', answers, clock(deps)).map((e) => ({ ...e, stage: 'cards' }))],
      };
      await deps.save(current);
    }
    return current;
  },
};

export const nextDeckStage = (job: DeckJob) => DECK_STAGES.find((s) => !job.done.includes(s));

/** Runs the remaining Stages in order and saves after each one; stops after `until` when given. */
export async function runDeck(job: DeckJob, deps: DeckDeps, until?: DeckStage): Promise<DeckJob> {
  let current = job;
  for (let stage = nextDeckStage(current); stage; stage = nextDeckStage(current)) {
    current = await RUNNERS[stage](current, deps);
    current = { ...current, done: [...current.done, stage] };
    await deps.save(current);
    if (stage === until) break;
  }
  return current;
}

/**
 * The deck Engine's document for a Job: each written section with its concept cards, every figure the whole page it
 * names, captioned with its file and page. `image` gives the address of a page image in the browser or the published site.
 */
export function deckDoc(job: DeckJob, image: (sourceId: string, page: number) => string): DeckDoc {
  const plan = job.plan;
  const sections = (plan?.sections ?? []).flatMap((section, i) => {
    const cards = job.cards[i];
    if (!cards) return [];
    const source = job.sources.find((s) => s.id === section.source)!;
    const figure = (f: { page: number; caption: string }): DeckFigure => {
      const landscape = source.pages[f.page - 1]?.landscape ?? true;
      return { src: image(source.id, f.page), width: 1600, height: landscape ? 900 : 2263, caption: f.caption, source: `${source.name}, p.${f.page}` };
    };
    return [{
      id: section.id,
      short: section.short,
      title: section.title,
      kind: section.kind,
      blurb: section.blurb,
      items: cards.map((c) => ({ t: 'c' as const, id: c.id, title: c.title, src: source.name, figures: c.figures.map(figure), lines: c.lines })),
    }];
  });
  return {
    key: `deck-${job.id}`.replace(/[^a-z0-9-]/gi, '-'),
    brand: job.brand,
    course: job.course,
    title: job.course,
    subtitle: `${job.course} · ${sections.length} topic${sections.length === 1 ? '' : 's'}`,
    sections,
  };
}
