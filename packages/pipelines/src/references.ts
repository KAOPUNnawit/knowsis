import type { CaseJob } from './case/schema.ts';
import type { DeckJob } from './deck/schema.ts';
import type { HandoutJob } from './handout/schema.ts';
import type { LectureJob } from './lecture/schema.ts';
import type { SpotJob } from './spot/schema.ts';

/**
 * Where a Job first names something it does not hold, as a path such as `spots.0.topic`, or undefined when every such
 * reference resolves: a handout's spot station on a topic its plan lacks, a deck section's file, and the handout a spot
 * station shows. The handout, the deck pages, the spot test's print and the fact-checks read these without asking. The
 * Stages write each one from what the Job holds, so a Job the Studio made has none that fails (#369).
 */
export function unresolved(job: HandoutJob | DeckJob | SpotJob | CaseJob | LectureJob): string | undefined {
  const held = (source: string) => 'sources' in job && job.sources.some((s) => s.id === source);
  const refs: Array<[path: string, resolves: boolean]> =
    job.kind === 'handout'
      ? job.spots.map((s, i) => [`spots.${i}.topic`, s.topic <= (job.plan?.topics.length ?? 0)])
      : job.kind === 'deck'
        ? (job.plan?.sections ?? []).map((s, i) => [`plan.sections.${i}.source`, held(s.source)])
        : job.kind === 'spot'
          ? job.written.flatMap((w, i) => (w?.lecture ?? []).map((ref, k): [string, boolean] => [`written.${i}.lecture.${k}.source`, held(ref.source)]))
          : [];
  return refs.find(([, resolves]) => !resolves)?.[0];
}
