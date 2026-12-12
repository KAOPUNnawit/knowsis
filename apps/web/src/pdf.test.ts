import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Stop (#421): reading a PDF is checked between pages, so a Stop ends it without reading the next page.
const pagesRead: number[] = [];
const destroy = vi.fn(async () => undefined);
let onRender: (n: number) => void = () => undefined;

const pageOf = (n: number) => ({
  getViewport: ({ scale }: { scale: number }) => ({ width: 10 * scale, height: scale, convertToViewportPoint: (x: number, y: number) => [x, y] }),
  render: () => (onRender(n), { promise: Promise.resolve() }),
  getTextContent: async () => ({ items: [] }),
  cleanup: () => undefined,
});
vi.mock('pdfjs-dist', () => ({
  version: '0',
  GlobalWorkerOptions: {},
  getDocument: () => ({ promise: Promise.resolve({ numPages: 5, getPage: async (n: number) => (pagesRead.push(n), pageOf(n)) }), destroy }),
}));
vi.mock('./jobs.ts', () => ({ fileUrl: async () => undefined }));

const { renderPdf } = await import('./pdf.ts');
const { readSpotPdf } = await import('./spots.ts');

const canvas = () => {
  const context = { drawImage: () => undefined, fillRect: () => undefined, getImageData: (_x: number, _y: number, width: number, height: number) => ({ data: new Uint8ClampedArray(width * height * 4).fill(255), width, height }) };
  return { width: 0, height: 0, getContext: () => context, toBlob: (done: (b: Blob) => void) => done(new Blob(['x'])) };
};

beforeEach(() => {
  pagesRead.length = 0;
  destroy.mockClear();
  onRender = () => undefined;
  vi.stubGlobal('document', { createElement: canvas });
});
afterEach(() => vi.unstubAllGlobals());

describe('reading the pages of a PDF the person stops', () => {
  it('reads every page when nothing stops it', async () => {
    expect(await renderPdf(new Uint8Array(), () => undefined)).toHaveLength(5);
    expect(pagesRead).toEqual([1, 2, 3, 4, 5]);
  });

  it('reads no page after the Stop, and lets the document go', async () => {
    const halt = new AbortController();
    const turn = renderPdf(new Uint8Array(), (done) => done === 2 && halt.abort(), halt.signal);
    await expect(turn).rejects.toMatchObject({ name: 'AbortError' });
    expect(pagesRead).toEqual([1, 2]);
    expect(destroy).toHaveBeenCalledOnce();
  });

  it('reads no page of a spot-test key after the Stop either', async () => {
    const halt = new AbortController();
    onRender = (n) => n === 2 && halt.abort();
    await expect(readSpotPdf(new Uint8Array(), halt.signal)).rejects.toMatchObject({ name: 'AbortError' });
    expect(pagesRead).toEqual([1, 2]);
    expect(destroy).toHaveBeenCalledOnce();
  });
});
