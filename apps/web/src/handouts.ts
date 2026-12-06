import type { SpecialtyProfile } from '@knowsis/core';
import { type HandoutJob, type LectureSource, type Stage, newHandoutJob, nextStage, runHandout, waitingFor } from '@knowsis/pipelines';
import { reactive, ref } from 'vue';
import { gateway } from './ai.ts';
import { DRAMAS } from './dramas.ts';
import { fileBytes, fileUrl, listJobs, putFile, saveJob } from './jobs.ts';
import { measureHandout } from './measure.ts';
import { readPaperFiles } from './papers.ts';
import { renderPdf } from './pdf.ts';

export const STAGE_TEXT: Record<Stage, [string, string]> = {
  inventory: ['Inventory and numbering', 'Printed slide numbers read from page images'],
  plan: ['Topic plan', 'Topics in the lecturer’s order, skipped pages with reasons'],
  papers: ['Past-paper pool', 'Items on this lecture, repeats merged across years'],
  pages: ['Pages', 'Cited bullets, tape targets, items and a hook'],
  build: ['Build and check', 'Page fit, diagrams and equations'],
  factcheck: ['Fact-check', 'A model from another family checks every claim blind'],
  review: ['Review', 'You approve, edit or reject each flag'],
  export: ['Export', 'GoodNotes PDF and study page'],
};

/** The step in flight, and the fraction done when the step knows it. */
export type Progress = (text: string, fraction?: number) => void;

/** Stores the lecture's and the papers' page images in this browser and returns the new Job. The caller saves it, so a screen can show it first. */
export async function startHandout(
  file: File,
  options: { subject?: string; profile: SpecialtyProfile; papers: File[]; batch?: string },
  progress: Progress,
): Promise<HandoutJob> {
  const id = `h-${Date.now().toString(36)}`;
  progress(`Reading ${file.name}`);
  const bytes = new Uint8Array(await file.arrayBuffer());
  const pages = await renderPdf(bytes, (done, total) => progress(`Rendering page ${done} of ${total}`, done / total));
  await putFile(`pdf:${id}`, new Blob([bytes], { type: 'application/pdf' }));
  for (const p of pages) {
    await putFile(`full:${id}:${p.info.page}`, p.full);
    await putFile(`view:${id}:${p.info.page}`, p.view);
  }
  const papers = await readPaperFiles(id, options.papers, progress, options.profile.exam);
  const source: LectureSource = { id, name: file.name, pageCount: pages.length, pages: pages.map((p) => p.info) };
  return newHandoutJob(id, source, { ...(options.subject ? { subject: options.subject } : {}), profile: options.profile, papers, ...(options.batch ? { batch: options.batch } : {}) });
}

/** Runs the Job's remaining Stages with this browser's models and files. `show` gets each state of the Job just before it is saved. */
export async function runStages(job: HandoutJob, ui: { progress: Progress; show: (job: HandoutJob) => void }, until?: Stage): Promise<HandoutJob> {
  const id = job.id;
  const urls = await pageUrls(job);
  return runHandout(job, {
    gateway: await gateway(),
    pdf: () => fileBytes(`pdf:${id}`),
    image: (page, size = 'view') => fileBytes(`${size}:${id}:${page}`),
    dramas: DRAMAS,
    paperImage: (fileId, page) => fileBytes(`paper:${id}:${fileId}:${page}`),
    measure: (html) => measureHandout(html),
    imageUrl: (page) => urls.get(page),
    progress: ui.progress,
    save: async (j) => {
      ui.show(j);
      await saveJob(j);
    },
  }, until);
}

/** Blob URLs for the 1600 px page images, made once per run so the preview and the fit check share them. */
const urlCache = new Map<string, Map<number, string>>();
export async function pageUrls(j: HandoutJob): Promise<Map<number, string>> {
  const cached = urlCache.get(j.id);
  if (cached) return cached;
  const urls = new Map<number, string>();
  for (const p of j.source.pages) {
    const url = await fileUrl(`full:${j.id}:${p.page}`);
    if (url) urls.set(p.page, url);
  }
  urlCache.set(j.id, urls);
  return urls;
}

/** What this tab's runner is doing with a Job of a batch: its latest state while it runs (`step` is set), or why it stopped. Gone after a restart. */
export const live = reactive<Record<string, { job: HandoutJob; step?: string | undefined; error?: string | undefined }>>({});
/** Counts the Jobs this tab's runner has finished its turn on, so a screen knows to read the saved Jobs again. */
export const turns = ref(0);
/** The batches this tab is running. */
export const running = reactive(new Set<string>());
/** PDFs of the last queue that could not be read, with why; the rest were queued. */
export const unread = ref<string[]>([]);

/** One Job per PDF, all with one batch id, each saved as it is read. A PDF that cannot be read is listed in `unread`, and the others go on. */
export async function queueHandouts(files: File[], options: { subject?: string; profile: SpecialtyProfile; papers: File[] }, progress: Progress): Promise<string> {
  const batch = `b-${Date.now().toString(36)}`;
  unread.value = [];
  for (const [i, file] of files.entries()) {
    try {
      await saveJob(await startHandout(file, { ...options, batch }, (text, fraction) => progress(`${i + 1} of ${files.length}: ${text}`, fraction)));
    } catch (e) {
      unread.value = [...unread.value, `${file.name} (${e instanceof Error ? e.message : String(e)})`];
    }
  }
  return batch;
}

/** The first Job of the batch, in the order it was queued, that a runner can go on with and is not marked as failed. */
async function nextJob(batch: string): Promise<HandoutJob | undefined> {
  const jobs = (await listJobs()).filter((j) => j.batch === batch).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  return jobs.find((j) => !waitingFor(j) && !live[j.id]?.error);
}

/**
 * Runs the batch one Job at a time: a new Job to its topic plan, an approved one on to the Review. A Job that fails is
 * marked and the next one runs; `retry` tries the marked ones again. Only one tab runs a batch (a Web Lock), so this
 * returns false when another tab has it.
 */
export async function runBatch(batch: string, retry = false): Promise<boolean> {
  if (running.has(batch)) return true;
  return navigator.locks.request(`knowsis-batch-${batch}`, { ifAvailable: true }, async (lock) => {
    if (!lock) return false;
    running.add(batch);
    if (retry) for (const entry of Object.values(live)) if (entry.job.batch === batch) entry.error = undefined;
    try {
      for (let job = await nextJob(batch); job; job = await nextJob(batch)) {
        live[job.id] = { job, step: '' };
        const entry = live[job.id]!;
        try {
          await runStages(job, { progress: (text) => (entry.step = text), show: (j) => (entry.job = j) }, job.done.includes('plan') ? undefined : 'plan');
        } catch (e) {
          entry.error = e instanceof Error ? e.message : String(e);
        }
        entry.step = undefined;
        turns.value++;
      }
    } finally {
      running.delete(batch);
    }
    return true;
  });
}

/** The Job as the runner has it while it runs this Job, else as saved. */
export const current = (saved: HandoutJob): HandoutJob => (live[saved.id]?.step === undefined ? saved : live[saved.id]!.job);

/** One line for the Library: what a Job of a batch is doing, why it stopped, or what it waits for. */
export function stateLine(saved: HandoutJob): string {
  const entry = live[saved.id];
  const job = current(saved);
  const next = nextStage(job);
  const stage = STAGE_TEXT[next ?? 'review'][0];
  if (entry?.error) return `Stopped at ${stage}: ${entry.error}`;
  if (entry?.step !== undefined) return `Running: ${stage}${entry.step ? `, ${entry.step}` : ''}`;
  const waits = waitingFor(job);
  return waits ? `Waiting for you to ${waits}` : `Queued: ${stage} is next`;
}
