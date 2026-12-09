import { type Gateway, type Preset, type Roles, describeChoice, verifierFamily } from '@knowsis/ai';
import type { JobEvent } from '@knowsis/core';
import {
  type HandoutJob,
  type JobFile,
  type LectureJob,
  STAGES,
  checkLectureLink,
  jobClaims,
  newLectureJob,
  rawTextAt,
  runHandout,
  runLecture,
  writeClaim,
  youtubeId,
} from '@knowsis/pipelines';
import { type LectureScore, type SeededRun, type Tokens, scoreLecture, scoreSeeded } from './score.ts';
import type { LectureSet, Seeded, SeededSet } from './sets.ts';

const sum = (events: JobEvent[]): Tokens =>
  events.reduce((t, e) => ({ input: t.input + (e.tokens?.input ?? 0), output: t.output + (e.tokens?.output ?? 0) }), { input: 0, output: 0 });

/** The models that wrote the handout's pages, as its Job log recorded them. */
export function writtenBy(job: HandoutJob): string {
  const models = new Set(job.log.flatMap((e) => (e.stage === 'pages' && e.kind === 'call' && e.model ? [e.model] : [])));
  return [...models].join(', ') || 'a model the Job log does not name';
}

export class SetNotReady extends Error {
  constructor(readonly problems: string[]) {
    super(`The seeded set is not ready to run:\n${problems.map((p) => `- ${p}`).join('\n')}`);
    this.name = 'SetNotReady';
  }
}

/**
 * Writes each seeded error over its Claim, as an approved fix would. Refuses, before any model is called, a Claim id the
 * handout lacks, two errors on one Claim, a plant the Claim refuses (an answer not written as "Answer: B. <why>"), a plant
 * that leaves the Claim's text unchanged, or an error nobody checked.
 */
export function plantSeeded(job: HandoutJob, seeded: Seeded[]): HandoutJob {
  const before = new Map(jobClaims(job).map((c) => [c.claim.id, c.claim.text]));
  const refused = new Map<string, string>();
  const planted = seeded.reduce((j, s) => {
    try {
      return writeClaim(j, s.claim, s.wrong);
    } catch (error) {
      refused.set(s.id, error instanceof Error ? error.message : String(error));
      return j;
    }
  }, job);
  const after = new Map(jobClaims(planted).map((c) => [c.claim.id, c.claim.text]));
  const problems = seeded.flatMap((s) => {
    if (!before.has(s.claim)) return [`${s.id}: the handout has no Claim ${s.claim}. List its Claims with pnpm --filter @knowsis/evals claims.`];
    if (seeded.some((x) => x !== s && x.claim === s.claim)) return [`${s.id}: another seeded error also uses Claim ${s.claim}. Plant one error per Claim.`];
    if (refused.has(s.id)) return [`${s.id}: ${refused.get(s.id)}`];
    if (after.get(s.claim) === before.get(s.claim)) return [`${s.id}: the wrong text leaves Claim ${s.claim} as it was.`];
    if (!s.checkedBy.trim()) return [`${s.id}: checkedBy is empty. A person checks each seeded error against the handout before a run.`];
    return [];
  });
  if (problems.length) throw new SetNotReady(problems);
  return planted;
}

const BEFORE_FACTCHECK = STAGES.slice(0, STAGES.indexOf('factcheck'));

/** Runs the handout's own fact-check Stage again, reading page images from the Job file. */
async function factcheck(gateway: Gateway, job: HandoutJob, images: JobFile['images']): Promise<HandoutJob> {
  const missing = BEFORE_FACTCHECK.filter((s) => !job.done.includes(s));
  if (missing.length) throw new Error(`The Job file's handout has not finished ${missing.join(', ')}. Download it from the Review screen.`);
  // Its own fact-check's Verdicts go, or the Stage would keep them and check nothing.
  const ready: HandoutJob = { ...job, verdicts: [], done: job.done.filter((s) => BEFORE_FACTCHECK.includes(s)) };
  const deps = {
    gateway,
    pdf: () => Promise.reject(new Error('The fact-check does not read the PDF.')),
    image: async (page: number) => {
      const data = images[String(page)];
      if (!data) throw new Error(`The Job file has no image of PDF page ${page}. Download it again from the Review screen.`);
      return Buffer.from(data, 'base64');
    },
    save: async () => {},
  };
  return runHandout(ready, deps, 'factcheck');
}

/**
 * The seeded-errors set: plants the errors once, then fact-checks the same handout twice, with the Preset's verifier
 * (another model family) and with the Preset's writer checking alone.
 */
export async function runSeededSet(set: SeededSet, file: JobFile, preset: Preset, gatewayFor: (roles: Roles) => Gateway): Promise<SeededRun[]> {
  if (verifierFamily(preset.roles) === 'same') {
    throw new Error(`The ${preset.name} Preset's verifier comes from the writer's model family, so it cannot stand for the cross-family check. Pick another Preset.`);
  }
  const planted = plantSeeded(file.job, set.seeded);
  const conditions: Array<[string, Roles]> = [
    ['Cross-family', preset.roles],
    ['Single model', { ...preset.roles, verifier: preset.roles.writer }],
  ];
  const runs: SeededRun[] = [];
  for (const [condition, roles] of conditions) {
    const checked = await factcheck(gatewayFor(roles), planted, file.images);
    runs.push({
      label: `${condition}: ${describeChoice(roles.verifier)}`,
      tokens: sum(checked.log.slice(planted.log.length)),
      score: scoreSeeded(checked.flags, set.seeded, checked.verdicts),
    });
  }
  return runs;
}

/** The lecture set: the Lecture Pipeline on the recording's link, as the Lecture screen runs it, resumable from `saved`. */
export async function runLectureSet(
  set: LectureSet,
  gateway: Gateway,
  options: { saved?: LectureJob; save: (job: LectureJob) => Promise<void>; fetch?: typeof globalThis.fetch; progress?: (text: string) => void },
): Promise<{ job: LectureJob; score: LectureScore; models: string; tokens: Tokens }> {
  let job = options.saved?.videoId === youtubeId(set.url) ? options.saved : undefined;
  if (!job) {
    const link = await checkLectureLink(set.url, options.fetch);
    if (!link.ok) throw new Error(link.message);
    job = newLectureJob({
      id: `eval-${link.videoId}`,
      url: link.url,
      videoId: link.videoId,
      title: link.title ?? set.name,
      ...(link.channel ? { channel: link.channel } : {}),
      durationSec: set.durationSec,
    });
  }
  const done = await runLecture(job, { gateway, save: options.save, ...(options.progress ? { progress: options.progress } : {}) });
  const models = new Set(done.log.flatMap((e) => (e.kind === 'call' && e.model ? [`${e.stage} ${e.model}`] : [])));
  return { job: done, score: scoreLecture(done.lecture?.flags ?? [], set.known, set.toleranceSec), models: [...models].join(', '), tokens: sum(done.log) };
}

const cell = (t: string) => t.replace(/\|/g, '\\|').replace(/\s+/g, ' ').trim();

/** Every Claim the fact-check reads, with the text a seeded error replaces, for the person writing the set. */
export function claimTable(job: HandoutJob): string {
  const rows = jobClaims(job).map((c) => {
    const pages = c.claim.citations.flatMap((x) => (x.locator.kind === 'page' ? [x.locator.page] : []));
    const cites = pages.join(', ') || (c.claim.outsideKnowledge ? 'outside knowledge' : 'drama list');
    return `| ${c.claim.id} | ${cell(c.label)} | ${cites} | ${cell(rawTextAt(job, c.claim.id) ?? c.claim.text)} |`;
  });
  return [
    `# Claims in ${job.plan?.lecture?.title ?? job.title}`,
    '',
    'Copy a Claim id into a seeded error, then write its text again with one mistake in it. Keep the [[tape target]] and ⟨⟩ marks. For a question the text is its answer and reason, as in "Answer: B. why".',
    '',
    '| Claim | Where | Cites PDF page | Text a seeded error replaces |',
    '| --- | --- | --- | --- |',
    ...rows,
    '',
  ].join('\n');
}
