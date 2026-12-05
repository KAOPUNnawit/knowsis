import { describe, expect, it } from 'vitest';
import { MAX_CHARS, MIN_GAP, buildDescription } from './youtube.ts';

// The same cases as the Companion's tests/test_youtube.py, which this module replaces.
const CHAPTER = /^(?:(\d{1,2}):)?(\d{1,2}):(\d{2})\s/;
const chapterSeconds = (description: string) =>
  description.split('\n').flatMap((line) => {
    const m = CHAPTER.exec(line);
    return m ? [Number(m[1] ?? 0) * 3600 + Number(m[2]) * 60 + Number(m[3])] : [];
  });
const parts = (chapters: Array<[string, string]>, intro = 'ติวสรีรวิทยา CVS: excitability <ของ> cardiac muscle', hashtags = ['CVS', 'physiology', 'MDCU']) => ({
  intro,
  chapters: chapters.map(([time, title]) => ({ time, title })),
  hashtags,
});

describe('YouTube description', () => {
  it('starts chapters at zero even when the model starts later', () => {
    const text = buildDescription(parts([['00:01:10', 'Intro'], ['00:06:40', 'Cardiac muscle'], ['00:18:15', 'Phases']]), '', 5892);
    expect(chapterSeconds(text)[0]).toBe(0);
  });

  it('lets no angle bracket survive', () => {
    const text = buildDescription(parts([['00:00:00', 'K+ > Ca2+'], ['00:06:40', 'a <-> b'], ['00:18:15', 'c']]), '', 5892);
    expect(text).not.toMatch(/[<>]/);
  });

  it('keeps chapters at least the minimum gap apart', () => {
    const text = buildDescription(parts([['00:00:00', 'Intro'], ['00:00:04', 'Too soon'], ['00:06:40', 'Muscle'], ['00:18:15', 'Phases']]), '', 5892);
    const secs = chapterSeconds(text);
    expect(secs.slice(1).every((s, i) => s - secs[i]! >= MIN_GAP)).toBe(true);
  });

  it('fits YouTube’s limit', () => {
    const text = buildDescription(parts([['00:00:00', 'A'], ['00:06:40', 'B'], ['00:18:15', 'C']], 'สรุป '.repeat(3000)), '', 5892);
    expect(text.length).toBeLessThanOrEqual(MAX_CHARS);
  });

  it('falls back to the topic map when the model gives fewer than three chapters, and caps hashtags at 15', () => {
    const text = buildDescription({
      chapters: [{ time: '00:00:00', title: 'Only one' }],
      topics: [{ start: '00:00:00', title: 'Intro' }, { start: '00:06:40', title: 'Muscle' }, { start: '00:18:15', title: 'Phases' }],
      hashtags: Array.from({ length: 20 }, (_, i) => `tag ${i}`),
    }, '', 5892);
    expect(chapterSeconds(text)).toEqual([0, 400, 1095]);
    expect(text.match(/#/g)).toHaveLength(15);
  });
});
