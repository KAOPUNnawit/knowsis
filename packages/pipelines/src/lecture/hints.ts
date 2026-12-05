import type { HandoutJob } from '../handout/job.ts';

/**
 * At most this many terms ride on each transcribe request. A handout has about 100 to 150 distinct marks; 100 terms of up
 * to five words is about 400 tokens, against roughly 29,000 for a 15-minute window of audio, so the hints stay under 2%
 * of the request. A longer handout keeps its earliest terms, which are the lecture's first topics.
 */
export const MAX_HINTS = 100;

const MARK = /\[\[(.+?)\]\]/g;

/**
 * A Handout Job's key terms for the transcriber: the `[[term]]` tape-target marks in its bullets, with the enzyme and
 * process markup removed, each once (the first spelling wins), in page order and then the Summary pages.
 */
export function handoutTerms(job: Pick<HandoutJob, 'pages' | 'summaries'>): string[] {
  const bullets = [...job.pages.flatMap((p) => p?.sections ?? []), ...job.summaries.flatMap((p) => p.sections)].flatMap((s) => s.bullets);
  const terms = new Map<string, string>();
  for (const b of bullets) {
    for (const mark of `${b.text} ${b.contrast ?? ''}`.matchAll(MARK)) {
      const term = mark[1]!.replace(/[⟨⟩{}]/g, '').replace(/\s+/g, ' ').trim();
      // A mark with no letter in it ("↑", "5"), or with math or a bracket left in it, has no plain spelling to teach the transcriber.
      if (/\p{L}/u.test(term) && !/[\\[\]]/.test(term) && !terms.has(term.toLowerCase())) terms.set(term.toLowerCase(), term);
    }
  }
  return [...terms.values()].slice(0, MAX_HINTS);
}
