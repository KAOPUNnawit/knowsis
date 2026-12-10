import { readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { GALLERY, byCourse, parseGallery } from './gallery.ts';

const example = { id: 'a-deck', kind: 'deck', title: 'A deck', line: 'One line.', url: 'https://example.org/a-deck/', term: 'Y1_1', course: '3000266 CVS SYS I' };
const collection = { id: 'anki', title: 'Anki', when: 'ใช้ทวน', holds: 'Anki decks.', url: 'https://drive.google.com/drive/folders/1AbC_d-9' };

describe('data/gallery.json', () => {
  it('holds the two Drive folders of the For MDCU screen and an example of each kind, with one thumbnail for each example and none left over', () => {
    expect(GALLERY.collections.map((c) => [c.id, c.when])).toEqual([['handouts', 'ใช้ตอนเรียน'], ['ac-learning', 'ใช้ทวนก่อนสอบ']]);
    for (const c of GALLERY.collections) expect(c.url).toMatch(/^https:\/\/drive\.google\.com\/drive\/folders\/[\w-]+$/);
    expect(new Set(GALLERY.examples.map((e) => e.kind))).toEqual(new Set(['handout', 'deck', 'case', 'game', 'flashcard']));
    const drawn = readdirSync(new URL('../public/gallery/', import.meta.url)).sort();
    expect(drawn).toEqual(GALLERY.examples.map((e) => `${e.id}.jpg`).sort());
  });

  it('takes a Drive folder for a collection, also one opened from a second Google account, and a collection with no address yet', () => {
    const urls = [collection.url, 'https://drive.google.com/drive/u/1/folders/1AbC_d-9?usp=sharing', null];
    const parsed = parseGallery({ collections: urls.map((url, i) => ({ ...collection, id: `c${i}`, url })), examples: [example] });
    expect(parsed.collections.map((c) => c.url)).toEqual(urls);
  });

  it('refuses an address that is not https, a collection that is not a Drive folder, an unknown kind and an id used twice, naming the field', () => {
    const bad = (data: unknown) => () => parseGallery(data);
    expect(bad({ collections: [], examples: [{ ...example, url: 'http://example.org/' }] })).toThrow('data/gallery.json: examples.0.url: an example opens an https address');
    for (const url of ['javascript:alert(1)', 'https://user:pw@evil.example/', 'https://kaopunnawit.github.io@evil.example/x', 'https://?/', 'https://localhost/', 'https://example.org/a b', 'https:example.org', 'https:/example.org']) {
      expect(bad({ collections: [], examples: [{ ...example, url }] }), url).toThrow('examples.0.url');
    }
    expect(parseGallery({ collections: [], examples: [{ ...example, url: 'https://example.org' }] }).examples[0]!.url).toBe('https://example.org');
    expect(bad({ collections: [], examples: [{ ...example, title: '  ' }] })).toThrow('examples.0.title');
    expect(bad({ collections: [collection], examples: [] })).toThrow('examples: the Gallery needs an example');
    expect(bad({ collections: [{ ...collection, url: 'https://drive.google.com/file/d/abc/view' }], examples: [] })).toThrow('collections.0.url: a collection opens a Google Drive folder');
    expect(bad({ collections: [{ ...collection, url: 'https://evil.example/drive.google.com/drive/folders/abc' }], examples: [] })).toThrow('collections.0.url');
    expect(bad({ collections: [], examples: [{ ...example, kind: 'spot' }] })).toThrow('examples.0.kind');
    expect(bad({ collections: [{ ...collection, id: 'a-deck' }], examples: [example] })).toThrow('data/gallery.json: the id "a-deck" is used twice');
  });

  it('names the field when a term or a course is not written as the AC drive writes it', () => {
    const bad = (over: object) => () => parseGallery({ collections: [], examples: [{ ...example, ...over }] });
    expect(bad({ term: 'Year 1' })).toThrow('data/gallery.json: examples.0.term: a term is a year and a semester, such as Y1_2');
    expect(bad({ course: 'CVS SYS I' })).toThrow('data/gallery.json: examples.0.course: a course is its seven-digit code and its name, such as 3000266 CVS SYS I');
  });

  it('groups examples by year and semester, then by course, each in order, and leaves empty groups out', () => {
    const e = (id: string, term: string, course: string) => ({ ...example, id, term, course }) as (typeof GALLERY.examples)[number];
    const grouped = byCourse([e('d', 'Y2_1', '3000364 PRINC IMMU'), e('b', 'Y1_1', '3000266 CVS SYS I'), e('a', 'Y1_1', '3000264 RESP SYS I'), e('c', 'Y1_1', '3000266 CVS SYS I')]);
    expect(grouped.map((t) => [t.label, t.courses.map((c) => [c.course, c.examples.map((x) => x.id)])])).toEqual([
      ['Year 1 · Semester 1', [['3000264 RESP SYS I', ['a']], ['3000266 CVS SYS I', ['b', 'c']]]],
      ['Year 2 · Semester 1', [['3000364 PRINC IMMU', ['d']]]],
    ]);
    expect(byCourse([])).toEqual([]);
  });
});
