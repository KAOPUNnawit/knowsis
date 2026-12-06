import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type Gateway, GatewayError, type GenerateRequest, recordedGateway } from '@knowsis/ai';
import { LectureFormat } from '@knowsis/core';
import { LectureJob, type LectureAnalysis } from '@knowsis/pipelines';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { main } from './main.ts';

const LINK = 'https://youtu.be/QYNaUkXtS-E';
const KEYS = { GEMINI_API_KEY: 'g', ANTHROPIC_API_KEY: 'a' };

const analysis: LectureAnalysis = {
  title: 'CVS EP.1',
  overview: 'ติว excitability ของ cardiac muscle',
  topics: [
    { start: '00:00:00', end: '00:10:00', title: 'Intro', summary: 'แนะนำ', subtopics: [] },
    { start: '00:10:00', end: '00:20:00', title: 'Electrolytes', summary: 'K และ Ca', subtopics: [] },
    { start: '00:20:00', end: '00:25:00', title: 'ECG', summary: 'QT', subtopics: [] },
  ],
  youtube: { intro: 'ติว CVS', chapters: [{ time: '00:00:00', title: 'Intro' }, { time: '00:10:01', title: 'Electrolytes' }, { time: '00:20:00', title: 'ECG' }], hashtags: ['CVS'] },
  issues: [{ time: '00:15:05', type: 'factual_error', severity: 'medium', quote: 'hypercalcemia ก็จะ block excitability เหมือน hyperkalemia', problem: 'Ca ไม่ได้ทำแบบ K', correction: 'Ca²⁺ ทำให้ threshold potential สูงขึ้น' }],
  summary: [{ text: 'Ca²⁺ raises the threshold potential', time: '00:15:05' }],
  quiz: [{ question: 'Which change raises the threshold potential?', options: ['Hyperkalemia', 'Hypercalcemia', 'Hypokalemia'], answer: 'B', explanation: 'Calcium raises it.', start: '00:15:05', end: '00:16:00' }],
  glossary: [],
};
/** What the transcriber says for each 15-minute window of the 25-minute recording. */
const transcript = (req: GenerateRequest<unknown>) =>
  (req.content.find((p) => p.type === 'video') as { start: number }).start === 0
    ? { segments: [{ start: 0, end: 5, text: 'สวัสดีครับ' }, { start: 600, end: 610, text: 'electrolyte แต่ละตัว' }] }
    : { segments: [{ start: 5, end: 12, text: 'hypercalcemia ก็จะ block excitability เหมือน hyperkalemia' }] };
const recorded = () => recordedGateway({ 'lecture.transcribe': transcript, 'lecture.analyze': [analysis] });
const oembed = (status = 200) => async () => new Response(JSON.stringify({ title: 'CVS EP.1', author_name: 'Academic MDCU82' }), { status });

let out: string;
let said: string[];
beforeEach(() => {
  out = mkdtempSync(join(tmpdir(), 'knowsis-cli-'));
  said = [];
  vi.spyOn(console, 'log').mockImplementation((text) => void said.push(String(text)));
  vi.spyOn(console, 'error').mockImplementation((text) => void said.push(String(text)));
  vi.stubGlobal('fetch', oembed());
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const run = (args: string[], gateway?: Gateway, env: Record<string, string> = KEYS) => main([...args, '--out', out], env, gateway);
const youtube = (gateway: Gateway) => run([LINK, '--duration', '25:00'], gateway);
const lectureFile = () => LectureFormat.parse(JSON.parse(readFileSync(join(out, 'QYNaUkXtS-E.lecture.json'), 'utf8')));

describe('a YouTube link', () => {
  it('writes a valid Lecture Format file next to its Job file, and prints where', async () => {
    const gateway = recorded();
    expect(await youtube(gateway)).toBe(0);
    const lecture = lectureFile();
    expect(lecture.source).toMatchObject({ title: 'CVS EP.1', url: 'https://www.youtube.com/watch?v=QYNaUkXtS-E', durationSec: 1500 });
    expect(lecture.chapters.map((c) => c.start)).toEqual([0, 600]);
    expect(lecture.flags).toHaveLength(1);
    expect(gateway.calls.map((c) => c.task)).toEqual(['lecture.transcribe', 'lecture.transcribe', 'lecture.analyze']);
    expect(LectureJob.parse(JSON.parse(readFileSync(join(out, 'QYNaUkXtS-E.job.json'), 'utf8'))).done).toEqual(['transcribe', 'analyze']);
    expect(said.at(-1)).toBe(join(out, 'QYNaUkXtS-E.lecture.json'));
  });

  it('makes no model call and no request when its Job is already finished', async () => {
    await youtube(recorded());
    const again = recorded();
    const fetched = vi.fn(oembed());
    vi.stubGlobal('fetch', fetched);
    expect(await run([LINK], again)).toBe(0);
    expect(again.calls).toHaveLength(0);
    expect(fetched).not.toHaveBeenCalled();
    expect(lectureFile().flags).toHaveLength(1);
  });

  it('resumes a run that stopped after the first window without paying for it again', async () => {
    const first = recorded();
    const stopsAtSecond: Gateway = {
      generate: async (request) => {
        if (first.calls.length === 1) throw new GatewayError('rate-limit', 'Google Gemini is busy. Try again in a minute.', 'google');
        return first.generate(request);
      },
    };
    expect(await youtube(stopsAtSecond)).toBe(1);
    expect(said.at(-1)).toBe('Google Gemini is busy. Try again in a minute.');
    expect(existsSync(join(out, 'QYNaUkXtS-E.lecture.json'))).toBe(false);
    expect(LectureJob.parse(JSON.parse(readFileSync(join(out, 'QYNaUkXtS-E.job.json'), 'utf8'))).windowsDone).toBe(1);

    const second = recorded();
    expect(await run([LINK], second)).toBe(0);
    expect(second.calls.map((c) => [c.task, (c.content[0] as { start?: number }).start])).toEqual([['lecture.transcribe', 900], ['lecture.analyze', undefined]]);
    expect(lectureFile().segments.map((s) => s.text)).toContain('hypercalcemia ก็จะ block excitability เหมือน hyperkalemia');
  });
});

describe('a media file', () => {
  const segments = [{ start: 0, end: 5, text: 'สวัสดีครับ' }, { start: 905, end: 912, text: 'hypercalcemia ก็จะ block excitability เหมือน hyperkalemia' }];

  it('is transcribed by the Companion on this computer, and only the analysis is paid for', async () => {
    const file = join(out, 'CVS EP.1.mp4');
    writeFileSync(file, 'not really a video');
    const sent: FormData[] = [];
    const companion = vi.fn(async (url: string | URL, init?: RequestInit) => {
      if (String(url).endsWith('/health')) return Response.json({ ok: true });
      if (init?.method === 'POST') return sent.push(init.body as FormData), Response.json({ id: 'j1' });
      return Response.json({ status: 'done', progress: 1, message: 'Done', backend: 'faster-whisper-cpu', segments, title: null, durationSec: null });
    });
    vi.stubGlobal('fetch', companion);

    const gateway = recordedGateway({ 'lecture.analyze': [analysis] });
    expect(await main([file, '--out', out], KEYS, gateway)).toBe(0);
    expect(sent.map((form) => form.get('path'))).toEqual([file]);
    expect(said.at(-1)).toMatch(/CVS EP\.1-[0-9a-f]{8}\.lecture\.json$/);
    const lecture = LectureFormat.parse(JSON.parse(readFileSync(said.at(-1)!, 'utf8')));
    expect(lecture).toMatchObject({ source: { title: 'CVS EP.1', durationSec: 912 }, provenance: { models: { transcriber: 'companion:faster-whisper-cpu' } } });
    expect(gateway.calls.map((c) => c.task)).toEqual(['lecture.analyze']);

    expect(await main([file, '--out', out], KEYS, gateway)).toBe(0);
    expect(gateway.calls).toHaveLength(1);
    expect(companion).toHaveBeenCalledTimes(3);
  });

  it('gives two files of the same name in different folders a Lecture Format file each', async () => {
    const files = ['week1', 'week2'].map((week) => {
      mkdirSync(join(out, week));
      writeFileSync(join(out, week, 'lecture.mp4'), week);
      return join(out, week, 'lecture.mp4');
    });
    const sent: FormData[] = [];
    vi.stubGlobal('fetch', async (url: string | URL, init?: RequestInit) => {
      if (String(url).endsWith('/health')) return Response.json({ ok: true });
      if (init?.method === 'POST') return sent.push(init.body as FormData), Response.json({ id: `j${sent.length}` });
      return Response.json({ status: 'done', progress: 1, message: 'Done', backend: 'faster-whisper-cpu', segments, title: null, durationSec: null });
    });
    const gateway = recordedGateway({ 'lecture.analyze': [analysis, analysis] });
    const written: string[] = [];
    for (const file of files) {
      expect(await main([file, '--out', out], KEYS, gateway)).toBe(0);
      written.push(said.at(-1)!);
    }
    expect(sent.map((form) => form.get('path'))).toEqual(files);
    expect(gateway.calls.map((c) => c.task)).toEqual(['lecture.analyze', 'lecture.analyze']);
    expect(new Set(written).size).toBe(2);
    for (const path of written) expect(LectureFormat.safeParse(JSON.parse(readFileSync(path, 'utf8'))).success).toBe(true);
  });

  it('stops with the Companion’s answer when the Companion no longer knows the job, instead of waiting forever', async () => {
    const file = join(out, 'week1.mp4');
    writeFileSync(file, 'not really a video');
    vi.stubGlobal('fetch', async (url: string | URL, init?: RequestInit) => {
      if (String(url).endsWith('/health')) return Response.json({ ok: true });
      if (init?.method === 'POST') return Response.json({ id: 'j1' });
      return Response.json({ detail: 'No such job.' }, { status: 404 });
    });
    const gateway = recorded();
    expect(await main([file, '--out', out], KEYS, gateway)).toBe(1);
    expect(said.at(-1)).toMatch(/No such job/);
    expect(gateway.calls).toHaveLength(0);
  });
});

describe('what it says when it cannot start', () => {
  const unreadable = () => writeFileSync(join(out, 'QYNaUkXtS-E.job.json'), '{"half a Job');
  it.each<[string, string[], (() => void) | undefined, RegExp]>([
    ['no input', [], undefined, /^Usage: pnpm lecture/],
    ['neither a link nor a file', ['missing.mp4'], undefined, /missing.mp4 is not a link or a file on this computer/],
    ['a YouTube link with no length', [LINK], undefined, /Say how long the video is, for example --duration 1:38:05/],
    ['a length that is not one', [LINK, '--duration', 'long'], undefined, /--duration long is not a length/],
    ['a Preset that does not exist', [LINK, '--duration', '5:00', '--preset', 'cheap'], undefined, /No Preset cheap. Pick one of: best, balanced/],
    ['a Job file it cannot read', [LINK, '--duration', '5:00'], unreadable, /QYNaUkXtS-E.job.json is not a lecture Job this version can read. Delete it/],
    ['a private video', [LINK, '--duration', '5:00'], () => vi.stubGlobal('fetch', oembed(401)), /This video is private/],
  ])('says so for %s, and calls no model', async (_, args, setup, message) => {
    setup?.();
    const gateway = recorded();
    expect(await run(args, gateway)).toBe(1);
    expect(said.at(-1)).toMatch(message);
    expect(gateway.calls).toHaveLength(0);
  });

  it('refuses a --duration that differs from the one its Job was started with, and calls no model', async () => {
    await youtube(recorded());
    const again = recorded();
    expect(await run([LINK, '--duration', '1:00:00'], again)).toBe(1);
    expect(said.at(-1)).toMatch(/QYNaUkXtS-E\.job\.json was started with a length of 25:00\. Delete it to start this lecture again with 1:00:00/);
    expect(again.calls).toHaveLength(0);
    expect(lectureFile().source.durationSec).toBe(1500);
  });

  it('points at the Companion command when a file needs it and it is not running', async () => {
    const file = join(out, 'week1.mp4');
    writeFileSync(file, 'not really a video');
    vi.stubGlobal('fetch', async () => Promise.reject(new TypeError('fetch failed')));
    const gateway = recorded();
    expect(await main([file, '--out', out], KEYS, gateway)).toBe(1);
    expect(said.at(-1)).toMatch(/needs the Companion, and it is not running.*cd companion && uv run knowsis-companion serve/);
    expect(readdirSync(out)).toEqual(['week1.mp4']);
  });

  it.each([
    ['the transcriber’s key', {}, 'GEMINI_API_KEY'],
    ['the writer’s key', { GEMINI_API_KEY: 'g' }, 'ANTHROPIC_API_KEY'],
  ])('names the variable to set when %s is missing, before any request', async (_, env, name) => {
    const fetched = vi.fn(oembed());
    vi.stubGlobal('fetch', fetched);
    expect(await run([LINK, '--duration', '25:00'], undefined, env)).toBe(1);
    expect(said.at(-1)).toBe(`Set ${name} in .env or the environment (.env.example lists the names).`);
    expect(fetched).not.toHaveBeenCalled();
    expect(existsSync(join(out, 'QYNaUkXtS-E.job.json'))).toBe(false);
  });
});
