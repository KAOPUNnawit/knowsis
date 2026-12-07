import { type CaseJob, newCaseJob } from '@knowsis/pipelines';
import { generate } from 'lean-qr';
import { toSvgSource } from 'lean-qr/extras/svg';
import { describe, expect, it, vi } from 'vitest';

vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => undefined, removeItem: () => undefined });
const { PREVIEW_ADDRESS, caseAddress, casePdfHtml, caseRepoName, caseSiteFiles, checkCasePdfSize } = await import('./cases.ts');

const baseJob: CaseJob = {
  ...newCaseJob('c-1', [{ id: 'f1', name: 'Microcirculation.pdf', pageCount: 2, pages: [{ page: 1, text: 'p1', landscape: true }, { page: 2, text: 'p2', landscape: true }] }], {
    course: 'CVS I · Case 4',
    text: 'A 65-year-old man has a cold leg.',
  }),
  done: ['web', 'plan', 'flow', 'slides', 'factcheck'],
  plan: {
    title: 'Acute limb ischemia',
    lede: 'Work through the mechanism.',
    cover: { t: 15, say: 'Welcome.' },
    sections: ['Case'],
    flow: [{ source: 'f1', page: 2 }],
    slides: [{ id: 'q1', kind: 'poll', sec: 0, t: 30, tag: 'Cause', idea: 'Ask the cause.', pages: [{ source: 'f1', page: 2 }] }],
  },
  flow: {
    flow: { nodes: { occl: { t: 'Arterial occlusion', col: '2 / 6' } }, rows: [['occl']], edges: [], order: ['occl'] },
    cites: [{ source: 'f1', page: 2 }],
  },
  slides: [
    {
      slide: { id: 'q1', kind: 'poll', sec: 1, t: 30, tag: 'Cause', say: 'Ask the class.', q: 'Cause?', o: ['Occlusion', 'Reflux'], a: 0, why: ['Arterial occlusion.'] },
      cites: [{ source: 'f1', page: 2 }],
    },
  ],
};

describe('case publishing and PDF helpers', () => {
  it('resolves the published URL for QR codes and falls back to the preview address when unpublished or non-https', () => {
    expect(caseAddress(baseJob)).toBe(PREVIEW_ADDRESS);
    expect(caseAddress({ ...baseJob, published: { url: 'https://ploy.github.io/ali-case', at: '2026-12-07T00:00:00.000Z' } })).toBe('https://ploy.github.io/ali-case/');
    expect(caseAddress({ ...baseJob, published: { url: 'http://insecure.example/case/', at: '2026-12-07T00:00:00.000Z' } })).toBe(PREVIEW_ADDRESS);
  });

  it('checks hand-in PDF file sizes against the course MB limit', () => {
    const mb = 1024 * 1024;
    expect(checkCasePdfSize(2.5 * mb, 10)).toMatchObject({ ok: true, message: '2.50 MB — within the 10 MB course limit.' });
    expect(checkCasePdfSize(10 * mb, 10)).toMatchObject({ ok: true });
    expect(checkCasePdfSize(10.5 * mb, 10)).toMatchObject({ ok: false, message: expect.stringContaining('10.50 MB is over the 10 MB course limit') });
    expect(checkCasePdfSize(1024, 0)).toMatchObject({ ok: false, message: 'Enter a course size limit above 0 MB.' });
  });

  it('builds a repository slug and keeps the existing repo name when republishing', () => {
    expect(caseRepoName(baseJob)).toBe('acute-limb-ischemia-case');
    expect(caseRepoName({ ...baseJob, plan: { ...baseJob.plan!, title: 'ภาวะขาขาดเลือด' } })).toBe('case-presentation');
    expect(caseRepoName({ ...baseJob, published: { url: 'https://ploy.github.io/custom-ali/', at: '2026-12-07T00:00:00.000Z' } })).toBe('custom-ali');
  });

  it('puts per-slide QR codes in published site files and keeps personal details strictly on the PDF cover', () => {
    const site = 'https://ploy.github.io/ali-case/';
    const published: CaseJob = { ...baseJob, published: { url: site, at: '2026-12-07T00:00:00.000Z' } };
    const pdfHtml = casePdfHtml(published, { name: 'Somchai Jaidee', id: '6430012021', group: '7' });
    expect(pdfHtml).toContain('Somchai Jaidee');
    expect(pdfHtml).toContain('6430012021');

    const files = caseSiteFiles(published);
    expect(files.map((f) => f.path)).toEqual(['index.html', 'tutor.html']);
    const indexHtml = files[0]!.content as string;
    const tutorHtml = files[1]!.content as string;
    const qr = JSON.parse(/window\.ALI_QR = (.*);\n/.exec(indexHtml)![1]!) as Record<string, string>;
    expect(qr.start).toBe(toSvgSource(generate(site), { on: '#000000', off: '#ffffff', pad: 4 }));
    expect(qr.q1).toBe(toSvgSource(generate(`${site}#q1`), { on: '#000000', off: '#ffffff', pad: 4 }));
    for (const html of [indexHtml, tutorHtml, JSON.stringify(published)]) {
      expect(html).not.toMatch(/Somchai|6430012021/);
    }
    expect(indexHtml).toContain("window.ALI_PRESENTER = { name: '', id: '', group: '' };");
    expect(tutorHtml).toContain("window.ALI_PRESENTER = { name: '', id: '', group: '' };");
  });
});
