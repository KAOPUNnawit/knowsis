import { renderDeck } from '@synapse/engines';
import { type DeckJob, deckDoc } from '@synapse/pipelines';
import { fileUrl } from './jobs.ts';

/** A deck as a page address to open or frame; its slides are this browser's stored page images. */
export async function deckUrl(job: DeckJob, view: 'student' | 'tutor'): Promise<string> {
  const urls = new Map<string, string>();
  for (const [i, section] of (job.plan?.sections ?? []).entries()) {
    for (const figure of (job.cards[i] ?? []).flatMap((c) => c.figures)) {
      const url = await fileUrl(`full:${job.id}:${section.source}:${figure.page}`);
      if (url) urls.set(`${section.source}:${figure.page}`, url);
    }
  }
  const html = renderDeck(deckDoc(job, (s, p) => urls.get(`${s}:${p}`) ?? `img/${s}-${p}.jpg`), view);
  return URL.createObjectURL(new Blob([html], { type: 'text/html' }));
}
