import { type GenerateRequest, recordedGateway } from '@knowsis/ai';
import { Flag, LectureFormat } from '@knowsis/core';
import { describe, expect, it } from 'vitest';
import type { LectureSource } from '../handout/source.ts';
import { checkAgainstHandout } from './check.ts';
import mainJob from './fixtures/lecture-job-main.json';
import { LectureJob, fileLectureJob, pinnedCorrections, reviewLectureFlag } from './job.ts';

// A recorded tutor session about the porphyrias and the handout it teaches from.
const spoken = 'lead เนี่ยจะไป inhibit ALA synthase กับ ferrochelatase';
const segments = [
  { start: 0, end: 8, text: 'สวัสดีครับ วันนี้มาติวเรื่อง porphyria กันนะครับ' },
  { start: 20, end: 28, text: spoken },
  { start: 40, end: 47, text: 'AIP เกิดจาก PBG deaminase deficiency' },
  { start: 60, end: 70, text: 'ถ้า attack ให้ hemin 4 mg/kg ต่อวัน' },
  { start: 90, end: 98, text: 'lead poisoning ก็จะเห็น basophilic stippling ด้วย' },
  { start: 120, end: 128, text: 'ทั้ง AIP กับ lead ก็ทำให้ ALA สูงขึ้นเหมือนกัน' },
];
const handout: LectureSource = {
  id: 'src',
  name: 'heme.pdf',
  pageCount: 4,
  pages: ['Heme metabolism', 'AIP: PBG deaminase deficiency', 'Lead inhibits ALA dehydratase and ferrochelatase', 'References'].map((text, i) => ({ page: i + 1, text, landscape: true })),
};
const listing = {
  statements: [
    { time: '0:20', quote: spoken, claim: 'Lead inhibits ALA synthase and ferrochelatase', pages: [3] },
    // The time is 15 s off and the page numbers are right; the Locator comes from the line that says it.
    { time: '0:55', quote: 'AIP เกิดจาก PBG deaminase deficiency', claim: 'AIP is caused by PBG deaminase deficiency', pages: [2] },
    { time: '1:00', quote: 'ถ้า attack ให้ hemin 4 mg/kg ต่อวัน', claim: 'Hemin 4 mg/kg daily treats an acute attack', pages: [9] },
    { time: '1:30', quote: 'lead poisoning ก็จะเห็น basophilic stippling ด้วย', claim: 'Lead poisoning shows basophilic stippling', pages: [3] },
    { time: '2:00', quote: 'ทั้ง AIP กับ lead ก็ทำให้ ALA สูงขึ้นเหมือนกัน', claim: 'AIP and lead poisoning both raise ALA', pages: [2, 3] },
    { time: '1:35', quote: 'lead ทำให้ปัสสาวะดำ', claim: 'Lead turns urine black', pages: [3] },
  ],
};
const verdicts: Record<string, { verdict: string; rationale: string; quote: string | null; fix: string | null }> = {
  s1: { verdict: 'contradicted', rationale: 'Page 3 names ALA dehydratase, not ALA synthase.', quote: 'Lead inhibits ALA dehydratase and ferrochelatase', fix: 'Lead inhibits ALA dehydratase and ferrochelatase.' },
  s2: { verdict: 'supported', rationale: 'Page 2 states it.', quote: null, fix: null },
  s4: { verdict: 'unsupported', rationale: 'Page 3 does not mention stippling.', quote: null, fix: null },
  s5: { verdict: 'uncertain', rationale: 'Page 3 says lead inhibits ALA dehydratase, which raises ALA; page 2 is silent on ALA.', quote: 'Lead inhibits ALA dehydratase', fix: null },
};
const verify = (req: GenerateRequest<unknown>) => ({
  verdicts: [...JSON.stringify(req.content).matchAll(/claim (s\d+)/g)].map((m) => ({ claim: m[1]!, ...verdicts[m[1]!]! })),
});
const lecture: LectureFormat = {
  version: 1,
  source: { title: 'Porphyrias', durationSec: 300, language: 'th' },
  segments,
  chapters: [{ start: 0, title: 'Porphyrias' }],
  summary: { overview: '', bullets: [] },
  quiz: [],
  flags: [{ id: 'issue-1', origin: 'lecture-check', severity: 'low', kind: 'unclear', message: 'Unclear.', locator: { kind: 'time', sourceId: 'l1', start: 90, end: 90 } }],
  provenance: { models: {}, createdAt: '2026-12-06T09:00:00.000Z' },
};
const session = (): LectureJob => ({ ...fileLectureJob({ id: 'l1', name: 'porphyria-session.mp4', durationSec: 300, segments, backend: 'test' }), done: ['transcribe', 'analyze'], lecture });
const texts = (req: GenerateRequest<unknown>) => req.content.flatMap((p) => (p.type === 'text' ? [p.text] : [])).join('\n');

describe('tutor check against the linked handout', () => {
  it('gives every Flag the time said and the handout page, and makes none for what the handout does not cover', async () => {
    const gateway = recordedGateway({ 'lecture.check': [listing], 'factcheck.evidence': verify });
    const done = await checkAgainstHandout(session(), handout, { gateway, save: async () => {} });
    const added = done.lecture!.flags.filter((f) => f.origin === 'verifier');
    expect(added).toEqual([
      expect.objectContaining({
        id: 'flag-s1',
        severity: 'high',
        kind: 'contradicted',
        locator: { kind: 'time', sourceId: 'l1', start: 20, end: 28 },
        evidence: { kind: 'page', sourceId: 'src', page: 3 },
        suggestion: 'Lead inhibits ALA dehydratase and ferrochelatase.',
        message: expect.stringContaining(spoken),
      }),
      // Cited on pages 2 and 3; the verifier's quote is on page 3, so that is the page shown.
      expect.objectContaining({ id: 'flag-s5', severity: 'medium', locator: { kind: 'time', sourceId: 'l1', start: 120, end: 128 }, evidence: { kind: 'page', sourceId: 'src', page: 3 } }),
    ]);
    for (const flag of added) expect(Flag.parse(flag)).toEqual(flag);
    expect(done.lecture!.flags.map((f) => f.id)).toEqual(['issue-1', 'flag-s1', 'flag-s5']);
    expect(LectureFormat.parse(done.lecture)).toEqual(done.lecture);
    expect(LectureJob.parse(done)).toEqual(done);
    // Kept for the Review: the supported line and the one beyond the handout are counted, not flagged.
    expect(done.check!.verdicts.map((v) => [v.claimId, v.verdict])).toEqual([['s1', 'contradicted'], ['s4', 'unsupported'], ['s2', 'supported'], ['s5', 'uncertain']]);
    expect(done.check!.statements.find((s) => s.id === 's3')).toMatchObject({ pages: [] });
    expect(done.check!.statements.find((s) => s.id === 's6')).toBeUndefined();
  });

  it('sends the verifier only each claim and the pages it cites', async () => {
    const gateway = recordedGateway({ 'lecture.check': [listing], 'factcheck.evidence': verify });
    await checkAgainstHandout(session(), handout, { gateway, save: async () => {}, image: async (page) => new Uint8Array([page]) });
    expect(gateway.calls.map((c) => c.role)).toEqual(['writer', 'verifier', 'verifier', 'verifier']);
    const [onPage3, onPage2, onBoth] = gateway.calls.slice(1).map(texts);
    expect(onPage3).toContain('claim s1 (cites PDF page 3): Lead inhibits ALA synthase and ferrochelatase');
    expect(onPage3).toContain('claim s4 (cites PDF page 3): Lead poisoning shows basophilic stippling');
    expect(onPage3).toContain('Lead inhibits ALA dehydratase and ferrochelatase');
    expect(onPage3).not.toContain('PBG deaminase deficiency');
    expect(onPage2).toContain('claim s2 (cites PDF page 2)');
    expect(onPage2).not.toContain('ALA dehydratase');
    expect(onBoth).toContain('claim s5 (cites PDF page 2, 3)');
    // The tutor's own words, the other lines of the recording, the claim beyond the handout and the writer's instructions stay out.
    const sent = JSON.stringify(gateway.calls.slice(1).map((c) => [c.system, c.content]));
    for (const out of [spoken, 'สวัสดีครับ', 'hemin', 'ปัสสาวะ', 'You prepare a tutor', 'Another reader does that']) expect(sent).not.toContain(out);
    expect(gateway.calls[1]!.system).toContain('said aloud in a recorded session');
    expect(gateway.calls[1]!.content.filter((p) => p.type === 'image')).toHaveLength(1);
    expect(gateway.calls[3]!.content.filter((p) => p.type === 'image')).toHaveLength(2);
  });

  it('keeps each request as it finishes, so a retry asks only for the Verdicts still missing', async () => {
    const saved: LectureJob[] = [];
    let requests = 0;
    const failing = recordedGateway({
      'lecture.check': [listing],
      'factcheck.evidence': (req) => {
        if (++requests === 2) throw new Error('The verifier went offline.');
        return verify(req);
      },
    });
    await expect(checkAgainstHandout(session(), handout, { gateway: failing, save: async (j) => void saved.push(j) })).rejects.toThrow('offline');
    expect(saved.at(-1)!.check!.verdicts.map((v) => v.claimId)).toEqual(['s1', 's4']);
    expect(saved.at(-1)!.lecture!.flags.map((f) => f.id)).toEqual(['issue-1', 'flag-s1']);

    // No listing is left in this gateway: a second listing would fail the run.
    const retry = recordedGateway({ 'factcheck.evidence': verify });
    const done = await checkAgainstHandout(saved.at(-1)!, handout, { gateway: retry, save: async () => {} });
    expect(retry.calls.map(texts).join('\n')).not.toContain('claim s1');
    expect(done.lecture!.flags.map((f) => f.id)).toEqual(['issue-1', 'flag-s1', 'flag-s5']);
  });

  it('paused while the verifier is asked, keeps the Verdicts saved before, saves none from a late answer and sends nothing more', async () => {
    const pause = new AbortController();
    const saved: LectureJob[] = [];
    let requests = 0;
    let after = 0;
    let before = -1;
    const gateway = recordedGateway({
      'lecture.check': [listing],
      'factcheck.evidence': (req) => {
        if (pause.signal.aborted) after++;
        if (++requests === 2) {
          before = saved.at(-1)!.check!.verdicts.length;
          pause.abort();
        }
        return verify(req);
      },
    });
    await expect(checkAgainstHandout(session(), handout, { gateway, save: async (j) => void saved.push(j), signal: pause.signal })).rejects.toMatchObject({ name: 'AbortError' });
    expect(after).toBe(0);
    expect(saved.at(-1)!.check!.verdicts).toHaveLength(before);

    // Continue lists nothing again: no listing is left in this gateway.
    const retry = recordedGateway({ 'factcheck.evidence': verify });
    const done = await checkAgainstHandout(saved.at(-1)!, handout, { gateway: retry, save: async () => {} });
    expect(done.lecture!.flags.map((f) => f.id)).toEqual(['issue-1', 'flag-s1', 'flag-s5']);
  });

  it('paused while a statement the verifier left out is asked for again, keeps the first ask’s Verdicts, as after a failure (#416)', async () => {
    // The verifier leaves s4 out of the request for page 3, so it is asked for again; that second ask is stopped.
    const leaving = (req: GenerateRequest<unknown>) => ({ verdicts: verify(req).verdicts.filter((v) => !(v.claim === 's4' && texts(req).includes('claim s1'))) });
    const stopped = async (by: 'pause' | 'failure') => {
      const pause = new AbortController();
      const saved: LectureJob[] = [];
      let requests = 0;
      const gateway = recordedGateway({
        'lecture.check': [listing],
        'factcheck.evidence': (req) => {
          if (++requests === 2 && by === 'failure') throw new Error('The verifier went offline.');
          if (requests === 2) pause.abort();
          return leaving(req);
        },
      });
      const run = checkAgainstHandout(session(), handout, { gateway, save: async (j) => void saved.push(j), signal: pause.signal });
      await expect(run).rejects.toMatchObject(by === 'pause' ? { name: 'AbortError' } : { message: 'The verifier went offline.' });
      const job = saved.at(-1)!;
      // Continue: no listing is left in this gateway.
      const retry = recordedGateway({ 'factcheck.evidence': verify });
      await checkAgainstHandout(job, handout, { gateway: retry, save: async () => {} });
      return { kept: job.check!.verdicts.map((v) => v.claimId), logged: job.log.length, asked: retry.calls.map((c) => [...texts(c).matchAll(/claim (s\d+)/g)].map((m) => m[1]).join()) };
    };
    const afterFailure = await stopped('failure');
    expect(afterFailure).toMatchObject({ kept: ['s1'], asked: ['s2', 's4', 's5'] });
    expect(await stopped('pause')).toEqual(afterFailure);
  });

  it('asks again at once for a statement the verifier left out, flags it high when left out again, and asks no third time on a retry (#245)', async () => {
    const leaving = (req: GenerateRequest<unknown>) => ({ verdicts: verify(req).verdicts.filter((v) => v.claim !== 's2') });
    const gateway = recordedGateway({ 'lecture.check': [listing], 'factcheck.evidence': leaving });
    const done = await checkAgainstHandout(session(), handout, { gateway, save: async () => {} });
    expect(gateway.calls.map(texts).filter((t) => t.includes('claim s2'))).toHaveLength(2);
    expect(done.lecture!.flags.find((f) => f.id === 'flag-s2')).toMatchObject({ severity: 'high', message: expect.stringContaining('returned no verdict') });
    const retry = recordedGateway({ 'factcheck.evidence': verify });
    await checkAgainstHandout(done, handout, { gateway: retry, save: async () => {} });
    expect(retry.calls).toEqual([]);
  });

  it('pins an approved correction at the time it was said', async () => {
    const gateway = recordedGateway({ 'lecture.check': [listing], 'factcheck.evidence': verify });
    const done = await checkAgainstHandout(session(), handout, { gateway, save: async () => {} });
    const pinned = reviewLectureFlag(done, { flagId: 'flag-s1', decision: 'approve', reviewer: 'Tutor', at: '2026-12-06T10:00:00.000Z' });
    expect(pinnedCorrections(pinned)).toBe('📌 แก้ไขจากผู้สอน (Corrections)\n0:20 Lead inhibits ALA dehydratase and ferrochelatase.');
  });

  it('pins an edited correction written on two lines as one line at its time', async () => {
    const gateway = recordedGateway({ 'lecture.check': [listing], 'factcheck.evidence': verify });
    const done = await checkAgainstHandout(session(), handout, { gateway, save: async () => {} });
    const edited = reviewLectureFlag(done, { flagId: 'flag-s1', decision: 'edit', editedText: 'Lead inhibits ALA dehydratase\n  and ferrochelatase.', reviewer: 'Tutor', at: '2026-12-06T10:00:00.000Z' });
    expect(pinnedCorrections(edited)).toBe('📌 แก้ไขจากผู้สอน (Corrections)\n0:20 Lead inhibits ALA dehydratase and ferrochelatase.');
  });

  it('starts over against another handout, keeping none of the first check, its Flags or their Reviews', async () => {
    const first = await checkAgainstHandout(session(), handout, { gateway: recordedGateway({ 'lecture.check': [listing], 'factcheck.evidence': verify }), save: async () => {} });
    const reviewed = reviewLectureFlag(first, { flagId: 'flag-s1', decision: 'approve', reviewer: 'Tutor', at: '2026-12-06T10:00:00.000Z' });
    const other: LectureSource = { ...handout, id: 'src-2', name: 'porphyria-2.pdf' };
    const again = { statements: [{ time: '0:40', quote: 'AIP เกิดจาก PBG deaminase deficiency', claim: 'AIP is caused by PBG deaminase deficiency', pages: [2] }] };
    const fixes = { verdicts: [{ claim: 's1', verdict: 'contradicted', rationale: 'Page 2 names another enzyme.', quote: 'AIP: PBG deaminase deficiency', fix: 'AIP is PBG deaminase deficiency.' }] };
    const second = await checkAgainstHandout(reviewed, other, { gateway: recordedGateway({ 'lecture.check': [again], 'factcheck.evidence': [fixes] }), save: async () => {} });
    expect(second.check!.statements.map((s) => s.text)).toEqual(['AIP is caused by PBG deaminase deficiency']);
    expect(second.lecture!.flags.map((f) => [f.id, f.locator?.kind === 'time' && f.locator.start, f.evidence?.sourceId])).toEqual([['issue-1', 90, undefined], ['flag-s1', 40, 'src-2']]);
    expect(second.reviews).toEqual([]);
    expect(pinnedCorrections(second)).toBe('');
  });

  it('needs the lecture analysis first', async () => {
    const { lecture: _, ...bare } = session();
    await expect(checkAgainstHandout(bare, handout, { gateway: recordedGateway({}), save: async () => {} })).rejects.toThrow('analysis');
  });

  it('accepts bracketed timestamps copied from the transcript and emits the Flag with exact Locators', async () => {
    const gateway = recordedGateway({
      'lecture.check': [{ statements: [{ time: '[0:20]', quote: spoken, claim: 'Lead inhibits ALA synthase and ferrochelatase', pages: [3] }] }],
      'factcheck.evidence': verify,
    });
    const done = await checkAgainstHandout(session(), handout, { gateway, save: async () => {} });
    expect(gateway.calls.map((c) => c.role)).toEqual(['writer', 'verifier']);
    expect(done.lecture!.flags.filter((f) => f.origin === 'verifier')).toEqual([
      expect.objectContaining({
        id: 'flag-s1',
        severity: 'high',
        kind: 'contradicted',
        locator: { kind: 'time', sourceId: 'l1', start: 20, end: 28 },
        evidence: { kind: 'page', sourceId: 'src', page: 3 },
      }),
    ]);
    expect(LectureJob.parse(done)).toEqual(done);
  });

  it('drops a whitespace-only quote without calling the verifier', async () => {
    const gateway = recordedGateway({
      'lecture.check': [{ statements: [{ time: '0:20', quote: '   ', claim: 'Lead inhibits ALA synthase and ferrochelatase', pages: [3] }] }],
      'factcheck.evidence': verify,
    });
    const done = await checkAgainstHandout(session(), handout, { gateway, save: async () => {} });
    expect(gateway.calls.map((c) => c.role)).toEqual(['writer']);
    expect(done.check!.statements).toEqual([]);
    expect(done.lecture!.flags.filter((f) => f.origin === 'verifier')).toEqual([]);
  });

  it('drops an empty timestamp without calling the verifier', async () => {
    const gateway = recordedGateway({
      'lecture.check': [{ statements: [{ time: '', quote: spoken, claim: 'Lead inhibits ALA synthase and ferrochelatase', pages: [3] }] }],
      'factcheck.evidence': verify,
    });
    const done = await checkAgainstHandout(session(), handout, { gateway, save: async () => {} });
    expect(gateway.calls.map((c) => c.role)).toEqual(['writer']);
    expect(done.check!.statements).toEqual([]);
    expect(done.lecture!.flags.filter((f) => f.origin === 'verifier')).toEqual([]);
  });

  it('ignores a Verdict on a resumed statement with no cited pages', async () => {
    const resumed: LectureJob = {
      ...session(),
      check: {
        statements: [{ id: 's1', start: 20, end: 28, quote: spoken, text: 'Lead inhibits ALA synthase and ferrochelatase', pages: [] }],
        verdicts: [{ claimId: 's1', verdict: 'contradicted', model: 'google:gemini-4-carbon', rationale: 'Page 3 names ALA dehydratase.', quote: null, fix: null }],
      },
    };
    const gateway = recordedGateway({});
    const done = await checkAgainstHandout(resumed, handout, { gateway, save: async () => {} });
    expect(gateway.calls).toEqual([]);
    expect(done.lecture!.flags.filter((f) => f.origin === 'verifier')).toEqual([]);
    expect(LectureJob.parse(done)).toEqual(done);
  });
});

describe('files written before the tutor check', () => {
  it('still parse: a Lecture Job and its Lecture Format file from main', () => {
    const job = LectureJob.parse(mainJob);
    expect(job.check).toBeUndefined();
    const file = LectureFormat.parse(mainJob.lecture);
    expect(file.flags).toHaveLength(1);
    expect(file.flags[0]).not.toHaveProperty('evidence');
  });
});
