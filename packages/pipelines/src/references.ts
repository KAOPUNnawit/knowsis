import type { CaseJob } from './case/schema.ts';
import type { DeckJob } from './deck/schema.ts';
import type { HandoutJob } from './handout/schema.ts';
import type { LectureJob } from './lecture/schema.ts';
import type { SpotJob } from './spot/schema.ts';

/**
 * Where a Job first names something it does not hold, as a path such as `spots.0.topic`, or undefined when every such
 * reference resolves: a handout topic's pages in its lecture, its spot station's topic in the plan and each station
 * question's answer, a deck section's file, and the handout a spot station shows. The handout, the deck pages, the spot
 * test's print and the fact-checks read these without asking. The Stages write each one from what the Job holds, so a
 * Job the Studio made has none that fails (#369).
 */
export function unresolved(job: HandoutJob | DeckJob | SpotJob | CaseJob | LectureJob): string | undefined {
  // One look-up table, so the time grows with the Job and not with files times references: an import runs this on the page's thread.
  const ids = new Set('sources' in job ? job.sources.map((s) => s.id) : []);
  const refs: Array<[path: string, resolves: boolean]> =
    job.kind === 'handout'
      ? [
          ...(job.plan?.topics ?? []).map((t, i): [string, boolean] => [`plan.topics.${i}.to`, t.from >= 1 && t.from <= t.to && t.to <= job.source.pageCount]),
          ...job.spots.map((s, i): [string, boolean] => [`spots.${i}.topic`, s.topic <= (job.plan?.topics.length ?? 0)]),
          ...job.spots.flatMap((s, i) => s.items.map((item, k): [string, boolean] => [`spots.${i}.items.${k}.answer`, Boolean(item.answer)])),
        ]
      : job.kind === 'deck'
        ? (job.plan?.sections ?? []).map((s, i) => [`plan.sections.${i}.source`, ids.has(s.source)])
        : job.kind === 'spot'
          ? job.written.flatMap((w, i) => (w?.lecture ?? []).map((ref, k): [string, boolean] => [`written.${i}.lecture.${k}.source`, ids.has(ref.source)]))
          : [];
  return refs.find(([, resolves]) => !resolves)?.[0];
}
