// YouTube's description rules, as the misconception detector enforced them (moved here from the Companion's
// youtube.py). The model writes the parts; this module puts them together and enforces the rules whatever came
// back: no < or > anywhere, the first chapter at 0:00, chapters ascending, at least 3, each at least 10 s long,
// at most 15 hashtags, and the whole text under 5,000 characters.

export const MAX_CHARS = 5000;
export const MIN_GAP = 10;
export const MAX_HASHTAGS = 15;

export interface DescriptionParts {
  intro?: string;
  chapters?: Array<{ time: string; title: string }>;
  hashtags?: string[];
  /** The topic map, used for chapters when the model's chapters are unusable. */
  topics?: Array<{ start: string; title: string; subtopics?: Array<{ time: string; title: string }> }>;
  overview?: string;
}

// YouTube rejects < and >. Arrows and comparisons become look-alikes; the order matters.
const ANGLE: Array<[string, string]> = [
  ['<=>', '⇔'], ['<->', '↔'], ['<--', '←'], ['-->', '→'], ['<-', '←'], ['->', '→'],
  ['=>', '⇒'], ['<=', '≤'], ['>=', '≥'], ['<<', '≪'], ['>>', '≫'], ['<', '＜'], ['>', '＞'],
];
const TIMESTAMP = /^\s*(?:\d{1,2}:)?\d{1,2}:\d{2}(?:\.\d+)?/;
const TIME_PREFIX = new RegExp(`${TIMESTAMP.source}\\s*[-–—:|]?\\s*`);

export const clean = (text: string) => ANGLE.reduce((t, [bad, good]) => t.split(bad).join(good), text);

/** Length as YouTube counts it: UTF-16 code units, so an emoji counts as 2. */
export const length = (text: string) => text.length;

export function seconds(stamp: string): number | undefined {
  const parts = String(stamp).trim().split(':').map(Number);
  if (parts.length < 1 || parts.length > 3 || parts.some((p) => !Number.isFinite(p) || p < 0)) return undefined;
  return Math.floor(parts.reduce((total, p) => total * 60 + p, 0));
}

export function stamp(sec: number): string {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = Math.floor(sec % 60);
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`;
}

const title = (text: string) => clean(String(text).split(/\s+/).join(' ').replace(TIME_PREFIX, '')).trim().replace(/^[\s\-–—•]+|[\s\-–—•]+$/g, '');

function fix(items: Array<[number | undefined, string]>, duration?: number): Array<[number, string]> {
  const lastOk = duration ? duration - MIN_GAP : undefined;
  const out: Array<[number, string]> = [];
  const sorted = items.filter((i): i is [number, string] => i[0] !== undefined && Boolean(i[1])).sort((a, b) => a[0] - b[0] || a[1].localeCompare(b[1]));
  for (const [sec, name] of sorted) {
    const last = out.at(-1);
    if (!last) out.push([0, name]);
    else if (sec - last[0] >= MIN_GAP && name !== last[1] && (lastOk === undefined || sec <= lastOk)) out.push([sec, name]);
  }
  return out;
}

/** The model's chapters; falls back to the topic map if fewer than 3 survive the rules. */
export function chapters(parts: DescriptionParts, duration?: number): Array<[number, string]> {
  const topics = parts.topics ?? [];
  const main = topics.map((t): [number | undefined, string] => [seconds(t.start), title(t.title)]);
  const subs = topics.flatMap((t) => (t.subtopics ?? []).map((s): [number | undefined, string] => [seconds(s.time), title(s.title)]));
  const candidates = [
    fix((parts.chapters ?? []).map((c) => [seconds(c.time), title(c.title)]), duration),
    fix(main, duration),
    fix([...main, ...subs], duration),
  ];
  return candidates.find((c) => c.length >= 3) ?? candidates.reduce((a, b) => (b.length > a.length ? b : a));
}

function intro(parts: DescriptionParts): string {
  const text = String(parts.intro ?? parts.overview ?? '');
  // A line starting with a time would be read by YouTube as part of the chapter list.
  const lines = text.trim().split('\n').map((l) => l.trimEnd()).filter((l) => !TIMESTAMP.test(l));
  return clean(lines.join('\n').replace(/\n{3,}/g, '\n\n')).trim();
}

function hashtags(parts: DescriptionParts): string[] {
  const out: string[] = [];
  for (const h of parts.hashtags ?? []) {
    const tag = `#${clean(String(h).split(/\s+/).join('')).replace(/#/g, '')}`;
    if (tag.length > 1 && !out.includes(tag)) out.push(tag);
  }
  return out.slice(0, MAX_HASHTAGS);
}

function render(head: string, extra: string, chaps: Array<[number, string]>, tags: string[]): string {
  const block = chaps.length ? ['⏱️ Chapters', ...chaps.map(([s, t]) => `${stamp(s)} ${t}`)].join('\n') : '';
  return `${[head, extra, block, tags.join(' ')].filter(Boolean).join('\n\n')}\n`;
}

/** The ready-to-paste description. `extra` (the lecturer's links, pinned corrections) goes above the chapters. */
export function buildDescription(parts: DescriptionParts, extra = '', duration?: number): string {
  let head = intro(parts);
  const tags = hashtags(parts);
  const chaps = chapters(parts, duration);
  const more = clean(extra.trim());
  let text = render(head, more, chaps, tags);
  if (length(text) >= MAX_CHARS) {
    head = head.split('\n')[0] ?? '';
    text = render(head, more, chaps, tags);
  }
  while (length(text) >= MAX_CHARS && chaps.length > 3) {
    // Merge the chapter closest to the one before it, so the whole video stays covered.
    let at = 1;
    for (let k = 2; k < chaps.length; k++) if (chaps[k]![0] - chaps[k - 1]![0] < chaps[at]![0] - chaps[at - 1]![0]) at = k;
    chaps.splice(at, 1);
    text = render(head, more, chaps, tags);
  }
  while (length(text) >= MAX_CHARS) {
    const cut = text.trimEnd().lastIndexOf('\n');
    text = cut > 0 ? text.slice(0, cut + 1) : text.slice(0, MAX_CHARS - 1);
  }
  return text;
}
