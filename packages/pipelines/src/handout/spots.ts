import type { Answer, Gateway } from '@knowsis/ai';
import type { StationView } from '@knowsis/engines';
import { z } from 'zod';
import { type SpotItem, SpotStation } from '../spot/station.ts';
import { type PaperFile, type PoolItem, YEAR, sameText } from './papers.ts';
import type { Topic } from './plan.ts';

const MOCK = /^Mock spot( \d{2})?$/;

/** A spot test that a "mock spot" or "demo spot", either way round, in its name or folder says is no past exam. */
export const isMock = (file: PaperFile) => /(?:mock|demo)[\s_-]*spot|spot[\s_-]*(?:test[\s_-]*)?(?:mock|demo)/i.test(`${file.path}/${file.name}`);

/** What the handout calls a spot test: its exam's year, or "Mock spot 82" for a "mock spot 82.pdf". Null when its name gives neither. */
export function spotLabel(file: PaperFile): string | null {
  if (!isMock(file)) return file.year;
  const [, year] = /(?:spot|mdcu|md|ac|ps)[\s_-]*(\d{2})(?!\d)/i.exec(`${file.path}/${file.name}`) ?? [];
  return year ? `Mock spot ${year}` : 'Mock spot';
}

/** A spot station that one of the lecture's topics teaches. Its questions, answers and picture are the key's own. */
export const PlacedStation = SpotStation.extend({
  /** The PaperFile whose page is its picture. */
  file: z.string().min(1),
  /** As the handout names it: "Spot 5", by its order in the key. */
  name: z.string().min(1),
  topic: z.number().int().positive(),
  /** The year its picture comes from, then every other year that asked the same; a mock test's label stands alone. */
  years: z.array(z.string().regex(YEAR).or(z.string().regex(MOCK))).min(1),
});
export type PlacedStation = z.infer<typeof PlacedStation>;

/** What a station's picture is called wherever the handout shows it. */
export const stationId = (file: string, page: number) => `${file}-${page}`;

const LETTERS = 'ABCDEFGH';
const answerText = (item: SpotItem) => item.options[LETTERS.indexOf(item.answer ?? '')] ?? '';
/** Options that are only the picture's letters (A, B, C) name no structure. */
const named = (item: SpotItem) => answerText(item).length > 1;
/** For ranking, newest first: a mock test comes after every real one. */
const yearOf = (year: string) => (MOCK.test(year) ? 0 : Number(/\d{2}/.exec(year)![0]));

const Placements = z.object({ stations: z.array(z.object({ station: z.number().int(), topic: z.number().int().nullable() })) });

const SYSTEM = `You place the stations of an anatomy or histology spot test on the topics of one lecture's handout.
- Each station shows a picture and asks the questions listed; the official answer to each is given.
- topic: the number of the topic that teaches the structures the station's answers name.
- A spot test covers a whole block, so most stations belong to other lectures. Give null for a station that no topic here teaches.
- Return every station once.`;

/** Asks which topic teaches each station, then merges the stations that different years asked alike. */
export async function placeStations(
  gateway: Gateway,
  input: { files: PaperFile[]; outline: string; topicCount: number },
): Promise<{ placed: PlacedStation[]; dropped: Array<{ file: string; number: string; reason: string }>; merged: number; answers: Answer<unknown>[] }> {
  const all: PlacedStation[] = [];
  const dropped: Array<{ file: string; number: string; reason: string }> = [];
  const answers: Answer<unknown>[] = [];
  for (const file of input.files) {
    dropped.push(...(file.unread ?? []).map((page) => ({ file: file.name, number: `on page ${page}`, reason: 'The page could not be read for certain, or has no picture.' })));
    if (!file.stations?.length) continue;
    // A page that could not be read is still a station of the key, so it counts.
    const order = [...file.stations.map((s) => s.page), ...(file.unread ?? [])].sort((a, b) => a - b);
    const stations = file.stations.map((station) => ({ ...station, number: order.indexOf(station.page) + 1 }));
    const list = stations.map(({ number, items }) => `Station ${number}\n${items.map((item) => `- ${item.stem} Options: ${item.options.join(' / ')}. Answer: ${answerText(item) || 'not given'}`).join('\n')}`);
    const answer = await gateway.generate({
      role: 'planner',
      task: 'handout.spots',
      schema: Placements,
      system: SYSTEM,
      content: [{ type: 'text', text: `Lecture topics:\n${input.outline}\n\nStations of ${file.name}:\n${list.join('\n')}` }],
    });
    answers.push(answer);
    for (const { number, page, items } of stations) {
      const placement = answer.data.stations.find((s) => s.station === number);
      if (!placement) dropped.push({ file: file.name, number: `station ${number}`, reason: 'The model did not say which topic teaches it.' });
      const topic = placement?.topic;
      if (!topic || topic < 1 || topic > input.topicCount) continue;
      if (items.some((item) => !item.answer)) dropped.push({ file: file.name, number: `station ${number}`, reason: 'The key marks no single answer to one of its questions.' });
      else all.push({ file: file.id, page, items, name: `Spot ${number}`, topic, years: [spotLabel(file)!] });
    }
  }
  const placed: PlacedStation[] = [];
  // The newest year's picture stands for a structure that several years asked.
  for (const station of all.sort((a, b) => yearOf(b.years[0]!) - yearOf(a.years[0]!))) {
    const twin = placed.find(
      (p) =>
        p.topic === station.topic &&
        !p.years.includes(station.years[0]!) &&
        ![...p.years, ...station.years].some((year) => MOCK.test(year)) &&
        p.items.length === station.items.length &&
        p.items.every((item, i) => named(item) && sameText(item.stem, station.items[i]!.stem) && sameText(answerText(item), answerText(station.items[i]!))),
    );
    if (twin) twin.years.push(...station.years);
    else placed.push(station);
  }
  return { placed, dropped, merged: all.length - placed.length, answers };
}

/** A page holds at most two stations, and five past-paper and spot items in all. */
const MAX_STATIONS = 2;
const MAX_ITEMS = 5;

/**
 * Which stations print on their topic's page and which on the Spot review pages: those asked in more years come first,
 * then the newest. `tight` holds the ids of stations that do not fit on their page.
 */
export function splitStations(stations: PlacedStation[], pool: PoolItem[], tight: string[] = []): { onTopic: PlacedStation[]; review: PlacedStation[] } {
  const onTopic: PlacedStation[] = [];
  const review: PlacedStation[] = [];
  for (const station of stations.toSorted((a, b) => b.years.length - a.years.length || yearOf(b.years[0]!) - yearOf(a.years[0]!))) {
    const here = onTopic.filter((s) => s.topic === station.topic);
    const items = pool.filter((p) => p.topic === station.topic).length + [...here, station].flatMap((s) => s.items).length;
    const fits = here.length < MAX_STATIONS && items <= MAX_ITEMS && !tight.includes(stationId(station.file, station.page));
    (fits ? onTopic : review).push(station);
  }
  return { onTopic, review };
}

/** A station as the Engine prints it. The key line names the answer and adds nothing to it. */
export const stationView = (station: PlacedStation, topic: Topic): StationView => ({
  id: stationId(station.file, station.page),
  name: station.name,
  years: [station.years[0]!, ...station.years.slice(1)],
  items: station.items.map((item) => ({ stem: item.stem, options: item.options, answer: item.answer!, explanation: named(item) ? answerText(item) : '' })),
  pages: [topic.from, topic.to],
});
