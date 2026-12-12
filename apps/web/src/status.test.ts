import { CaseJob, DeckJob, HandoutJob, LectureJob, SpotJob, newCaseJob, newDeckJob, newHandoutJob, newLectureJob } from '@knowsis/pipelines';
import { describe, expect, it } from 'vitest';
import { jobStatus, runShare, statusWords, stoppedByYou } from './status.ts';

const source = { id: 's1', name: 'Heme.pdf', pageCount: 1, pages: [{ page: 1, text: 'Heme', landscape: true }] };
const at = '2026-12-08T10:00:00.000Z';
const flag = (id: string) => ({ id, origin: 'verifier', severity: 'medium', kind: 'unsupported', message: 'Slide 2 does not say this.' });
const approve = (flagId: string) => ({ flagId, decision: 'approve', reviewer: 'me', at });

const RUNNABLE = ['inventory', 'plan', 'papers', 'pages', 'build', 'factcheck'];
const handout = (extra: object = {}) => HandoutJob.parse({ ...newHandoutJob('h1', source), ...extra });
const deck = (extra: object = {}) => DeckJob.parse({ ...newDeckJob('d1', [source], { course: 'CVS I', brand: 'Peer' }), ...extra });
const lecture = (extra: object = {}) => LectureJob.parse({ ...newLectureJob({ id: 'l1', url: 'a.mp4', title: 'EP1', durationSec: 60 }), ...extra });
const kase = (extra: object = {}) => CaseJob.parse({ ...newCaseJob('c1', [source], { course: 'CVS I', text: 'A cold leg.' }), ...extra });
const spot = (extra: object = {}) =>
  SpotJob.parse({
    id: 'p1', kind: 'spot', createdAt: at, title: 'Mock', course: 'NS I', chapters: ['Neck'], sources: [source], done: [], written: [null],
    stations: [{ page: 2, number: 1, items: [{ number: '1', stem: 'Identify A', options: ['Artery', 'Vein'], answer: 'A' }] }],
    ...extra,
  });

describe('a running Job', () => {
  it('shows its step and how far it is through the whole Job, before anything else', () => {
    expect(jobStatus(handout({ done: ['inventory', 'plan', 'papers', 'pages', 'build'] }), { step: 'Checking claims: part 1 of 2', fraction: 0.5 })).toEqual({
      state: 'running',
      step: 'Checking claims: part 1 of 2',
      fraction: 5.5 / 6,
    });
    expect(jobStatus(deck(), { step: 'Starting…' })).toEqual({ state: 'running', step: 'Starting…', fraction: 0 });
  });
  it('is running when the step is an empty string, and over an earlier error', () => {
    expect(jobStatus(handout(), { step: '', error: 'old' }).state).toBe('running');
  });
});

describe('how far a run is through its whole Job', () => {
  it('counts each Stage the runner runs as an equal share, and of the Stage in flight what its step reported', () => {
    expect(runShare(deck({ done: ['plan', 'cards'] }), 0.5)).toBe(2.5 / 6);
    expect(runShare(kase({ done: ['web'] }))).toBe(1 / 5);
    expect(runShare(spot(), 0)).toBe(0);
  });

  // A fact-check's parts used to fill the bar from empty again, after the Stages before it had filled most of it.
  it('never goes back when a Stage ends and the next one starts', () => {
    const shares = [
      runShare(deck({ done: ['plan', 'cards', 'papers', 'answers'] }), 0.9),
      runShare(deck({ done: ['plan', 'cards', 'papers', 'answers', 'layers'] }), 0),
      runShare(deck({ done: ['plan', 'cards', 'papers', 'answers', 'layers'] }), 0.2),
    ];
    expect(shares).toEqual([...shares].sort((a, b) => a - b));
  });

  it('leaves out the handout Stages a person does, Review and Export, and counts the topic pages written', () => {
    // Only the plan's topics and the pages written count here, so the plan and pages are bare.
    const writing = { ...handout({ done: ['inventory', 'plan', 'papers'] }), plan: { topics: [{}, {}, {}, {}] }, pages: [{}, null, null, null] } as unknown as HandoutJob;
    expect(runShare(writing)).toBe((3 + 1 / 4) / 6);
    expect(runShare(handout({ done: ['inventory', 'plan', 'papers', 'pages', 'build'] }), 1)).toBe(1);
  });

  it('counts a run on a Job whose Stages are all done, such as a tutor check, by its own steps, and the Job whole once its last Stage ends', () => {
    expect(runShare(lecture({ done: ['transcribe', 'analyze'] }), 0.4)).toBe(0.4);
    expect(runShare(deck({ done: ['plan', 'cards', 'papers', 'answers', 'layers', 'factcheck'] }))).toBe(1);
    expect(runShare(lecture({ done: ['transcribe'] }), 0)).toBe(0.5);
  });

  it('keeps a step that reports more than its Stage inside the Stage', () => {
    expect(runShare(spot(), 3)).toBe(0.5);
  });
});

describe('a stopped Job', () => {
  it('keeps the reason, over a waiting plan and open Flags', () => {
    const job = handout({ done: ['inventory', 'plan'], flags: [flag('f1')] });
    expect(jobStatus(job, { error: 'The key was refused.' })).toEqual({ state: 'stopped', reason: 'The key was refused.' });
  });
});

describe('a handout', () => {
  it('waits for the plan to be approved once the plan Stage is done', () => {
    expect(jobStatus(handout({ done: ['inventory', 'plan'] }))).toEqual({ state: 'waiting', for: 'approve the topic plan' });
  });
  it('is paused with its Stages done of the total before the plan is done', () => {
    expect(jobStatus(handout({ done: ['inventory'] }))).toEqual({ state: 'paused', done: 1, of: 8 });
  });
  it('is paused after the plan is approved and Stages remain', () => {
    const approved = handout({ done: ['inventory', 'plan', 'papers'] });
    expect(jobStatus(approved)).toEqual({ state: 'paused', done: 3, of: 8 });
  });
  it('is in review when every runnable Stage is done, though review and export are not', () => {
    const job = handout({ done: RUNNABLE, flags: [flag('f1'), flag('f2')], reviews: [approve('f2')] });
    expect(jobStatus(job)).toEqual({ state: 'review', open: 1 });
  });
  it('is done when every runnable Stage is done and no Flag is open', () => {
    expect(jobStatus(handout({ done: RUNNABLE, flags: [flag('f1')], reviews: [approve('f1')] }))).toEqual({ state: 'done' });
    expect(jobStatus(handout({ done: RUNNABLE }))).toEqual({ state: 'done' });
  });
});

describe('a deck', () => {
  it('is paused with its Stages done of the total', () => {
    expect(jobStatus(deck({ done: ['plan', 'cards'] }))).toEqual({ state: 'paused', done: 2, of: 6 });
  });
  it('is in review with Flags that have no Review, then done', () => {
    const all = ['plan', 'cards', 'papers', 'answers', 'layers', 'factcheck'];
    expect(jobStatus(deck({ done: all, flags: [flag('f1')] }))).toEqual({ state: 'review', open: 1 });
    expect(jobStatus(deck({ done: all, flags: [flag('f1')], reviews: [approve('f1')] }))).toEqual({ state: 'done' });
  });
});

describe('a lecture', () => {
  const format = (flags: object[]) => ({
    version: 1,
    source: { title: 'EP1', durationSec: 60, language: 'th' },
    segments: [{ start: 0, end: 5, text: 'Heme' }],
    chapters: [{ start: 0, title: 'Intro' }],
    summary: { overview: 'Heme.', bullets: [{ text: 'Iron', start: 0 }] },
    quiz: [],
    flags,
    provenance: { models: { transcriber: 'gemini-flash' }, createdAt: at },
  });
  const analysed = ['transcribe', 'analyze'];
  it('is paused after one of its two Stages', () => {
    expect(jobStatus(lecture({ done: ['transcribe'] }))).toEqual({ state: 'paused', done: 1, of: 2 });
  });
  it('is done with no Flags, and in review with the Flags of its Lecture Format that have no Review', () => {
    expect(jobStatus(lecture({ done: analysed, lecture: format([]) }))).toEqual({ state: 'done' });
    const flags = [flag('f1'), flag('f2')];
    expect(jobStatus(lecture({ done: analysed, lecture: format(flags) }))).toEqual({ state: 'review', open: 2 });
    expect(jobStatus(lecture({ done: analysed, lecture: format(flags), reviews: [approve('f1'), approve('f2')] }))).toEqual({ state: 'done' });
  });
});

describe('a case', () => {
  it('is paused, in review and done', () => {
    expect(jobStatus(kase({ done: ['web'] }))).toEqual({ state: 'paused', done: 1, of: 5 });
    const all = ['web', 'plan', 'flow', 'slides', 'factcheck'];
    expect(jobStatus(kase({ done: all, flags: [flag('f1'), flag('f2')] }))).toEqual({ state: 'review', open: 2 });
    expect(jobStatus(kase({ done: all, flags: [flag('f1')], reviews: [approve('f1')] }))).toEqual({ state: 'done' });
  });
});

describe('a spot test', () => {
  it('is paused, in review and done', () => {
    expect(jobStatus(spot({ done: ['write'] }))).toEqual({ state: 'paused', done: 1, of: 2 });
    const all = ['write', 'factcheck'];
    expect(jobStatus(spot({ done: all, flags: [flag('f1')] }))).toEqual({ state: 'review', open: 1 });
    expect(jobStatus(spot({ done: all, flags: [flag('f1')], reviews: [approve('f1')] }))).toEqual({ state: 'done' });
  });
});

describe('a Job the person stopped', () => {
  const stopped = '2026-12-11T10:00:00.000Z';
  it('says it was stopped by the person, over a waiting plan, after a run in flight or a failure', () => {
    expect(jobStatus(deck({ done: ['plan'], stopped }))).toEqual({ state: 'stopped', reason: 'Stopped by you', by: 'person' });
    expect(jobStatus(handout({ done: ['inventory', 'plan'], stopped }))).toEqual({ state: 'stopped', reason: 'Stopped by you', by: 'person' });
    expect(jobStatus(spot({ stopped }), { step: 'Starting…' }).state).toBe('running');
    expect(jobStatus(kase({ stopped }), { error: 'The key was refused.' })).toEqual({ state: 'stopped', reason: 'The key was refused.' });
  });
  it('is in review or done once no Stage is left, as a mark from a finished run does not hold it back', () => {
    expect(jobStatus(lecture({ done: ['transcribe', 'analyze'], stopped }))).toEqual({ state: 'done' });
  });
  it('is one rule for every reader: stopped while a Stage is left, and not once none is', () => {
    expect(stoppedByYou(deck({ done: ['plan'], stopped }))).toBe(true);
    expect(stoppedByYou(handout({ done: ['inventory', 'plan'], stopped }))).toBe(true);
    expect(stoppedByYou(deck({ done: ['plan'] }))).toBe(false);
    expect(stoppedByYou(lecture({ done: ['transcribe', 'analyze'], stopped }))).toBe(false);
    expect(stoppedByYou(handout({ done: RUNNABLE, stopped }))).toBe(false);
  });
  it('reads as none in a Job saved before Stop, and when the mark is not a time', () => {
    expect(deck().stopped).toBeUndefined();
    expect(lecture({ stopped: 'yes' }).stopped).toBeUndefined();
    expect(handout({ stopped }).stopped).toBe(stopped);
  });
});

describe('what a status says', () => {
  it('names a part-way Job by its Stages done, as nobody may have paused it, and a stopped one as stopped by the person', () => {
    expect(statusWords({ state: 'paused', done: 2, of: 6 })).toEqual({ note: '2 of 6', words: '2 of 6 Stages done' });
    expect(statusWords(jobStatus(deck())).words).toBe('0 of 6 Stages done');
    expect(statusWords({ state: 'stopped', reason: 'Stopped by you', by: 'person' })).toEqual({ note: 'Stopped', words: 'Stopped by you' });
    expect(statusWords({ state: 'stopped', reason: 'No credit.' })).toEqual({ note: 'Stopped', tone: 'bad', words: 'Stopped: No credit.' });
  });
});
