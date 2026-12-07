import type { HandoutDoc, ItemView, Section, TopicView } from '@knowsis/engines';
import type { PlacedHook } from './hooks.ts';
import type { CheckItem, SummaryPage, TopicPage, WrittenSection } from './pages.ts';
import type { PoolItem } from './papers.ts';
import { type PlacedStation, splitStations, stationView } from './spots.ts';
import type { TopicPlan } from './plan.ts';
import type { LectureSource, Numbering } from './source.ts';

/** What the browser reports after the template laid the pages out: indexes count every page, the cover is 0. */
export interface Measure {
  overflow: number[];
  diagramErrors: number[];
  /** How tightly the template set each page: its font size, line height, diagram height and slide width. */
  fit?: string[];
  mathError?: string | undefined;
}

const sections = (written: WrittenSection[]): Section[] =>
  written.map((s) => ({ heading: s.heading, bullets: s.bullets.map((b) => ({ text: b.text, contrast: b.contrast, pages: b.pages })) }));

export const checkView = (item: CheckItem): ItemView => ({
  stem: item.stem,
  options: item.options,
  source: 'Check',
  answer: item.answer,
  explanation: item.explanation,
});

export interface DocInput {
  title: string;
  subject?: string | undefined;
  source: LectureSource;
  numbering: Numbering;
  plan: TopicPlan;
  pages: Array<TopicPage | null>;
  summaries: SummaryPage[];
  hooks: PlacedHook[];
  pool?: PoolItem[];
  spots?: PlacedStation[];
  spotReview?: string[];
  published?: { url: string; drive?: string | undefined } | undefined;
}

/** An AC Item with its key line from the writer, as the Engine prints it. */
export function acView(item: PoolItem, page: TopicPage): ItemView {
  const key = page.acKey.find((k) => k.id === item.id);
  return {
    stem: item.stem,
    gloss: item.gloss,
    options: item.options,
    source: item.years.join(' · '),
    answer: key?.answer ?? item.keyAnswer ?? 'answer uncertain',
    explanation: key?.explanation ?? '',
    recallNote: key?.recallNote ?? null,
  };
}

/** Maps the Job's page data onto the Engine's document. Topics without a written page are left out. */
export function toHandoutDoc(input: DocInput): HandoutDoc {
  const topics: TopicView[] = [];
  const { onTopic, review } = splitStations(input.spots ?? [], input.pool ?? [], input.spotReview);
  const view = (station: PlacedStation) => stationView(station, input.plan.topics[station.topic - 1]!);
  input.plan.topics.forEach((topic, i) => {
    const page = input.pages[i];
    if (!page) return;
    const hook = input.hooks.find((h) => h.topic === i + 1);
    const ac = (input.pool ?? []).filter((item) => item.topic === i + 1).map((item) => acView(item, page));
    topics.push({
      title: topic.title,
      from: topic.from,
      to: topic.to,
      slides: Array.from({ length: topic.to - topic.from + 1 }, (_, k) => topic.from + k),
      sections: sections(page.sections),
      mnemonic: page.mnemonic,
      lookalike: page.lookalike,
      usmle: page.usmle,
      diagram: page.diagram,
      items: ac.length ? ac : page.checks.map(checkView),
      stations: onTopic.filter((s) => s.topic === i + 1).map(view),
      hook: hook
        ? { show: hook.row.show, season: hook.row.season, episode: hook.row.episode, title: hook.row.title, topic: hook.row.topic, summary: hook.summary }
        : null,
    });
  });
  const summaries = input.summaries.map((s) => {
    const pages = s.sections.flatMap((sec) => sec.bullets.flatMap((b) => b.pages));
    return {
      title: s.title,
      from: pages.length ? Math.min(...pages) : 1,
      to: pages.length ? Math.max(...pages) : input.source.pageCount,
      sections: sections(s.sections),
      items: s.quiz.map(checkView),
    };
  });
  const lecture = input.plan.lecture;
  return {
    title: lecture?.title ?? input.title,
    course: lecture?.course ?? null,
    lecturer: lecture?.lecturer ?? null,
    date: lecture?.date ?? null,
    sourceName: input.source.name,
    pageCount: input.source.pageCount,
    subject: input.subject,
    numbering: input.numbering,
    topics,
    summaries,
    spotReview: review.map(view),
    ...(input.published ? { links: coverLinks(input.published, lecture?.course ?? null) } : {}),
  };
}

/** The cover's QR codes, as the handout prompt names them: the interactive handout, then the block's Drive folder. */
const coverLinks = (published: { url: string; drive?: string | undefined }, course: string | null) => [
  { href: published.url, label: 'Interactive handout' },
  ...(published.drive ? [{ href: published.drive, label: `All ${course ? `${course} ` : ''}handouts · Google Drive` }] : []),
];

/** Which plan topic a printed page index shows (cover is page 0, topics follow in order). */
export function topicAtPage(input: Pick<DocInput, 'pages'>, pageIndex: number): number | undefined {
  const written = input.pages.flatMap((p, i) => (p ? [i] : []));
  return written[pageIndex - 1];
}
