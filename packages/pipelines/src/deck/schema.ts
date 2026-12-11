import { Flag, JobEvent, Review } from '@knowsis/core';
import { CheckedVerdict, standInFlagsHigh } from '@knowsis/factcheck';
import { z } from 'zod';
import { PaperFile, PaperReport, PoolItem } from '../handout/papers.ts';
import { WebUrl } from '../handout/schema.ts';
import { LectureSource } from '../handout/source.ts';
import { stoppedField } from '../halt.ts';
import { spentField } from '../spent.ts';
import { ConceptCards } from './cards.ts';
import { DeckFlow } from './flow.ts';
import { SectionPlan } from './plan.ts';
import { SectionLayers, VideoPlan } from './layers.ts';
import { DeckAnswer } from './questions.ts';

// A deck Job as it is saved, apart from the Stage code in job.ts: a list of Jobs reads it without loading the runners
// or the Engines (#361).

/** The deck builder's Stages, in order: section plan, concept cards, past-paper pool, answers, Thai and tutor layers, then the blind fact-check. */
export const DECK_STAGES = ['plan', 'cards', 'papers', 'answers', 'layers', 'factcheck'] as const;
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
  /** Milliseconds of work per Stage, added up across turns; waiting for a person is not in it. A Job saved before this has none. */
  spent: spentField(DECK_STAGES),
  stopped: stoppedField,
  plan: SectionPlan.optional(),
  /** One entry per planned section; null until its cards are written, so a reload resumes mid-Stage. */
  cards: z.array(z.array(Card).nullable()).default([]),
  /** Optional interactive flowcharts for decision procedures taught in the deck's slides (ADR 0003). */
  flows: z.array(DeckFlow).optional(),
  /** Past papers and keys the tutor uploaded; the pool's items name the card they test by its number in deck order. */
  papers: z.array(PaperFile).default([]),
  pool: z.array(PoolItem).default([]),
  paperReport: PaperReport.optional(),
  /** One entry per section: the answer line of each of its items, null until answered. */
  answers: z.array(z.array(DeckAnswer).nullable()).default([]),
  /** One entry per section: its Thai and tutor-only layers, null until written; then the deck's recording plan. */
  layers: z.array(SectionLayers.nullable()).default([]),
  videoPlan: VideoPlan.optional(),
  /** The fact-check's Verdicts, the Flags they and the rule checks raised, and the tutor's decision on each. */
  verdicts: z.array(CheckedVerdict).default([]),
  flags: z.array(Flag).default([]),
  reviews: z.array(Review).default([]),
  issues: z.array(DeckIssue).default([]),
  log: z.array(JobEvent).default([]),
  /** Where the deck's site went live (its own address, with a trailing slash): the start card's QR codes. A ZIP from someone else can say anything, so an address that is not a web link is dropped, not the Job. */
  published: z.object({ url: WebUrl, at: z.iso.datetime() }).optional().catch(undefined),
}).overwrite(standInFlagsHigh);
export type DeckJob = z.infer<typeof DeckJob>;
