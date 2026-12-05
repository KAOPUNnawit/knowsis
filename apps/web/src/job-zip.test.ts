import type { Flag, Review } from '@synapse/core';
import { type HandoutJob, fileLectureJob, newDeckJob, newHandoutJob } from '@synapse/pipelines';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { type AnyJob, fileKeys, packJob, unpackJob, zipName } from './job-zip.ts';

const at = '2026-12-05T10:00:00.000Z';
const pages = (n: number) => Array.from({ length: n }, (_, i) => ({ page: i + 1, text: `slide ${i + 1}`, landscape: true }));
const flags: Flag[] = [
  { id: 'flag-1', origin: 'verifier', severity: 'high', kind: 'contradicted', message: 'Slide 2 says otherwise.', claimId: 't1.s1.b1' },
  { id: 'flag-2', origin: 'rule', severity: 'low', kind: 'layout', message: 'Too long for A4.' },
];
const reviews: Review[] = [{ flagId: 'flag-1', decision: 'edit', editedText: 'Fixed.', reviewer: 'Tutor Ploy', at }];
const papers = [
  { id: 'p1', name: 'AC72.pdf', path: 'MDCU72', year: 'AC72', kind: 'paper' as const, pages: [{ page: 1, text: 'one' }, { page: 2, text: 'two' }] },
  { id: 'p2', name: 'key.png', path: '', year: null, kind: 'key' as const, pages: [{ page: 1, text: '' }] },
  { id: 'p3', name: 'recall.docx', path: '', year: null, kind: 'paper' as const, pages: [] },
];

const handout = (): HandoutJob => ({
  ...newHandoutJob('h-1', { id: 'h-1', name: 'heme.pdf', pageCount: 3, pages: pages(3) }, { papers, now: new Date(at) }),
  done: ['inventory', 'plan', 'papers', 'pages', 'build', 'factcheck'],
  plan: { lecture: { title: 'Heme metabolism', course: 'Hematology · Year 2', lecturer: null, date: null }, topics: [{ title: 'Heme', from: 1, to: 3 }], skipped: [] },
  flags,
  reviews,
});
const deck = (): AnyJob => ({
  ...newDeckJob('d-1', [{ id: 'f1', name: 'a.pdf', pageCount: 2, pages: pages(2) }, { id: 'f2', name: 'b.pdf', pageCount: 1, pages: pages(1) }], { course: 'CVS I', brand: 'Peer support', papers: [papers[0]!], now: new Date(at) }),
  done: ['plan', 'cards'],
});
const lecture = (): AnyJob => ({
  ...fileLectureJob({ id: 'l-1', name: 'CVS EP.1.mp4', durationSec: 1500, segments: [{ start: 0, end: 5, text: 'hello' }], backend: 'faster-whisper', now: new Date(at) }),
  reviews,
});

/** Distinct bytes per key, so a swapped or truncated file is noticed. */
const stored = (job: AnyJob) => new Map(fileKeys(job).map((key, i) => [key, strToU8(`${key} #${i}`)]));

/** Sets the size a ZIP's central directory declares for one entry, as a hostile ZIP would. */
function declareSize(zip: Uint8Array, name: string, size: number): Uint8Array {
  const out = zip.slice();
  const view = new DataView(out.buffer);
  for (let i = 0; i < out.length - 46; i++) {
    if (view.getUint32(i, true) !== 0x02014b50 || strFromU8(out.subarray(i + 46, i + 46 + view.getUint16(i + 28, true))) !== name) continue;
    view.setUint32(i + 24, size, true);
    return out;
  }
  throw new Error(`no entry ${name}`);
}

const refusal = (zip: Uint8Array) => {
  try {
    unpackJob(zip);
  } catch (e) {
    return (e as Error).message;
  }
  return undefined;
};

describe('a Job ZIP round trip', () => {
  it.each([
    ['handout', handout(), 1 + 3 * 2 + 3],
    ['deck', deck(), 2 + 3 * 2 + 2],
    ['lecture', lecture(), 0],
  ] as const)('keeps a %s Job, its Stage, flags, reviews and file bytes', (_kind, job, fileCount) => {
    const files = stored(job);
    expect(files.size).toBe(fileCount);
    const zip = packJob(job, files);
    // Only the Job and its own files are in the ZIP; the lecture PDF and page images are stored, not recompressed.
    expect(Object.keys(unzipSync(zip)).sort()).toEqual(['job.json', ...[...files.keys()].map((k) => `files/${k.replaceAll(':', '/')}`)].sort());
    const back = unpackJob(zip);
    expect(back.job).toEqual(job);
    expect(back.files).toEqual(files);
  });

  it('names each file by the key a screen stores it under', () => {
    expect(fileKeys(handout())).toEqual([
      'pdf:h-1', 'full:h-1:1', 'view:h-1:1', 'full:h-1:2', 'view:h-1:2', 'full:h-1:3', 'view:h-1:3',
      'paper:h-1:p1:1', 'paper:h-1:p1:2', 'paper:h-1:p2:1',
    ]);
    expect(fileKeys(deck()).slice(0, 4)).toEqual(['pdf:d-1:f1', 'full:d-1:f1:1', 'view:d-1:f1:1', 'full:d-1:f1:2']);
    expect(fileKeys(deck()).at(-1)).toBe('paper:d-1:p1:2');
  });

  it('exports a Job whose file is gone from this browser as a sentence, not a broken ZIP', () => {
    const files = stored(handout());
    files.delete('view:h-1:2');
    expect(() => packJob(handout(), files)).toThrow('Part of this Job\'s files (view:h-1:2) is missing from this browser, so it cannot be exported.');
  });
});

describe('refusing a ZIP', () => {
  const good = () => packJob(handout(), stored(handout()));
  const withJson = (json: unknown) => zipSync({ 'job.json': strToU8(typeof json === 'string' ? json : JSON.stringify(json)) });
  const envelope = (job: unknown, extra: object = {}) => ({ format: 'synapse-job', version: 1, job, ...extra });

  it('says a file that is not a ZIP, a ZIP without job.json and a ZIP of something else are not Synapse ZIPs', () => {
    for (const zip of [strToU8('just some text'), zipSync({ 'notes.txt': strToU8('hi') }), withJson('{not json'), withJson({ hello: 'world' }), withJson(envelope(null, { format: 'other' }))]) {
      expect(refusal(zip)).toBe('This file is not a ZIP that Synapse exported. Choose a file made by Export ZIP. Nothing was imported.');
    }
  });

  it('refuses a ZIP from a newer Synapse', () => {
    expect(refusal(withJson(envelope(handout(), { version: 2 })))).toMatch(/made by a newer version of Synapse/);
  });

  it('refuses a Job that fails its own schema, naming where', () => {
    const { title: _title, ...noTitle } = handout();
    expect(refusal(withJson(envelope(noTitle)))).toBe("This ZIP's job.json is damaged or is not a handout, deck or lecture (see title). Nothing was imported.");
    expect(refusal(withJson(envelope({ ...handout(), kind: 'game' })))).toMatch(/damaged or is not a handout, deck or lecture \(see kind\)/);
    expect(refusal(withJson(envelope({ ...lecture(), reviews: [{ flagId: 'x', decision: 'maybe' }] })))).toMatch(/\(see reviews\.0/);
  });

  it('refuses a link that is not a web page, which the Review screen would open', () => {
    const job = { ...handout(), published: { url: 'javascript:alert(1)', at } };
    expect(refusal(withJson(envelope(job)))).toMatch(/\(see published\.url\)/);
  });

  it('refuses a ZIP missing a file its Job needs, and names one', () => {
    const entries = unzipSync(good());
    delete entries['files/view/h-1/2'];
    delete entries['files/paper/h-1/p2/1'];
    expect(refusal(zipSync(entries))).toBe('This ZIP is missing 2 of the 10 files its Job needs, such as files/view/h-1/2. Nothing was imported.');
  });

  it('refuses a ZIP whose declared sizes are too large before inflating anything', () => {
    const huge = 2 ** 31;
    expect(refusal(declareSize(good(), 'files/pdf/h-1', huge))).toMatch(/too large for Synapse/);
    expect(refusal(declareSize(good(), 'job.json', huge))).toMatch(/too large for Synapse/);
    // Many entries that each pass, but together do not.
    let zip: Uint8Array = good();
    for (const name of ['files/full/h-1/1', 'files/full/h-1/2', 'files/full/h-1/3']) zip = declareSize(zip, name, 400 * 2 ** 20);
    expect(refusal(zip)).toMatch(/too large for Synapse/);
  });

  it('never reads an entry the Job does not name, whatever its name or size', () => {
    const entries = unzipSync(good());
    const hostile = Object.fromEntries(['../evil.txt', '/etc/passwd', 'files/../../x', 'files/full/h-1/9'].map((name) => [name, strToU8('x')]));
    const zip = declareSize(zipSync({ ...entries, ...hostile }), '../evil.txt', 2 ** 31);
    const { job, files } = unpackJob(zip);
    expect(job).toEqual(handout());
    expect([...files.keys()]).toEqual(fileKeys(handout()));
  });
});

describe('the ZIP file name', () => {
  it('is the Job’s course and topic', () => {
    expect(zipName(handout())).toBe('hematology-year-2-heme-metabolism.synapse.zip');
    expect(zipName(deck())).toBe('cvs-i-deck.synapse.zip');
    expect(zipName(lecture())).toBe('cvs-ep-1.synapse.zip');
  });
});
