import type { PoolItem } from '../handout/papers.ts';
import type { DeckJob } from './job.ts';
import type { DeckAnswer } from './questions.ts';

/** Every concept card in deck order with its section's index: item.topic in the pool is a card's place in this list, from 1. */
export const allCards = (job: DeckJob) => job.cards.flatMap((cards, section) => (cards ?? []).map((card) => ({ card, section })));

export interface SectionQuestion { id: string; card: string; item: PoolItem; answer: DeckAnswer | undefined }

/** The past-paper items of one section in deck order, each with the id the deck shows it under (R1, R2 and on). */
export function sectionQuestions(job: DeckJob, section: number): SectionQuestion[] {
  const sectionId = job.plan?.sections[section]?.id;
  if (!sectionId) return [];
  const ordered = allCards(job);
  let k = 0;
  return (job.cards[section] ?? []).flatMap((card) => {
    const number = ordered.findIndex((x) => x.card.id === card.id) + 1;
    return job.pool
      .filter((item) => item.topic === number)
      .map((item) => ({ id: `${sectionId}${++k}`, card: card.id, item, answer: job.answers[section]?.find((a) => a.id === item.id) }));
  });
}
