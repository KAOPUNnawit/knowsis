import { readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { GALLERY, parseGallery } from './gallery.ts';

const example = { id: 'a-deck', kind: 'deck', title: 'A deck', line: 'One line.', url: 'https://example.org/a-deck/' };
const collection = { id: 'anki', title: 'Anki', holds: 'Anki decks.', url: 'https://drive.google.com/drive/folders/1AbC_d-9' };

describe('data/gallery.json', () => {
  it('holds the five collections and an example of each kind, with one thumbnail for each example and none left over', () => {
    expect(GALLERY.collections.map((c) => c.id)).toEqual(['handouts', 'ac-learning', 'past-papers', 'past-years', 'anki']);
    expect(new Set(GALLERY.examples.map((e) => e.kind))).toEqual(new Set(['handout', 'deck', 'case', 'game']));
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
});
