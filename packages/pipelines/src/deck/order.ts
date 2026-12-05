import type { PoolItem } from '../handout/papers.ts';
import type { DeckJob } from './job.ts';
import type { DeckAnswer } from './questions.ts';

/** Every concept card in deck order with its section's index: item.topic in the pool is a card's place in this list, from 1. */
export const allCards = (job: DeckJob) => job.cards.flatMap((cards, section) => (cards ?? []).map((card) => ({ card, section })));

/** A past-paper item of a section: the id the deck shows it under (R1, R2 and on) and the place of the card it follows. */
export interface SectionQuestion { id: string; card: number; item: PoolItem; answer: DeckAnswer | undefined }

/** The past-paper items of one section in deck order. Cards count by place, so two cards that share an id stay apart. */
export function sectionQuestions(job: DeckJob, section: number): SectionQuestion[] {
  const sectionId = job.plan?.sections[section]?.id;
  if (!sectionId) return [];
  const before = job.cards.slice(0, section).reduce((n, cards) => n + (cards?.length ?? 0), 0);
  let k = 0;
  return (job.cards[section] ?? []).flatMap((_, card) =>
    job.pool
      .filter((item) => item.topic === before + card + 1)
      .map((item) => ({ id: `${sectionId}${++k}`, card, item, answer: job.answers[section]?.find((a) => a.id === item.id) })),
  );
}
