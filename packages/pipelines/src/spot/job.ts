import type { Gateway } from '@knowsis/ai';
import { Flag, JobEvent, Review } from '@knowsis/core';
import type { SpotTestDoc } from '@knowsis/engines';
import { z } from 'zod';
import { logAnswers } from '../handout/job.ts';
import { LectureSource } from '../handout/source.ts';
import { SpotStation } from './station.ts';
import { type PageRef, WrittenStation, answerText, writeStation } from './write.ts';

/** The spot-test Pipeline's Stages, in order. */
export const SPOT_STAGES = ['write'] as const;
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
  /** One entry per station; null until written, so a reload resumes mid-Stage. */
  written: z.array(WrittenStation.nullable()),
  flags: z.array(Flag).default([]),
  reviews: z.array(Review).default([]),
  issues: z.array(SpotIssue).default([]),
  log: z.array(JobEvent).default([]),
});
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

/** The Flags a person decides: every doubt about the key, then every rule a station still breaks. The PDF keeps the key's answers. */
function spotFlags(job: SpotJob): Flag[] {
  const doubts = job.stations.flatMap((station, i) =>
    (job.written[i]?.answers ?? []).flatMap(({ doubt }, k): Flag[] => {
      const item = station.items[k];
      const other = item?.options['ABCDEFGH'.indexOf(doubt?.answer ?? '')];
      // A doubt that still names the key's own letter, or no option, after the writer's repairs says nothing to decide.
      if (!doubt || !item || !other || doubt.answer === item.answer) return [];
      return [{
        id: `flag-key-${station.number}-${item.number}`,
        origin: 'rule',
        severity: 'high',
        kind: 'answer-uncertain',
        message: `Station ${station.number}, Q${item.number}: the key marks ${item.answer}${answerText(item).length > 1 ? ` (${answerText(item)})` : ''}; the writer would answer ${doubt.answer}${other.length > 1 ? ` (${other})` : ''}. ${doubt.reason} The PDF keeps the key's answer.`,
      }];
    }),
  );
  const rules = job.issues.map((issue, n): Flag => ({ id: `flag-rule-${issue.station}-${n + 1}`, origin: 'rule', severity: 'medium', kind: 'layout', message: `Station ${issue.station}: ${issue.message}` }));
  return [...doubts, ...rules];
}

const logged = (job: SpotJob, stage: SpotStage, answers: Parameters<typeof logAnswers>[1], deps: SpotDeps) => [
  ...job.log,
  ...logAnswers('pages', answers, deps.now?.() ?? new Date()).map((e) => ({ ...e, stage })),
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
        log: logged(current, 'write', answers, deps),
      };
      await deps.save(current);
    }
    return { ...current, flags: spotFlags(current) };
  },
};

export const nextSpotStage = (job: SpotJob) => SPOT_STAGES.find((s) => !job.done.includes(s));

/** Runs the remaining Stages in order and saves after each one; stops after `until` when given. */
export async function runSpot(job: SpotJob, deps: SpotDeps, until?: SpotStage): Promise<SpotJob> {
  let current = job;
  for (let stage = nextSpotStage(current); stage; stage = nextSpotStage(current)) {
    current = await RUNNERS[stage](current, deps);
    current = { ...current, done: [...current.done, stage] };
    await deps.save(current);
    if (stage === until) break;
  }
  return current;
}

/** What a station's picture and a handout page are called where the PDF shows them. */
export const photoId = (page: number) => `key-${page}`;
export const pageId = (ref: PageRef) => `${ref.source}-${ref.page}`;

/** The test as the spot-test Engine prints it: the key's own questions and answers, with what the writer wrote beside them. */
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
        questions: station.items.map((item, k) => ({ number: Number(item.number), stem: item.stem, options: item.options, answer: item.answer!, explanation: written?.answers[k]?.explanation ?? '' })),
        board: board ? (board.kind === 'map' ? { title: board.title, nodes: board.nodes, links: board.links } : { title: board.title, columns: board.columns, rows: board.rows }) : undefined,
        lecture: (written?.lecture ?? []).map((ref) => ({ id: pageId(ref), handout: job.sources.find((s) => s.id === ref.source)!.name.replace(/\.pdf$/i, ''), page: ref.page, shows: ref.shows })),
      };
    }),
  };
}
