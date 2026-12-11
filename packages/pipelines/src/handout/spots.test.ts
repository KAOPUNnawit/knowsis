import { recordedGateway } from '@knowsis/ai';
import { describe, expect, it } from 'vitest';
import { unresolved } from '../references.ts';
import type { SpotItem } from '../spot/station.ts';
import { HandoutJob, runHandout } from './job.ts';
import type { PaperFile, PoolItem } from './papers.ts';
import { type PlacedStation, isMock, placeStations, splitStations, spotLabel, stationView } from './spots.ts';

const item = (number: string, options: string[], answer: string | null): SpotItem => ({ number, stem: `Identify structure ${number}`, options, answer });
const station = (page: number, ...items: SpotItem[]) => ({ page, items });
const key = (id: string, year: string, stations: PaperFile['stations']): PaperFile => ({ id, name: `${year} spot key.pdf`, path: '', year, kind: 'key', pages: [{ page: 1, text: '' }], stations });
const place = (files: PaperFile[], ...topics: Array<Array<number | null>>) => {
  const gateway = recordedGateway({ 'handout.spots': topics.map((list) => ({ stations: list.map((topic, i) => ({ station: i + 1, topic })) })) });
  return placeStations(gateway, { files, outline: '1. First\n2. Second', topicCount: 2 }).then((result) => ({ ...result, gateway }));
};

describe('placing a spot test’s stations', () => {
  const nerve = station(2, item('1', ['First nerve', 'Second nerve'], 'B'));
  const artery = station(3, item('2', ['First artery', 'Second artery'], 'A'));

  it('keeps the stations a topic teaches, named by their order in the key', async () => {
    const { placed, dropped, gateway } = await place([key('p1', 'AC79', [nerve, artery])], [null, 2]);
    expect(placed).toEqual([{ ...artery, file: 'p1', name: 'Spot 2', topic: 2, years: ['AC79'] }]);
    expect(dropped).toEqual([]);
    const asked = JSON.stringify(gateway.calls[0]!.content);
    expect(asked).toContain('Station 1');
    expect(asked).toContain('Answer: Second nerve');
  });

  it('makes no request without a spot test, and ignores a topic that does not exist', async () => {
    expect((await place([])).gateway.calls).toHaveLength(0);
    expect((await place([key('p1', 'AC79', [nerve, artery])], [0, 3])).placed).toEqual([]);
  });

  it('names each page of the key that could not be read, and counts it in the numbers of the stations after it', async () => {
    const { placed, dropped } = await place([{ ...key('p1', 'AC79', [station(2, ...nerve.items), station(4, ...artery.items)]), unread: [3] }], [1, null, 1]);
    expect(placed.map((s) => [s.page, s.name])).toEqual([[2, 'Spot 1'], [4, 'Spot 3']]);
    expect(dropped.map((d) => d.number)).toEqual(['on page 3']);
  });

  it('reports a station that the model left out of its reply', async () => {
    const { placed, dropped } = await place([key('p1', 'AC79', [nerve, artery])], [1]);
    expect(placed).toHaveLength(1);
    expect(dropped).toEqual([{ file: 'AC79 spot key.pdf', number: 'station 2', reason: 'The model did not say which topic teaches it.' }]);
  });

  it.each([
    ['mock spot 82 key.pdf', null, 'Mock spot 82'],
    ['AnswerKey_demoSPOT.pdf', null, 'Mock spot'],
    ['Demo Spot MDCU82.pdf', 'AC82', 'Mock spot 82'],
    ['mock spot test 2026.pdf', null, 'Mock spot'],
    ['MDCU82 mock spot key.pdf', 'AC82', 'Mock spot 82'],
    ['Spot mock AC82.pdf', 'AC82', 'Mock spot 82'],
    ['AC79 spot key.pdf', 'AC79', 'AC79'],
    ['spot key.pdf', null, null],
  ])('labels %s', (name, year, label) => {
    expect(spotLabel({ ...key('p1', 'AC79', []), name, year })).toBe(label);
  });

  it('takes no real exam for a mock because of where its folder and name meet', () => {
    expect(isMock({ ...key('p1', 'AC79', []), path: 'Anatomy/Demo', name: 'spot MDCU79 key.pdf' })).toBe(false);
    expect(isMock({ ...key('p1', 'AC79', []), path: 'Anatomy/Mock spot', name: 'key.pdf' })).toBe(true);
  });

  it('never counts a mock test as a year that asked a structure', async () => {
    const mock = { ...key('p2', 'AC82', [nerve]), name: 'mock spot 82.pdf', year: null };
    const { placed, merged } = await place([key('p1', 'AC79', [nerve]), mock], [1], [1]);
    expect(placed.map((s) => s.years)).toEqual([['AC79'], ['Mock spot 82']]);
    expect(merged).toBe(0);
    // A real exam's station comes before it.
    expect(splitStations(placed.toReversed(), []).onTopic.map((s) => s.years[0])).toEqual(['AC79', 'Mock spot 82']);
  });

  it('drops a station whose answer the key does not give, and says so', async () => {
    const { placed, dropped } = await place([key('p1', 'AC79', [station(2, nerve.items[0]!, item('2', ['A', 'B'], null))])], [1]);
    expect(placed).toEqual([]);
    expect(dropped).toEqual([{ file: 'AC79 spot key.pdf', number: 'station 1', reason: 'The key marks no single answer to one of its questions.' }]);
  });

  it('merges what two years asked alike onto the newer picture, and nothing else', async () => {
    const again = station(9, item('1', ['Second nerve.', 'Third nerve'], 'A'));
    const { placed, merged } = await place([key('p1', 'AC77', [nerve]), key('p2', 'AC81', [again]), key('p3', 'AC79', [artery])], [1], [1], [1]);
    expect(placed.map((s) => [s.file, s.name, s.years])).toEqual([['p2', 'Spot 1', ['AC81', 'AC77']], ['p3', 'Spot 1', ['AC79']]]);
    expect(merged).toBe(1);
    // A letter of the picture names no structure, so the same letter in two years is not the same question.
    const letter = station(4, item('3', ['A', 'B'], 'B'));
    expect((await place([key('p1', 'AC77', [letter]), key('p2', 'AC81', [letter])], [1], [1])).placed).toHaveLength(2);
    // Nor is the same answer to another question.
    const not = { ...again, items: [{ ...again.items[0]!, stem: 'Which nerve is NOT here?' }] };
    expect((await place([key('p1', 'AC77', [nerve]), key('p2', 'AC81', [not])], [1], [1])).placed).toHaveLength(2);
    // Nor are two stations of one year, or of two topics.
    expect((await place([key('p1', 'AC77', [nerve, nerve])], [1, 1])).placed).toHaveLength(2);
    expect((await place([key('p1', 'AC77', [nerve]), key('p2', 'AC81', [nerve])], [1], [2])).placed).toHaveLength(2);
  });
});

describe('where a station prints', () => {
  const at = (n: number, over: Partial<PlacedStation> = {}): PlacedStation => ({ file: 'p1', page: n, name: `Spot ${n}`, topic: 1, years: ['AC79'], items: [item('1', ['X1', 'X2'], 'A')], ...over });
  const ac = (topic: number): PoolItem => ({ id: 'ac-1', topic, stem: 'S', options: null, gloss: null, years: ['AC70'], keyAnswer: null, sources: [{ file: 'f', number: '1' }] });
  const pages = ({ onTopic, review }: ReturnType<typeof splitStations>) => [onTopic.map((s) => s.page), review.map((s) => s.page)];

  it('is its topic’s page for two stations, those asked in more years and then the newest first', () => {
    const stations = [at(1, { years: ['AC75'] }), at(2, { years: ['AC81'] }), at(3, { years: ['AC77', 'AC76'] }), at(4, { topic: 2, years: ['AC70'] })];
    expect(pages(splitStations(stations, []))).toEqual([[3, 2, 4], [1]]);
  });

  it('is a Spot review page once the topic has five past-paper and spot items', () => {
    const two = at(1, { items: [item('1', ['X1', 'X2'], 'A'), item('2', ['X1', 'X2'], 'A')] });
    expect(pages(splitStations([two], [ac(1), ac(1), ac(1)]))).toEqual([[1], []]);
    expect(pages(splitStations([two], [ac(1), ac(1), ac(1), ac(1)]))).toEqual([[], [1]]);
    expect(pages(splitStations([two], [ac(2), ac(2), ac(2), ac(2)]))).toEqual([[1], []]);
  });

  it('is a Spot review page for a station that would squeeze its page, so another may take its place', () => {
    expect(pages(splitStations([at(1), at(2), at(3)], [], ['p1-1']))).toEqual([[2, 3], [1]]);
  });

  it('shows the key’s own answer, and only the letter when the options are the picture’s letters', () => {
    const view = stationView(at(1, { items: [item('1', ['First', 'Second'], 'B'), item('2', ['A', 'B'], 'A')] }), { title: 'T', from: 4, to: 6 });
    expect(view).toEqual({
      id: 'p1-1', name: 'Spot 1', years: ['AC79'], pages: [4, 6],
      items: [
        { stem: 'Identify structure 1', options: ['First', 'Second'], answer: 'B', explanation: 'Second' },
        { stem: 'Identify structure 2', options: ['A', 'B'], answer: 'A', explanation: '' },
      ],
    });
  });
});

describe('the stations the papers Stage places (#369)', () => {
  it('sit only on topics the plan has, so the Job imports again once exported', async () => {
    const job = HandoutJob.parse({
      id: 'h-1', kind: 'handout', title: 'T', createdAt: '2026-12-07T00:00:00.000Z', done: ['inventory', 'plan'],
      source: { id: 'h-1', name: 'T.pdf', pageCount: 2, pages: [1, 2].map((p) => ({ page: p, text: '', landscape: true })) },
      numbering: { source: 'pages', labels: {}, unreadable: [], doubts: [] },
      plan: { lecture: null, topics: [{ title: 'One', from: 1, to: 1 }, { title: 'Two', from: 2, to: 2 }], skipped: [] },
      pages: [null, null],
      papers: [key('p1', 'AC79', [station(2, item('1', ['First nerve', 'Second nerve'], 'B')), station(3, item('2', ['First artery', 'Second artery'], 'A'))])],
    });
    const gateway = recordedGateway({ 'handout.spots': [{ stations: [{ station: 1, topic: 2 }, { station: 2, topic: 7 }] }] });
    const none = async () => new Uint8Array();
    const done = await runHandout(job, { gateway, pdf: none, image: none, save: async () => {} }, 'papers');
    expect(done.spots.map((s) => [s.name, s.topic])).toEqual([['Spot 1', 2]]);
    expect(unresolved(done)).toBeUndefined();
  });
});

describe('building a handout with stations', () => {
  const page = { sections: [{ heading: 'H', bullets: [{ text: 'A [[point]].', contrast: null, pages: [1] }] }], mnemonic: null, lookalike: null, usmle: null, diagram: null, checks: [{ stem: 'Q?', options: null, answer: 'A', explanation: 'E.', pages: [1] }], acKey: [] };
  const spot = (n: number, topic: number): PlacedStation => ({ file: 'p1', page: n, name: `Spot ${n}`, topic, years: ['AC79'], items: [item(String(n), ['First one', 'Second one'], 'A')] });
  const job = HandoutJob.parse({
    id: 'h-1', kind: 'handout', title: 'T', createdAt: '2026-12-07T00:00:00.000Z', done: ['inventory', 'plan', 'papers', 'pages'],
    source: { id: 'h-1', name: 'T.pdf', pageCount: 2, pages: [1, 2].map((p) => ({ page: p, text: '', landscape: true })) },
    numbering: { source: 'pages', labels: {}, unreadable: [], doubts: [] },
    plan: { lecture: null, topics: [{ title: 'One', from: 1, to: 1 }, { title: 'Two', from: 2, to: 2 }], skipped: [] },
    pages: [page, page],
    spots: [spot(1, 1), spot(2, 1), spot(3, 2)],
  });

  /** Lays pages out as a browser would: a page with more stations than `room` is set tighter. */
  const build = (room: number[], overflow = false, spots = job.spots, long = false) => {
    const measured: string[] = [];
    const measure = async (html: string) => {
      measured.push(html);
      const pages = html.split('<section class="page').slice(1);
      const tight = pages.map((p, i) => (p.match(/spotq first/g)?.length ?? 0) > (room[i] ?? 99));
      if (long) return { overflow: pages.flatMap((p, i) => (p.includes('<h1>Spot review') ? [i] : [])), diagramErrors: [], fit: pages.map(() => '10pt') };
      return { overflow: overflow ? tight.flatMap((t, i) => (t ? [i] : [])) : [], diagramErrors: [], fit: tight.map((t) => (t && !overflow ? '9pt' : '10pt')) };
    };
    const none = async () => new Uint8Array();
    return runHandout({ ...job, spots }, { gateway: recordedGateway({}), pdf: none, image: none, save: async () => {}, measure }, 'build').then((done) => ({ done, measured }));
  };

  it('leaves the stations that fit on their pages', async () => {
    const { done, measured } = await build([0, 2, 1]);
    expect(done.spotReview).toEqual([]);
    // Each page's own content was fitted first, with no station on it.
    expect(measured[0]).not.toContain('class="spotq');
  });

  it('moves a station that squeezes its page to the Spot review pages, and only that one', async () => {
    const { done } = await build([0, 1, 1]);
    expect(done.spotReview).toEqual(['p1-2']);
    expect(done.issues).toEqual([]);
  });

  it('flags a Spot review page that is too long, whose answers would be cut', async () => {
    const { done } = await build([], false, [spot(1, 1), spot(2, 1), spot(3, 1)], true);
    expect(done.issues).toEqual([{ stage: 'build', message: 'Handout page 4 (Spot review) is too long for one A4 page.' }]);
  });

  it('moves every station off a page with no room, and never asks the writer to shorten it', async () => {
    const { done } = await build([0, 0, 1], true);
    expect(done.spotReview).toEqual(['p1-2', 'p1-1']);
    expect(done.issues).toEqual([]);
    expect(done.pages).toEqual(job.pages);
  });
});
