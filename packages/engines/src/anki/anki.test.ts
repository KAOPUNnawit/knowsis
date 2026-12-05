import { describe, expect, it } from 'vitest';
import type { HandoutDoc } from '../handout/render.ts';
import { ankiDeck, ankiFile, mediaPrefix } from './anki.ts';

const doc: HandoutDoc = {
  title: 'Heme metabolism',
  sourceName: 'heme_metabolism_2026.pdf',
  pageCount: 40,
  numbering: { source: 'slides', labels: { '30': '31', '31': '32', '32': '33', '33': '34', '34': '35', '2': '2', '3': '3', '39': '40' } },
  topics: [
    {
      title: 'The porphyrias',
      from: 30,
      to: 33,
      slides: [30, 31, 32, 33],
      sections: [
        { heading: 'Acute intermittent porphyria', bullets: [
          { text: 'Deficiency of [[⟨porphobilinogen deaminase⟩]], so ALA and [[porphobilinogen]] accumulate.', contrast: null, pages: [30] },
          { text: 'Abdominal pain; neuropathy and "port-wine" urine', contrast: 'whereas the skin is spared.', pages: [31] },
        ] },
        { heading: 'Seen on the slide', bullets: [{ text: 'A pedigree of three generations.', contrast: null, pages: [32] }] },
        { heading: 'Lead poisoning', bullets: [{ text: 'Inhibits [[⟨ALA dehydratase⟩]] and [[⟨ferrochelatase⟩]].', contrast: null, pages: [33] }] },
      ],
      mnemonic: 'm.) ALA PBG — ALA synthase then PBG deaminase (coined)',
      lookalike: 'not porphyria cutanea tarda, which blisters sun-exposed skin.',
      usmle: 'Attacks follow drugs that induce ⟨ALA synthase⟩.',
      items: [],
      hook: { show: 'House', season: 1, episode: 22, title: 'Sports Medicine', topic: 'porphyria', summary: 'A pitcher’s porphyria is unmasked by drugs.' },
    },
    { title: 'Heme structure', from: 34, to: 34, slides: [34], sections: [{ heading: 'Ring', bullets: [{ text: 'Iron sits in [[protoporphyrin IX]].', contrast: null, pages: [34] }] }], items: [] },
  ],
  summaries: [
    {
      title: 'Summary',
      from: 2,
      to: 39,
      sections: [{ heading: 'Synthesis', bullets: [{ text: '[[⟨ALA synthase⟩]] is the rate-limiting step.', contrast: null, pages: [3] }] }],
      items: [
        { stem: 'Which enzyme is rate limiting?', options: ['ALA dehydratase', 'ALA synthase'], source: 'Check', answer: 'B', explanation: 'Slide 3.' },
        { stem: 'Think: Name the porphyrin ring of heme.', source: 'Check', answer: 'Protoporphyrin IX', explanation: 'Slide 2.' },
      ],
    },
  ],
};

describe('Anki deck from a handout', () => {
  const { notes } = ankiDeck(doc);

  it('keys a topic by its printed slides, higher first, with the USMLE label when the back has a board paragraph', () => {
    expect(notes.map((n) => n.key)).toEqual(['[034-031|USMLE]', '[035]', '[sum, 040-002]']);
    expect(notes[0]!.text.startsWith('[034-031|USMLE] Heme metabolism:<br><b>The porphyrias</b><br><br><b>Acute intermittent porphyria</b><br><br>- Deficiency of ')).toBe(true);
  });

  it('turns tape targets into clozes, one number per section, skipping no number for a section without targets', () => {
    const front = notes[0]!.text;
    expect(front).toContain('{{c1::<u>⟨porphobilinogen deaminase⟩</u>}}, so ALA and {{c1::<u>porphobilinogen</u>}} accumulate.');
    expect(front).toContain('<b>Seen on the slide</b><br><br>- A pedigree of three generations.');
    expect(front).toContain('Inhibits {{c2::<u>⟨ALA dehydratase⟩</u>}} and {{c2::<u>⟨ferrochelatase⟩</u>}}.<br>');
    expect(front).not.toContain('c3::');
  });

  it('builds the back in the prompt’s order: citation, m.) then x.), [USMLE], then the episode', () => {
    expect(notes[0]!.extra).toBe(
      "<font color='#55aaff'>Heme metabolism lecture, slides 31–34<br><br>m.) ALA PBG — ALA synthase then PBG deaminase (coined)<br>x.) not porphyria cutanea tarda, which blisters sun-exposed skin.<br><br>[USMLE] Attacks follow drugs that induce ⟨ALA synthase⟩.<br><br>[HOUSE, ss1, ep22] Sports Medicine: A pitcher’s porphyria is unmasked by drugs.</font>",
    );
    expect(notes[1]!.extra).toBe("<font color='#55aaff'>Heme metabolism lecture, slides 35</font>");
  });

  it('closes with the summary layer: quiz lines with their answers, tagged summary', () => {
    expect(notes[2]!.extra).toContain('Quiz: Which enzyme is rate limiting? --> B. ALA synthase<br>Think: Name the porphyrin ring of heme. --> Protoporphyrin IX</font>');
    expect(notes[2]!.tags).toEqual(['hememetabolism', 'summary']);
    expect(notes[0]!.tags).toEqual(['hememetabolism']);
  });

  it('names each slide image after its key number and ends the back with them in image mode only', () => {
    const deck = ankiDeck(doc, { images: true });
    expect(deck.notes[0]!.extra).toContain("<br><br><img src='heme-031.jpg'><img src='heme-032.jpg'><img src='heme-033.jpg'><img src='heme-034.jpg'></font>");
    expect(deck.media).toContainEqual({ page: 34, filename: 'heme-035.jpg' });
    expect(ankiDeck(doc).media).toEqual([]);
    expect(notes.some((n) => n.extra.includes('<img'))).toBe(false);
  });

  it('writes lines that a semicolon-separated import cannot split wrongly', () => {
    const lines = ankiFile(ankiDeck(doc)).trimEnd().split('\n');
    expect(lines).toHaveLength(3);
    for (const line of lines) {
      expect(line.split('";"')).toHaveLength(3);
      expect(line.match(/"/g)).toHaveLength(6);
      expect(line).not.toMatch(/&[a-z]+;/);
    }
    expect(lines[0]).toContain('Abdominal pain, neuropathy and ”port-wine” urine whereas the skin is spared.');
  });

  it('builds the media prefix as the prompt does', () => {
    expect(['Clinical correlation organ metabolism', 'Amino acid metabolism', 'Gene expression', 'Mineral metabolism'].map(mediaPrefix)).toEqual(['ccom-', 'aam-', 'gene-', 'mine-']);
  });
});
