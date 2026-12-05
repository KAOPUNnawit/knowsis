import { describe, expect, it } from 'vitest';
import { Claim, Item, LectureFormat, Locator, Review, checkPublishGate, type Flag } from './index.ts';

const slide33 = { kind: 'slide', sourceId: 'heme', slide: '33' } as const;

describe('Locator', () => {
  it('keeps printed slide numbers as text', () => {
    expect(Locator.parse({ kind: 'slide', sourceId: 'heme', slide: '1:s14' })).toMatchObject({ slide: '1:s14' });
  });

  it('rejects a time range that ends before it starts', () => {
    expect(Locator.safeParse({ kind: 'time', sourceId: 'cvs-ep1', start: 2371, end: 2300 }).success).toBe(false);
  });
});

describe('Claim', () => {
  it('needs a Citation', () => {
    expect(Claim.safeParse({ id: 'c1', text: 'PCT is a UROD deficiency', citations: [] }).success).toBe(false);
  });

  it('may go uncited only as labelled outside knowledge', () => {
    const claim = Claim.parse({ id: 'c2', text: 'm.) mnemonic (coined)', citations: [], outsideKnowledge: true });
    expect(claim.outsideKnowledge).toBe(true);
  });
});

describe('Item', () => {
  const base = { id: 'i1', stem: 'Which enzyme is deficient in PCT?', answer: 'C', explanation: 'Slide 33.' };

  it('requires every AC year on a past-paper Item', () => {
    expect(Item.safeParse({ ...base, origin: 'ac', citations: [] }).success).toBe(false);
    expect(Item.safeParse({ ...base, origin: 'ac', years: ['AC70', 'AC74', 'AC81'], citations: [] }).success).toBe(true);
  });

  it('never gives a Check Item AC years', () => {
    const cited = [{ locator: slide33 }];
    expect(Item.safeParse({ ...base, origin: 'check', years: ['AC70'], citations: cited }).success).toBe(false);
  });
});

describe('Review', () => {
  it('needs the edited text when the decision is edit', () => {
    const at = '2026-12-04T10:00:00Z';
    expect(Review.safeParse({ flagId: 'f1', decision: 'edit', reviewer: 'tutor', at }).success).toBe(false);
    expect(Review.safeParse({ flagId: 'f1', decision: 'edit', editedText: 'UROD', reviewer: 'tutor', at }).success).toBe(
      true,
    );
  });
});

describe('checkPublishGate', () => {
  const high: Flag = { id: 'f1', origin: 'verifier', severity: 'high', kind: 'contradicted', message: 'Wrong enzyme' };
  const medium: Flag = { id: 'f2', origin: 'verifier', severity: 'medium', kind: 'unsupported', message: 'Not on slide' };
  const approve = { flagId: 'f1', decision: 'approve', reviewer: 'tutor', at: '2026-12-04T10:00:00Z' } as const;

  it('blocks while a high-severity Flag has no Review', () => {
    expect(checkPublishGate([high, medium], [])).toEqual({ ok: false, blocking: [high] });
  });

  it('opens once the high-severity Flag is reviewed, whatever happens to the others', () => {
    expect(checkPublishGate([high, medium], [approve])).toEqual({ ok: true });
  });
});

describe('LectureFormat', () => {
  it('accepts a minimal lecture', () => {
    const lecture = {
      version: 1,
      source: { title: 'CVS EP.1 Physiology', durationSec: 5892, language: 'th' },
      segments: [{ start: 2371, end: 2380, text: 'hypercalcemia …' }],
      chapters: [{ start: 0, title: 'Intro' }],
      summary: { overview: 'Cardiac excitability.', bullets: [{ text: 'Ca2+ raises the threshold', start: 2371 }] },
      quiz: [],
      flags: [],
      provenance: { models: { transcriber: 'gemini-flash' }, createdAt: '2026-12-04T10:00:00Z' },
    };
    expect(LectureFormat.safeParse(lecture).success).toBe(true);
  });

  it('carries an optional glossary, so a v1 file written without one still parses', () => {
    const lecture = {
      version: 1,
      source: { title: 'CVS EP.1 Physiology', durationSec: 5892, language: 'th' },
      segments: [],
      chapters: [{ start: 0, title: 'Intro' }],
      summary: { overview: '', bullets: [] },
      quiz: [],
      flags: [],
      provenance: { models: {}, createdAt: '2026-12-04T10:00:00Z' },
    };
    const entry = { term: 'hypercalcemia', definition: 'Ca2+ is high, so excitability falls', start: 2371 };
    expect(LectureFormat.parse({ ...lecture, glossary: [entry] }).glossary).toEqual([entry]);
    expect(LectureFormat.parse(lecture)).not.toHaveProperty('glossary');
    expect(LectureFormat.safeParse({ ...lecture, glossary: [{ ...entry, start: -1 }] }).success).toBe(false);
  });
});
