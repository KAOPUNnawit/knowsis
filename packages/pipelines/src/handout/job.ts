import type { Answer, Gateway } from '@knowsis/ai';
import { ModelChoice, describeChoice, familyOf } from '@knowsis/ai/catalog';
import { Flag, JobEvent, MDCU_MEDICINE, Review, SpecialtyProfile } from '@knowsis/core';
import { type AnkiDeck, type QuestionBank, ankiDeck, questionBank, renderHandout } from '@knowsis/engines';
import { CheckedVerdict, type ClaimGroup, doseFlag, factcheckReport, noOtherFamily, standInFlagsHigh, verdictFlag, verifyClaims } from '@knowsis/factcheck';
import { z } from 'zod';
import { type Measure, toHandoutDoc, topicAtPage } from './build.ts';
import { handoutClaims, issueFlag } from './claims.ts';
import { type DramaRow, PlacedHook, hookCandidates, pickHooks } from './hooks.ts';
import { JOINS_FACTS } from '../one-fact.ts';
import { readNumbering } from './numbering.ts';
import { SummaryPages, TopicPage, checkTopicPage, shortenTopicPage, writeSummaries, writeTopicPage } from './pages.ts';
import { PaperFile, PaperReport, PoolItem, buildPool, capPerTopic, readPaper, topicOutline } from './papers.ts';
import { TopicPlan, planTopics } from './plan.ts';
import { LectureSource, Numbering } from './source.ts';
import { spentField, timeStage } from '../spent.ts';
import { PlacedStation, isMock, placeStations, splitStations, spotLabel, stationId } from './spots.ts';

/** The eight Stages of Handout ProMax, in order. A Stage runs only when every Stage before it is done. */
export const STAGES = ['inventory', 'plan', 'papers', 'pages', 'build', 'factcheck', 'review', 'export'] as const;
export type Stage = (typeof STAGES)[number];

/** A rule check that still fails after the model's repairs. Each becomes a Flag for the person to review (#6). */
export const Issue = z.object({ stage: z.enum(STAGES), topic: z.number().int().optional(), message: z.string().min(1) });
export type Issue = z.infer<typeof Issue>;

/**
 * The study page's link and the Drive folder's open in a new tab, so only web links count (a ZIP from someone else can
 * say anything). The Publish form once saved any Drive link the browser called a URL, so one that is not a web link is
 * dropped, never a reason to lose the Job.
 */
export const WebUrl = z.url({ protocol: /^https?$/ });

export const HandoutJob = z.object({
  id: z.string().min(1),
  kind: z.literal('handout'),
  title: z.string().min(1),
  createdAt: z.iso.datetime(),
  /** A subject id from the Job's profile, which sets the accent colour; none or an unknown id means neutral slate. */
  subject: z.string().optional(),
  /** The id of the block of lectures queued together; none for a Job made on its own and for any Job saved before batches. */
  batch: z.string().min(1).optional(),
  /** The Specialty profile this Job was made with, kept whole so the Job renders the same wherever it is opened. Older Jobs are MDCU medicine. */
  profile: SpecialtyProfile.default(MDCU_MEDICINE),
  source: LectureSource,
  done: z.array(z.enum(STAGES)),
  /** Milliseconds of work per Stage, added up across turns; waiting for a person is not in it. A Job saved before this has none. */
  spent: spentField(STAGES),
  numbering: Numbering.optional(),
  plan: TopicPlan.optional(),
  /** Past papers and answer keys the person uploaded, with their text layers. */
  papers: z.array(PaperFile).default([]),
  pool: z.array(PoolItem).default([]),
  paperReport: PaperReport.optional(),
  /** The spot-test stations that this lecture's topics teach. */
  spots: z.array(PlacedStation).default([]),
  /** The ids of stations that would squeeze their topic's page, so they print on the Spot review pages. */
  spotReview: z.array(z.string()).default([]),
  /** One entry per plan topic; null until that topic's page is written, so a reload resumes mid-Stage. */
  pages: z.array(TopicPage.nullable()).default([]),
  // The writer must return one or two summary pages; a Job holds none until the pages Stage writes them.
  summaries: z.array(SummaryPages.shape.pages.element).default([]),
  hooks: z.array(PlacedHook).default([]),
  issues: z.array(Issue).default([]),
  verdicts: z.array(CheckedVerdict).default([]),
  log: z.array(JobEvent).default([]),
  flags: z.array(Flag).default([]),
  reviews: z.array(Review).default([]),
  /** Where the study page went live, and the block's Drive folder if given: the cover's QR codes. */
  published: z.object({ url: WebUrl, drive: WebUrl.optional().catch(undefined), at: z.iso.datetime() }).optional(),
}).overwrite(standInFlagsHigh);
export type HandoutJob = z.infer<typeof HandoutJob>;

/** A Job with the page images its fact-check reads (1024 px JPEG, base64, by PDF page), as the Review screen downloads it. */
export const JobFile = z.object({ version: z.literal(1), job: HandoutJob, images: z.record(z.string(), z.string()) });
export type JobFile = z.infer<typeof JobFile>;

export interface HandoutDeps {
  gateway: Gateway;
  pdf: () => Promise<Uint8Array>;
  /** A lecture page as JPEG: 'view' (1024 px) for reading numbers and planning, 'full' (1600 px) for writing. */
  image: (page: number, size?: 'view' | 'full') => Promise<Uint8Array>;
  save: (job: HandoutJob) => Promise<void>;
  dramas?: DramaRow[];
  /** Lays the rendered handout out in a real browser and reports overflow and render errors. */
  measure?: (html: string) => Promise<Measure>;
  /** A page of an uploaded past-paper file as JPEG, for keys and scanned papers. */
  paperImage?: (file: string, page: number) => Promise<Uint8Array>;
  imageUrl?: PictureUrl;
  /** Progress inside a long Stage, for the screen. */
  progress?: (text: string, fraction: number) => void;
  now?: () => Date;
}

/** The address of a picture the handout shows: a lecture page by its number, or a spot station by its id. */
export type PictureUrl = (name: number | string) => string | undefined;

/** The handout's Claims, from the Job's current page data. */
export const jobClaims = (job: HandoutJob) =>
  job.plan
    ? handoutClaims({ sourceId: job.source.id, plan: job.plan, pages: job.pages, summaries: job.summaries, pool: job.pool, hooks: job.hooks, profile: job.profile })
    : [];

export function newHandoutJob(
  id: string,
  source: LectureSource,
  options: { subject?: string; profile?: SpecialtyProfile; now?: Date; papers?: PaperFile[]; batch?: string } = {},
): HandoutJob {
  const title = source.name.replace(/\.pdf$/i, '').replace(/[_]+/g, ' ').trim() || 'Lecture';
  const createdAt = (options.now ?? new Date()).toISOString();
  return HandoutJob.parse({ id, kind: 'handout', title, createdAt, subject: options.subject, batch: options.batch, profile: options.profile, source, papers: options.papers ?? [], done: [] });
}

/**
 * Turns gateway Answers into log lines, so the Job shows every model that answered and every fallback. A writer's
 * Answers name the `unit` they became, such as "t2", so the fact-check knows who wrote it.
 */
export function logAnswers(stage: Stage, answers: Answer<unknown>[], now: Date, unit?: string): JobEvent[] {
  return answers.flatMap((answer) => {
    const at = now.toISOString();
    const call: JobEvent = {
      at,
      stage,
      kind: 'call',
      message: `${describeChoice(answer.model)} answered`,
      model: `${answer.model.provider}:${answer.model.model}`,
      tokens: answer.usage,
      ...(unit ? { unit } : {}),
    };
    if (!answer.fellBack) return [call];
    const why = answer.fellBack.by === 'provider' ? 'the provider retried it on' : 'Knowsis retried it on';
    const fallback: JobEvent = {
      at,
      stage,
      kind: 'fallback',
      message: `${describeChoice(answer.fellBack.from)} declined; ${why} ${describeChoice(answer.model)}.`,
      model: `${answer.model.provider}:${answer.model.model}`,
      ...(unit ? { unit } : {}),
    };
    return [fallback, call];
  });
}

/**
 * The model families that wrote a Claim's units, read from the Job's log, when a fallback wrote any of them; undefined
 * when only the Roles' own models did. A Claim names its own unit and every unit its text was written from, so a summary
 * names the pages it condensed. The fact-check asks a verifier of none of these families (ADR 0004).
 * Every answer outside the fact-check names its unit, so one that names none was logged before units existed and may
 * have written any unit.
 */
export function fallbackWriters(log: JobEvent[]): (units: readonly string[]) => string[] | undefined {
  const writes = log.filter((e) => e.stage !== 'factcheck');
  return (units) => {
    const wrote = writes.filter((e) => e.unit === undefined || units.includes(e.unit));
    if (!wrote.some((e) => e.kind === 'fallback')) return undefined;
    return [...new Set(wrote.flatMap((e) => (e.kind === 'call' && e.model ? [familyNamed(e.model) ?? 'unknown'] : [])))];
  };
}

/** The family of a model as a Job names it, such as "google:gemini-4-carbon"; undefined when it names no model. */
const familyNamed = (named: string) => {
  const at = named.indexOf(':');
  const choice = ModelChoice.safeParse({ provider: named.slice(0, at), model: named.slice(at + 1) });
  return choice.success ? familyOf(choice.data) : undefined;
};

/**
 * Whether a Verdict an earlier run made stands on a Claim no model of `families` may check. Older code let any family
 * check what a fallback wrote, so a Verdict by those families, or by a model the Job cannot name, does not; nor a
 * stand-in for a Claim no model of another family could check.
 */
export function stillStands(verdict: CheckedVerdict, families: readonly string[] | undefined): boolean {
  const family = familyNamed(verdict.model);
  return !noOtherFamily(verdict) && (!families?.length || (family !== undefined && !families.includes(family)));
}

const withIssues = (job: HandoutJob, stage: Stage, issues: Issue[]): HandoutJob => ({
  ...job,
  issues: [...job.issues.filter((i) => i.stage !== stage), ...issues],
});

const docInput = (job: HandoutJob) => ({
  pool: job.pool,
  spots: job.spots,
  spotReview: job.spotReview,
  title: job.title,
  subject: job.subject,
  source: job.source,
  numbering: job.numbering!,
  plan: job.plan!,
  pages: job.pages,
  summaries: job.summaries,
  hooks: job.hooks,
  published: job.published,
});

/** The rendered handout of a Job whose pages are written. */
export function handoutHtml(job: HandoutJob, image?: PictureUrl, study?: { css: string; js: string }): string {
  return renderHandout(toHandoutDoc(docInput(job)), { profile: job.profile, ...(image ? { image, station: image } : {}), ...(study ? { study } : {}) });
}

/** The handout as an Anki deck in the Anki prompt's card format; with images, each back ends with its slides. */
export const handoutAnki = (job: HandoutJob, options: { images?: boolean } = {}): AnkiDeck => ankiDeck(toHandoutDoc(docInput(job)), options);

/** The handout's Items as the question-bank sheet the Anatomy Zombie Quiz loads. */
export const handoutQuestionBank = (job: HandoutJob): QuestionBank => questionBank(toHandoutDoc(docInput(job)));

/**
 * Moves each station that makes its topic's page lay out tighter than `bare` (the page with no station) to the Spot
 * review pages, the least asked first, until every page prints as it would without stations.
 */
async function settleStations(job: HandoutJob, bare: Measure, deps: HandoutDeps): Promise<HandoutJob> {
  let current: HandoutJob = { ...job, spotReview: [] };
  while (current.spots.length) {
    const measure = await deps.measure!(handoutHtml(current, deps.imageUrl));
    const { onTopic } = splitStations(current.spots, current.pool, current.spotReview);
    const squeezed = (measure.fit ?? []).flatMap((fit, index) => (fit === bare.fit?.[index] && !measure.overflow.includes(index) ? [] : [topicAtPage(current, index)]));
    const moved = squeezed.flatMap((topic) => onTopic.findLast((s) => s.topic === (topic ?? -1) + 1) ?? []);
    if (!moved.length) {
      // The pages after the handout's own are the Spot review pages.
      const long = measure.overflow.filter((index) => index >= (bare.fit?.length ?? Infinity));
      const issues = long.map((index): Issue => ({ stage: 'build', message: `Handout page ${index + 1} (Spot review) is too long for one A4 page.` }));
      return { ...current, issues: [...current.issues, ...issues] };
    }
    current = { ...current, spotReview: [...current.spotReview, ...moved.map((s) => stationId(s.file, s.page))] };
  }
  return current;
}

type Runner = (job: HandoutJob, deps: HandoutDeps) => Promise<HandoutJob>;
const clock = (deps: HandoutDeps) => deps.now?.() ?? new Date();

const RUNNERS: Partial<Record<Stage, Runner>> = {
  async inventory(job, deps) {
    const { numbering, answers } = await readNumbering(deps.gateway, job.source, (p) => deps.image(p, 'view'));
    return { ...job, numbering, log: [...job.log, ...logAnswers('inventory', answers, clock(deps), 'numbers')] };
  },

  async plan(job, deps) {
    if (!job.numbering) throw new Error('The topic plan needs the numbering from Stage 0.');
    const { plan, problems, answers } = await planTopics(deps.gateway, {
      source: job.source,
      numbering: job.numbering,
      pdf: await deps.pdf(),
      image: (p) => deps.image(p, 'view'),
    });
    const next = { ...job, plan, pages: plan.topics.map(() => null), log: [...job.log, ...logAnswers('plan', answers, clock(deps), 'plan')] };
    return withIssues(next, 'plan', problems.map((message) => ({ stage: 'plan' as const, message })));
  },

  async papers(job, deps) {
    const { plan } = job;
    if (!plan) throw new Error('The past-paper pool needs the topic plan from Stage 1.');
    const report: PaperReport = { read: [], skipped: [], dropped: [], merged: 0 };
    const read: Array<{ file: PaperFile; items: Awaited<ReturnType<typeof readPaper>>['kept'] }> = [];
    let log = job.log;
    const spotKeys: PaperFile[] = [];
    for (const file of job.papers) {
      if (!file.pages.length) {
        report.skipped.push({ file: file.name, reason: 'Not a PDF or a photo.' });
        continue;
      }
      const spot = Boolean(file.stations?.length);
      if (!spot && isMock(file)) {
        report.skipped.push({ file: file.name, reason: 'A mock test, which is no past exam, with no typed station to read.' });
        continue;
      }
      if (!(spot ? spotLabel(file) : file.year)) {
        report.skipped.push({ file: file.name, reason: 'No class year in its name or folder (the AC drive uses MDCU72 or AC72).' });
        continue;
      }
      if (spot) {
        spotKeys.push(file);
        continue;
      }
      if (!file.pages.some((p) => p.text.trim()) && !deps.paperImage) {
        report.skipped.push({ file: file.name, reason: 'No text layer and no page images to read.' });
        continue;
      }
      const { kept, dropped, answers } = await readPaper(deps.gateway, {
        file,
        outline: topicOutline(plan.topics, job.source),
        topicCount: plan.topics.length,
        image: (page) => (deps.paperImage ? deps.paperImage(file.id, page) : Promise.resolve(new Uint8Array())),
      });
      read.push({ file, items: kept });
      report.read.push({ file: file.name, year: file.year, kind: file.kind, kept: kept.length });
      report.dropped.push(...dropped.map((d) => ({ file: file.name, number: d.number, reason: d.reason })));
      log = [...log, ...logAnswers('papers', answers, clock(deps), 'papers')];
    }
    const { pool, merged } = buildPool(read);
    const { kept, excluded } = capPerTopic(pool);
    const spots = await placeStations(deps.gateway, { files: spotKeys, outline: topicOutline(plan.topics, job.source), topicCount: plan.topics.length });
    report.read.push(...spotKeys.map((file) => ({ file: file.name, year: spotLabel(file), kind: file.kind, kept: spots.placed.filter((s) => s.file === file.id).length })));
    report.dropped.push(...spots.dropped);
    log = [...log, ...logAnswers('papers', spots.answers, clock(deps), 'spots')];
    report.merged = merged + spots.merged;
    report.dropped.push(
      ...excluded.map((item) => ({
        file: item.sources[0]!.file,
        number: item.sources[0]!.number,
        reason: `Topic ${item.topic} already has four items; kept those asked in more years and the newest.`,
      })),
    );
    return { ...job, pool: kept, spots: spots.placed, paperReport: report, log };
  },

  async pages(job, deps) {
    const { plan, numbering } = job;
    if (!plan || !numbering) throw new Error('Pages need the topic plan from Stage 1.');
    let current = job;
    for (let index = 0; index < plan.topics.length; index++) {
      if (current.pages[index]) continue;
      const { page, problems, answers } = await writeTopicPage(deps.gateway, {
        source: job.source,
        numbering,
        topics: plan.topics,
        index,
        image: (p) => deps.image(p, 'full'),
        items: job.pool.filter((item) => item.topic === index + 1),
      });
      const pages = [...current.pages];
      pages[index] = page;
      current = {
        ...current,
        pages,
        issues: [
          ...current.issues.filter((i) => !(i.stage === 'pages' && i.topic === index + 1)),
          ...problems.map((message) => ({ stage: 'pages' as const, topic: index + 1, message })),
        ],
        log: [...current.log, ...logAnswers('pages', answers, clock(deps), `t${index + 1}`)],
      };
      await deps.save(current);
    }
    // An answer the writer could not settle is a Flag for the person, never a silent guess.
    const uncertain = current.pages.flatMap((page, i) =>
      (page?.acKey ?? [])
        .filter((k) => k.basis === 'uncertain')
        .map((k) => ({
          id: `flag-answer-${k.id}`,
          origin: 'rule' as const,
          severity: 'medium' as const,
          kind: 'answer-uncertain' as const,
          message: `Topic ${i + 1}: the answer to AC item ${k.id} could not be settled from a key, the lecture or a textbook.`,
          claimId: `t${i + 1}.ac.${k.id}`,
        })),
    );
    current = { ...current, flags: [...current.flags.filter((f) => f.kind !== 'answer-uncertain'), ...uncertain] };
    const written = current.pages.flatMap((p) => (p ? [p] : []));
    if (current.summaries.length === 0) {
      const { summaries, problems, answers } = await writeSummaries(deps.gateway, { topics: plan.topics, pages: written });
      current = { ...current, summaries, issues: [...current.issues, ...problems.map((message) => ({ stage: 'pages' as const, message: `Summary pages: ${message}` }))], log: [...current.log, ...logAnswers('pages', answers, clock(deps), 'sum')] };
      await deps.save(current);
    }
    if (job.profile.hooks && deps.dramas?.length && current.hooks.length === 0) {
      const texts = plan.topics.map((t, i) => {
        const slides = job.source.pages.filter((p) => p.page >= t.from && p.page <= t.to).map((p) => p.text);
        const bullets = current.pages[i]?.sections.flatMap((s) => [s.heading, ...s.bullets.map((b) => b.text)]) ?? [];
        return [t.title, ...slides, ...bullets].join(' ').replace(/\[\[|\]\]|[⟨⟩{}]/g, '');
      });
      const candidates = hookCandidates(deps.dramas, texts);
      const { hooks, answers } = await pickHooks(deps.gateway, { titles: plan.topics.map((t) => t.title), candidates });
      current = { ...current, hooks, log: [...current.log, ...logAnswers('pages', answers, clock(deps), 'hook')] };
    }
    return current;
  },

  async build(job, deps) {
    if (!deps.measure) throw new Error('Build and check needs a browser to lay the pages out.');
    let current = job;
    const notes: string[] = [];
    for (let round = 0; ; round++) {
      // Stations never squeeze a page, so its own content is fitted first, without them.
      const measure = await deps.measure(handoutHtml({ ...current, spots: [] }, deps.imageUrl));
      const pages = [...current.pages];
      for (const index of measure.diagramErrors) {
        const topic = topicAtPage(current, index);
        if (topic !== undefined && pages[topic]?.diagram) {
          pages[topic] = { ...pages[topic]!, diagram: null };
          notes.push(`Topic ${topic + 1}: the diagram did not render, so it was left out.`);
        }
      }
      const long = measure.overflow.map((index) => ({ index, topic: topicAtPage(current, index) }));
      const fixable = long.filter((l): l is { index: number; topic: number } => l.topic !== undefined && Boolean(pages[l.topic]));
      if ((fixable.length === 0 && pages.every((p, i) => p === current.pages[i])) || round === 2) {
        const issues: Issue[] = long.map(({ index, topic }) => ({
          stage: 'build' as const,
          ...(topic !== undefined ? { topic: topic + 1 } : {}),
          message: topic !== undefined ? `Topic ${topic + 1} is still too long for one A4 page.` : `Handout page ${index + 1} is too long for one A4 page.`,
        }));
        if (measure.mathError) issues.push({ stage: 'build', message: `An equation did not render: ${measure.mathError}` });
        const at = clock(deps).toISOString();
        const log = [...current.log, ...notes.map((message): JobEvent => ({ at, stage: 'build', kind: 'note', message }))];
        return settleStations(withIssues({ ...current, pages, log }, 'build', issues), measure, deps);
      }
      const calls: JobEvent[] = [];
      for (const { topic } of fixable) {
        const answer = await shortenTopicPage(deps.gateway, pages[topic]!, current.plan!.topics[topic]!);
        calls.push(...logAnswers('build', [answer], clock(deps), `t${topic + 1}`));
        // A shortened page that newly breaks a citation rule or newly joins facts with " · " is worse than a long one:
        // keep the long one. A citation problem or dotted text the long page already has does not count against the
        // shorter page, as many times as the long page has it. Dotted text is told by the words its problem quotes (the
        // first 80 characters) and its fix hint, so rewording the bullet or stem it hangs on changes nothing.
        const items = current.pool.filter((item) => item.topic === topic + 1);
        const worse = (page: TopicPage) =>
          checkTopicPage(page, current.plan!.topics[topic]!, items)
            .filter((p) => p.includes('cites PDF page') || p.includes(JOINS_FACTS))
            .map((p) => (p.includes(JOINS_FACTS) ? p.slice(p.indexOf(JOINS_FACTS)) : p));
        const had = worse(pages[topic]!);
        const now = worse(answer.data);
        const count = (list: string[], p: string) => list.filter((q) => q === p).length;
        if (now.every((p) => count(now, p) <= count(had, p))) {
          pages[topic] = answer.data;
          notes.push(`Topic ${topic + 1} ran long; the writer shortened it.`);
        }
      }
      current = { ...current, pages, log: [...current.log, ...calls] };
      await deps.save(current);
    }
  },
};

// Each finished request is saved at once, so a retry after a failure sends only the Claims that have no Verdict yet; a
// Verdict that no longer stands counts as none.
RUNNERS.factcheck = async (job, deps) => {
  const { plan } = job;
  if (!plan) throw new Error('The fact-check needs written pages.');
  const claims = jobClaims(job);
  // Each Claim's own unit and those its writer read: every writer reads the plan, a topic's page its past-paper items,
  // and the summary every page.
  const topic = (n: number) => [`t${n}`, ...(job.pool.some((i) => i.topic === n) ? ['papers'] : [])];
  const unitsOf = ({ kind, topic: n }: (typeof claims)[number]) =>
    ['plan', ...(kind === 'hook' ? ['hook'] : kind === 'summary' ? ['sum', ...plan.topics.flatMap((_, t) => topic(t + 1))] : topic(n!))];
  const units = new Map(claims.map((c) => [c.claim.id, unitsOf(c)]));
  const writers = fallbackWriters(job.log);
  const kept = job.verdicts.filter((v) => units.has(v.claimId) && stillStands(v, writers(units.get(v.claimId)!)));
  const todo = claims.filter((c) => !kept.some((v) => v.claimId === c.claim.id));
  const evidence = async (pages: number[]) =>
    Promise.all(pages.map(async (page) => ({ page, text: job.source.pages[page - 1]?.text ?? '', image: await deps.image(page, 'view') })));
  const cited = (c: (typeof claims)[number]) => c.claim.citations.flatMap((x) => (x.locator.kind === 'page' ? [x.locator.page] : []));
  const groups: ClaimGroup[] = [];
  for (const [t, topic] of plan.topics.entries()) {
    const mine = todo.filter((c) => c.topic === t + 1 && (c.kind === 'bullet' || c.kind === 'answer') && !c.claim.outsideKnowledge);
    if (mine.length) groups.push({ claims: mine.map((c) => c.claim), pages: await evidence(Array.from({ length: topic.to - topic.from + 1 }, (_, i) => topic.from + i)) });
  }
  for (const n of [...new Set(todo.filter((c) => c.kind === 'summary').map((c) => c.summary!))]) {
    const mine = todo.filter((c) => c.kind === 'summary' && c.summary === n);
    const pages = [...new Set(mine.flatMap(cited))].filter((p) => p >= 1 && p <= job.source.pageCount).sort((a, b) => a - b);
    groups.push({ claims: mine.map((c) => c.claim), pages: await evidence(pages) });
  }
  for (const hook of todo.filter((c) => c.kind === 'hook')) groups.push({ claims: [hook.claim], pages: [], text: hook.evidence! });
  const outside = todo.filter((c) => c.claim.outsideKnowledge).map((c) => c.claim);
  const fresh: CheckedVerdict[] = [];
  const paid: Answer<unknown>[] = [];
  const checked = (): HandoutJob => ({ ...job, verdicts: [...kept, ...fresh], log: [...job.log, ...logAnswers('factcheck', paid, clock(deps))] });
  await verifyClaims(deps.gateway, { groups, outside, avoid: (claim) => writers(units.get(claim.id)!) }, async (done, total, finished) => {
    fresh.push(...finished.verdicts);
    paid.push(...finished.answers);
    await deps.save(checked());
    deps.progress?.(`Checking claims: part ${done} of ${total}`, done / total);
  });
  const byId = new Map(claims.map((c) => [c.claim.id, c]));
  const flags = [
    ...job.flags.filter((f) => f.kind === 'answer-uncertain'),
    ...job.issues.map(issueFlag),
    ...claims.flatMap((c) => doseFlag(c.claim, c.label) ?? []),
    ...[...kept, ...fresh].flatMap((v) => {
      const c = byId.get(v.claimId)!;
      return verdictFlag(v, c.claim, c.label) ?? [];
    }),
  ];
  return { ...checked(), flags };
};

/** The next Stage to run, or undefined when every Stage that exists so far is done. */
export function nextStage(job: HandoutJob): Stage | undefined {
  return STAGES.find((stage) => !job.done.includes(stage) && RUNNERS[stage]);
}

const PLAN_APPROVED = 'Topic plan approved by the tutor.';
/** What `waitingFor` says of a Job whose topic plan nobody has approved yet. */
export const PLAN_WAIT = 'approve the topic plan';
const planApproved = (job: HandoutJob) => job.done.includes('papers') || job.log.some((e) => e.stage === 'plan' && e.message === PLAN_APPROVED);

/** The Job with a log note that a person has looked at its topic plan and let the pages be written. */
export const approvePlan = (job: HandoutJob, now = new Date()): HandoutJob => ({
  ...job,
  log: [...job.log, { at: now.toISOString(), stage: 'plan', kind: 'note', message: PLAN_APPROVED }],
});

/**
 * What a Job waits for a person to do, or undefined when a runner can go on with it: the topic plan before any page is
 * written, then the Review of its Flags. Each Job answers for itself, so a batch approves nothing as a whole.
 */
export function waitingFor(job: HandoutJob): string | undefined {
  if (!nextStage(job)) {
    const { open } = factcheckReport(job.verdicts, job.flags, job.reviews);
    return open ? `review ${open} flag${open === 1 ? '' : 's'}` : 'publish it';
  }
  return job.done.includes('plan') && !planApproved(job) ? PLAN_WAIT : undefined;
}

/**
 * Runs the Job's remaining Stages in order and saves after each one, so a closed tab resumes at the next Stage.
 * Stops after `until` when given.
 */
export async function runHandout(job: HandoutJob, deps: HandoutDeps, until?: Stage): Promise<HandoutJob> {
  let current = job;
  for (let stage = nextStage(current); stage; stage = nextStage(current)) {
    current = { ...(await timeStage(current, stage, deps, (d) => RUNNERS[stage]!(current, d))), done: [...current.done, stage] };
    await deps.save(current);
    if (stage === until) break;
  }
  return current;
}
