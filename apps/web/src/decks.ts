import { type DeckPdfKind, renderDeck, renderDeckPdf } from '@synapse/engines';
import { type DeckJob, deckDoc } from '@synapse/pipelines';
import { fileUrl } from './jobs.ts';

/** The deck's data with its slides as this browser's stored page images. */
async function deckData(job: DeckJob) {
  const urls = new Map<string, string>();
  for (const [i, section] of (job.plan?.sections ?? []).entries()) {
    for (const figure of (job.cards[i] ?? []).flatMap((c) => c.figures)) {
      const url = await fileUrl(`full:${job.id}:${section.source}:${figure.page}`);
      if (url) urls.set(`${section.source}:${figure.page}`, url);
    }
  }
  return deckDoc(job, (s, p) => urls.get(`${s}:${p}`) ?? `img/${s}-${p}.jpg`);
}

/** A deck as a page address to open or frame; its slides are this browser's stored page images. */
export async function deckUrl(job: DeckJob, view: 'student' | 'tutor'): Promise<string> {
  return URL.createObjectURL(new Blob([renderDeck(await deckData(job), view)], { type: 'text/html' }));
}

/** A printable PDF of the deck as page source for a frame; the cover has no QR blocks until the deck is published. */
export async function deckPdfHtml(job: DeckJob, kind: DeckPdfKind): Promise<string> {
  return renderDeckPdf(await deckData(job), kind);
}
