import type { SpecialtyProfile } from '@knowsis/core';
import { type PaperFile, paperKind, paperYear } from '@knowsis/pipelines';
import { putFile } from './jobs.ts';
import { renderPdf } from './pdf.ts';
import { readSpotPdf } from './spots.ts';

/** Past papers and keys from a file or folder picker; dotfiles that a folder brings along are left out. */
export const pickedPapers = (event: Event) => [...((event.target as HTMLInputElement).files ?? [])].filter((f) => !f.name.startsWith('.'));

/**
 * Draws each past-paper file's pages and reads its text, storing each page image under `paper:<job>:<file>:<page>`.
 * A spot-test key, which says "spot" in its name or folder, also gives its stations, each picture under `spot:<job>:<file>:<page>`.
 * Files of other types are kept with no pages, so the Job's report can name them as skipped. When `signal` aborts, no further file or page is read.
 */
export async function readPaperFiles(jobId: string, files: File[], onFile: (text: string) => void, exam?: SpecialtyProfile['exam'], signal?: AbortSignal): Promise<PaperFile[]> {
  const papers: PaperFile[] = [];
  for (const [i, file] of files.entries()) {
    signal?.throwIfAborted();
    const fileId = `p${i + 1}`;
    const path = (file as File & { webkitRelativePath?: string }).webkitRelativePath?.replace(/\/[^/]*$/, '') ?? '';
    const base = { id: fileId, name: file.name, path, year: paperYear(file.name, path, exam), kind: paperKind(file.name) };
    onFile(`Reading past paper ${i + 1} of ${files.length}: ${file.name}`);
    if (file.type === 'application/pdf' || /\.pdf$/i.test(file.name)) {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const pages = await renderPdf(bytes, () => {}, signal);
      for (const p of pages) await putFile(`paper:${jobId}:${fileId}:${p.info.page}`, p.view);
      const { stations, unread } = /spot/i.test(`${path} ${file.name}`) ? await readSpotPdf(bytes, signal) : { stations: [], unread: [] };
      for (const s of stations) await putFile(`spot:${jobId}:${fileId}:${s.page}`, s.photo);
      const spot = stations.length ? { stations: stations.map(({ page, items }) => ({ page, items })), unread } : {};
      papers.push({ ...base, pages: pages.map((p) => ({ page: p.info.page, text: p.info.text })), ...spot });
    } else if (file.type.startsWith('image/')) {
      await putFile(`paper:${jobId}:${fileId}:1`, file);
      papers.push({ ...base, pages: [{ page: 1, text: '' }] });
    } else {
      papers.push({ ...base, pages: [] });
    }
  }
  return papers;
}
