import type { Gateway } from '@knowsis/ai';
import { Flag, JobEvent, Review } from '@knowsis/core';
import { CheckedVerdict, standInFlagsHigh } from '@knowsis/factcheck';
import type { SpotTestDoc } from '@knowsis/engines';
import { z } from 'zod';
import { logAnswers } from '../handout/job.ts';
import { LectureSource } from '../handout/source.ts';
import { spentField, timeStage } from '../spent.ts';
import { SpotStation } from './station.ts';
import { factcheckSpot, keyNote, spotFlags } from './factcheck.ts';
import { type PageRef, WrittenStation, writeStation } from './write.ts';

/** The spot-test Pipeline's Stages, in order: each station's answer page, then the blind fact-check. */
export const SPOT_STAGES = ['write', 'factcheck'] as const;
export type SpotStage = (typeof SPOT_STAGES)[number];

/** A rule a station still breaks, or why it is left out. `station` is its number in the key. */
export const SpotIssue = z.object({ station: z.number().int().positive(), message: z.string().min(1) });

export const SpotJob = z.object({
  id: z.string().min(1),
  kind: z.literal('spot'),
  createdAt: z.iso.datetime(),
  /** "Mock spot 82", and the course the footer names. */
  title: z.string().min(1),
  course: z.string().min(1),
  /** The table of specification's chapters, which each station goes under. */
  chapters: z.array(z.string().min(1)).min(1),
  /** The key's stations in its order. `number` is the place in the key, which counts a page that could not be read. */
  stations: z.array(SpotStation.extend({ number: z.number().int().positive() })).min(1),
  /** The lecture handouts. */
  sources: z.array(LectureSource),
  done: z.array(z.enum(SPOT_STAGES)),
  /** Milliseconds of work per Stage, added up across turns; waiting for a person is not in it. A Job saved before this has none. */
  spent: spentField(SPOT_STAGES),
  /** One entry per station; null until written, so a reload resumes mid-Stage. */
  written: z.array(WrittenStation.nullable()),
  verdicts: z.array(CheckedVerdict).default([]),
  flags: z.array(Flag).default([]),
  reviews: z.array(Review).default([]),
  issues: z.array(SpotIssue).default([]),
  log: z.array(JobEvent).default([]),
}).overwrite(standInFlagsHigh);
export type SpotJob = z.infer<typeof SpotJob>;

export interface SpotDeps {
  gateway: Gateway;
  /** A station's picture from the key, by its page. */
  photo: (page: number) => Promise<Uint8Array>;
  image: (sourceId: string, page: number) => Promise<Uint8Array>;
  save: (job: SpotJob) => Promise<void>;
  progress?: (text: string, fraction: number) => void;
  now?: () => Date;
}

/**
 * A Job for a read key: stations are numbered by their place in the key. A station whose key marks no single answer to
 * one of its questions is left out, and so is a page that could not be read; each keeps its number and leaves an issue.
 */
export function newSpotJob(
  id: string,
  input: { title: string; course: string; chapters: string[]; stations: SpotStation[]; unread: number[]; sources: LectureSource[]; now?: Date },
): SpotJob {
  const order = [...input.stations.map((s) => s.page), ...input.unread].sort((a, b) => a - b);
  const numbered = input.stations.map((s) => ({ ...s, number: order.indexOf(s.page) + 1 }));
  const kept = numbered.filter((s) => s.items.every((item) => item.answer));
  const issues = [
    ...input.unread.map((page) => ({ station: order.indexOf(page) + 1, message: `Page ${page} of the key could not be read for certain, so this station is left out.` })),
    ...numbered.filter((s) => !kept.includes(s)).map((s) => ({ station: s.number, message: 'The key marks no single answer to one of its questions, so this station is left out.' })),
  ];
  if (!kept.length) throw new Error('No station of this key can be printed: every page is unread or marks no single answer.');
  const { title, course, chapters, sources, now } = input;
  return SpotJob.parse({ id, kind: 'spot', createdAt: (now ?? new Date()).toISOString(), title, course, chapters, stations: kept, sources, done: [], written: kept.map(() => null), issues });
}

/** A Stage's answers as log lines, each naming the station it wrote, such as "s3", so the fact-check knows who wrote it. */
const logged = (job: SpotJob, stage: SpotStage, answers: Parameters<typeof logAnswers>[1], deps: SpotDeps, unit: string) => [
  ...job.log,
  ...logAnswers('pages', answers, deps.now?.() ?? new Date(), unit).map((e) => ({ ...e, stage })),
];

const RUNNERS: Record<SpotStage, (job: SpotJob, deps: SpotDeps) => Promise<SpotJob>> = {
  async write(job, deps) {
    let current = job;
    for (const [i, station] of job.stations.entries()) {
      if (current.written[i]) continue;
      deps.progress?.(`Writing station ${station.number}, ${i + 1} of ${job.stations.length}`, i / job.stations.length);
      const { written, problems, answers } = await writeStation(deps.gateway, {
        number: station.number,
        items: station.items,
        chapters: job.chapters,
        sources: job.sources,
        photo: await deps.photo(station.page),
        image: deps.image,
      });
      current = {
        ...current,
        written: current.written.map((w, k) => (k === i ? written : w)),
        issues: [...current.issues, ...problems.map((message) => ({ station: station.number, message }))],
        log: logged(current, 'write', answers, deps, `s${station.number}`),
      };
      await deps.save(current);
    }
    return { ...current, flags: spotFlags(current) };
  },
  factcheck: factcheckSpot,
};

export const nextSpotStage = (job: SpotJob) => SPOT_STAGES.find((s) => !job.done.includes(s));

/** Runs the remaining Stages in order and saves after each one; stops after `until` when given. */
export async function runSpot(job: SpotJob, deps: SpotDeps, until?: SpotStage): Promise<SpotJob> {
  let current = job;
  for (let stage = nextSpotStage(current); stage; stage = nextSpotStage(current)) {
    current = { ...(await timeStage(current, stage, deps, (d) => RUNNERS[stage](current, d))), done: [...current.done, stage] };
    await deps.save(current);
    if (stage === until) break;
  }
  return current;
}

/** What a station's picture and a handout page are called where the PDF shows them. */
export const photoId = (page: number) => `key-${page}`;
export const pageId = (ref: PageRef) => `${ref.source}-${ref.page}`;

/** The test as the spot-test Engine prints it: the key's own questions and answers, with what the writer wrote and the key notes a person approved beside them. */
export function spotDoc(job: SpotJob): SpotTestDoc {
  return {
    title: job.title,
    course: job.course,
    stations: job.stations.map((station, i) => {
      const written = job.written[i];
      const board = written?.board;
      return {
        number: station.number,
        id: photoId(station.page),
        chapter: written?.chapter ?? job.chapters[0]!,
        questions: station.items.map((item, k) => ({ number: Number(item.number), stem: item.stem, options: item.options, answer: item.answer!, explanation: written?.answers[k]?.explanation ?? '', note: keyNote(job, station.number, item.number) })),
        board: board ? (board.kind === 'map' ? { title: board.title, nodes: board.nodes, links: board.links } : { title: board.title, columns: board.columns, rows: board.rows }) : undefined,
        lecture: (written?.lecture ?? []).map((ref) => ({ id: pageId(ref), handout: job.sources.find((s) => s.id === ref.source)!.name.replace(/\.pdf$/i, ''), page: ref.page, shows: ref.shows })),
      };
    }),
  };
}
