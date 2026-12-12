import { describe, expect, it, vi } from 'vitest';

// Stop (#421): a read of past papers is checked between files, so a Stop reads no further file.
const rendered: string[] = [];
vi.mock('./pdf.ts', () => ({ renderPdf: async () => [] }));
vi.mock('./jobs.ts', () => ({ putFile: async () => undefined }));
vi.mock('./spots.ts', () => ({ readSpotPdf: async () => ({ stations: [], unread: [] }) }));

const { readPaperFiles } = await import('./papers.ts');
const pdf = (name: string) => new File(['%PDF'], name, { type: 'application/pdf' });

describe('reading past papers the person stops', () => {
  it('reads every file when nothing stops it', async () => {
    const papers = await readPaperFiles('d-1', [pdf('2021.pdf'), pdf('2022.pdf')], (text) => rendered.push(text));
    expect(papers.map((p) => p.name)).toEqual(['2021.pdf', '2022.pdf']);
  });

  it('reads no further file once stopped', async () => {
    rendered.length = 0;
    const halt = new AbortController();
    const turn = readPaperFiles('d-1', [pdf('2021.pdf'), pdf('2022.pdf'), pdf('2023.pdf')], (text) => (rendered.push(text), text.includes('2 of 3') && halt.abort()), undefined, halt.signal);
    await expect(turn).rejects.toMatchObject({ name: 'AbortError' });
    expect(rendered).toEqual(['Reading past paper 1 of 3: 2021.pdf', 'Reading past paper 2 of 3: 2022.pdf']);
  });
});
