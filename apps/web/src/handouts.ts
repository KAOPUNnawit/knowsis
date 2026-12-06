import type { SpecialtyProfile } from '@knowsis/core';
import { type HandoutJob, type LectureSource, newHandoutJob, runHandout } from '@knowsis/pipelines';
import { gateway } from './ai.ts';
import { DRAMAS } from './dramas.ts';
import { fileBytes, fileUrl, putFile, saveJob } from './jobs.ts';
import { measureHandout } from './measure.ts';
import { readPaperFiles } from './papers.ts';
import { renderPdf } from './pdf.ts';

/** The step in flight, and the fraction done when the step knows it. */
export type Progress = (text: string, fraction?: number) => void;

/** Stores the lecture's and the papers' page images in this browser and returns the new Job. The caller saves it, so a screen can show it first. */
export async function startHandout(
  file: File,
  options: { subject?: string; profile: SpecialtyProfile; papers: File[] },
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
  return newHandoutJob(id, source, { ...(options.subject ? { subject: options.subject } : {}), profile: options.profile, papers });
}

/** Runs the Job's remaining Stages with this browser's models and files. `show` gets each state of the Job just before it is saved. */
export async function runStages(job: HandoutJob, ui: { progress: Progress; show: (job: HandoutJob) => void }): Promise<HandoutJob> {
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
  });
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
