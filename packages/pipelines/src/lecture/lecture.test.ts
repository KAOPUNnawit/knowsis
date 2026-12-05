import { GatewayError, type GenerateRequest, recordedGateway } from '@synapse/ai';
import { LectureFormat } from '@synapse/core';
import { describe, expect, it } from 'vitest';
import type { LectureAnalysis } from './analyze.ts';
import { type LectureJob, fileLectureJob, lectureDescription, newLectureJob, pinnedCorrections, reviewLectureFlag, runLecture, toVtt } from './job.ts';
import { checkLectureLink, youtubeId } from './link.ts';
import { transcribeWindow, windows } from './transcribe.ts';

const URL_ = 'https://www.youtube.com/watch?v=QYNaUkXtS-E';
const analysis: LectureAnalysis = {
  title: 'CVS EP.1 สรีรวิทยา',
  overview: 'ติว excitability ของ cardiac muscle',
  topics: [
    { start: '00:00:00', end: '00:10:00', title: 'Intro', summary: 'แนะนำ', subtopics: [] },
    { start: '00:10:00', end: '00:20:00', title: 'Electrolytes', summary: 'K และ Ca', subtopics: [{ time: '00:15:05', title: 'Calcium' }] },
    { start: '00:20:00', end: '00:24:00', title: 'ECG', summary: 'QT', subtopics: [] },
  ],
  youtube: { intro: 'ติว CVS: excitability <ของ> cardiac muscle', chapters: [{ time: '00:00:00', title: 'Intro' }, { time: '00:10:01', title: 'Electrolytes' }, { time: '00:20:00', title: 'ECG' }], hashtags: ['CVS', 'MDCU82'] },
  issues: [
    { time: '00:15:05', type: 'factual_error', severity: 'medium', quote: 'hypercalcemia ก็จะ block excitability เหมือน hyperkalemia', problem: 'Ca ไม่ได้ทำแบบ K', correction: 'Ca²⁺ ทำให้ threshold potential สูงขึ้น excitability จึงลดลง' },
    { time: '01:30:00', type: 'unclear', severity: 'low', quote: 'นอกช่วง', problem: 'เวลาไม่มีใน transcript', correction: 'ข้าม' },
  ],
  summary: [{ text: 'Ca²⁺ raises the threshold potential', time: '00:15:05' }],
  quiz: [
    { question: 'Which change raises the threshold potential?', options: ['Hyperkalemia', 'Hypercalcemia', 'Hypokalemia', 'Hyponatremia'], answer: 'B', explanation: 'Calcium raises the threshold.', start: '00:15:05', end: '00:16:00' },
    { question: 'Nowhere?', options: ['A', 'B'], answer: 'A', explanation: 'No.', start: '02:00:00', end: '02:01:00' },
  ],
};
const transcriptFor = (req: GenerateRequest<unknown>) => {
  const video = req.content.find((p) => p.type === 'video') as { start: number };
  return video.start === 0
    ? { segments: [{ start: 0, end: 5, text: 'สวัสดีครับ' }, { start: 600, end: 610, text: 'electrolyte แต่ละตัว' }, { start: 600, end: 610, text: 'electrolyte แต่ละตัว' }, { start: 605, end: 612, text: 'K⁺ ก่อน' }] }
    : { segments: [{ start: 5, end: 12, text: 'hypercalcemia ก็จะ block excitability เหมือน hyperkalemia' }, { start: 300, end: 305, text: 'QT ยาวขึ้น' }] };
};

describe('YouTube links', () => {
  it.each([
    ['https://youtu.be/QYNaUkXtS-E', 'QYNaUkXtS-E'],
    ['https://www.youtube.com/watch?v=QYNaUkXtS-E&t=39m31s', 'QYNaUkXtS-E'],
    ['https://m.youtube.com/live/QYNaUkXtS-E', 'QYNaUkXtS-E'],
    ['https://drive.google.com/file/d/abc/view', undefined],
  ])('reads %s', (link, id) => expect(youtubeId(link)).toBe(id));

  it('tells a private video and a missing one apart before any model runs', async () => {
    const status = (code: number) => (async () => new Response('{}', { status: code })) as unknown as typeof fetch;
    expect(await checkLectureLink(URL_, status(401))).toMatchObject({ ok: false, message: expect.stringContaining('private') });
    expect(await checkLectureLink(URL_, status(404))).toMatchObject({ ok: false, message: expect.stringContaining('no public video') });
    expect(await checkLectureLink('https://drive.google.com/file/d/abc/view')).toMatchObject({ ok: false, message: expect.stringContaining('Companion') });
    const ok = (async () => new Response(JSON.stringify({ title: 'CVS EP.1', author_name: 'Academic MDCU82' }))) as unknown as typeof fetch;
    expect(await checkLectureLink(URL_, ok)).toEqual({ ok: true, videoId: 'QYNaUkXtS-E', url: URL_, title: 'CVS EP.1', channel: 'Academic MDCU82' });
  });
});

describe('transcription', () => {
  it('splits a long recording into fifteen-minute windows', () => {
    expect(windows(5892).map((w) => [w.start, w.end])).toEqual([[0, 900], [900, 1800], [1800, 2700], [2700, 3600], [3600, 4500], [4500, 5400], [5400, 5892]]);
  });

  it('moves window times onto the whole video and drops repeated lines', async () => {
    const gateway = recordedGateway({ 'lecture.transcribe': transcriptFor });
    const { segments } = await transcribeWindow(gateway, { url: URL_, window: { start: 900, end: 1500 } });
    expect(segments.map((s) => s.start)).toEqual([905, 1200]);
    const first = await transcribeWindow(gateway, { url: URL_, window: { start: 0, end: 900 } });
    expect(first.segments.map((s) => s.text)).toEqual(['สวัสดีครับ', 'electrolyte แต่ละตัว', 'K⁺ ก่อน']);
    expect(gateway.calls[0]!.content[0]).toEqual({ type: 'video', url: URL_, start: 900, end: 1500, audioOnly: true });
    expect(gateway.calls[0]!.role).toBe('transcriber');
  });
});

describe('Lecture Job', () => {
  const job = () => newLectureJob({ id: 'l1', url: URL_, videoId: 'QYNaUkXtS-E', title: 'CVS EP.1', durationSec: 1500 });

  it('saves after every window, resumes, and writes a valid Lecture Format file', async () => {
    const saved: LectureJob[] = [];
    const gateway = recordedGateway({ 'lecture.transcribe': transcriptFor, 'lecture.analyze': [analysis] });
    const halfway = { ...job(), windowsDone: 1, segments: transcriptFor({ content: [{ type: 'video', url: URL_, start: 0 }] } as never).segments.slice(0, 2) };
    const done = await runLecture(halfway, { gateway, save: async (j) => void saved.push(j) });
    expect(gateway.calls.filter((c) => c.task === 'lecture.transcribe')).toHaveLength(1);
    expect(saved.map((j) => j.windowsDone)).toEqual([2, 2, 2]);
    const lecture = LectureFormat.parse(done.lecture);
    expect(lecture.quiz).toHaveLength(1);
    expect(lecture.quiz[0]!.anchor.start).toBe(905);
    expect(lecture.flags).toHaveLength(1);
    expect(lecture.flags[0]).toMatchObject({ origin: 'lecture-check', kind: 'factual_error', locator: { kind: 'time', start: 905 } });
    expect(lecture.chapters.map((c) => c.start)).toEqual([0, 600, 1200]);
  });

  it('explains that only public videos work when Gemini cannot open the first window', async () => {
    const gateway = {
      calls: [],
      async generate() {
        throw new GatewayError('unknown', 'Google Gemini returned an error (400).', 'google');
      },
    };
    await expect(runLecture(job(), { gateway, save: async () => {} })).rejects.toThrow(/reads only public YouTube videos/);
  });

  it('pins an approved correction into the description and leaves dismissed ones out', async () => {
    const gateway = recordedGateway({ 'lecture.transcribe': transcriptFor, 'lecture.analyze': [analysis] });
    let done = await runLecture(job(), { gateway, save: async () => {} });
    expect(pinnedCorrections(done)).toBe('');
    done = reviewLectureFlag(done, { flagId: 'issue-1', decision: 'approve', reviewer: 'Tutor', at: '2026-12-05T10:00:00.000Z' });
    const text = lectureDescription(done);
    expect(text).toContain('📌 แก้ไขจากผู้สอน (Corrections)\n15:05 Ca²⁺ ทำให้ threshold potential สูงขึ้น');
    expect(text.indexOf('Corrections')).toBeLessThan(text.indexOf('⏱️ Chapters'));
    expect(text).not.toMatch(/[<>]/);
    expect(lectureDescription(reviewLectureFlag(done, { flagId: 'issue-1', decision: 'reject', reviewer: 'Tutor', at: '2026-12-05T10:01:00.000Z' }))).not.toContain('Corrections');
  });

  it('analyses a file transcribed on this computer without calling the transcriber', async () => {
    const segments = transcriptFor({ content: [{ type: 'video', url: URL_, start: 900 }] } as never).segments.map((s) => ({ ...s, start: s.start + 900, end: s.end + 900 }));
    const gateway = recordedGateway({ 'lecture.analyze': [analysis] });
    const job = fileLectureJob({ id: 'f1', name: 'CVS EP.1.mp4', durationSec: 1500, segments, backend: 'faster-whisper-cpu' });
    const done = await runLecture(job, { gateway, save: async () => {} });
    expect(gateway.calls.map((c) => c.task)).toEqual(['lecture.analyze']);
    const lecture = LectureFormat.parse(done.lecture);
    expect(lecture.source.url).toBeUndefined();
    expect(lecture.provenance.models.transcriber).toBe('companion:faster-whisper-cpu');
  });

  it('writes captions as WebVTT', () => {
    expect(toVtt([{ start: 905, end: 912, text: 'hypercalcemia' }])).toBe('WEBVTT\n\n00:15:05.000 --> 00:15:12.000\nhypercalcemia\n');
  });
});
