import type { PageInfo } from '@knowsis/pipelines';
import * as pdfjs from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
// Character maps let PDF.js read the text layer of Thai and CJK lecture PDFs.
const ASSETS = `https://cdn.jsdelivr.net/npm/pdfjs-dist@${pdfjs.version}/`;

export interface RenderedPage {
  info: PageInfo;
  /** 1600 px wide, as the handout template prints it. */
  full: Blob;
  /** 1024 px wide, for models that read the page as an image. */
  view: Blob;
}

export async function toJpeg(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((done, fail) => canvas.toBlob((b) => (b ? done(b) : fail(new Error('Could not encode a page image.'))), 'image/jpeg', 0.85));
}

export const openPdf = (bytes: Uint8Array) =>
  pdfjs.getDocument({ data: bytes.slice(), cMapUrl: `${ASSETS}cmaps/`, cMapPacked: true, standardFontDataUrl: `${ASSETS}standard_fonts/` });

/** Renders every page of a lecture PDF to images and reads its text layer, one page at a time. */
export async function renderPdf(bytes: Uint8Array, onPage: (done: number, total: number) => void): Promise<RenderedPage[]> {
  const task = openPdf(bytes);
  const doc = await task.promise;
  const pages: RenderedPage[] = [];
  try {
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n);
      const base = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: 1600 / base.width });
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(viewport.width);
      canvas.height = Math.round(viewport.height);
      await page.render({ canvas, viewport, background: '#ffffff' }).promise;
      const small = document.createElement('canvas');
      small.width = 1024;
      small.height = Math.round((canvas.height * 1024) / canvas.width);
      small.getContext('2d')!.drawImage(canvas, 0, 0, small.width, small.height);
      const text = (await page.getTextContent()).items.map((item) => ('str' in item ? item.str : '')).join(' ').replace(/\s+/g, ' ').trim();
      pages.push({ info: { page: n, text, landscape: base.width >= base.height }, full: await toJpeg(canvas), view: await toJpeg(small) });
      page.cleanup();
      onPage(n, doc.numPages);
    }
  } finally {
    await task.destroy();
  }
  return pages;
}
