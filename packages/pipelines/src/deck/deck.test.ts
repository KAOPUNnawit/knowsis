import { recordedGateway } from '@knowsis/ai';
import { renderDeck } from '@knowsis/engines';
import { describe, expect, it } from 'vitest';
import type { LectureSource } from '../handout/source.ts';
import { checkCards, writeCards } from './cards.ts';
import { type DeckJob, DeckJob as DeckJobSchema, deckDoc, deckImagePath, newDeckJob, runDeck } from './job.ts';
import { checkSectionPlan, planSections } from './plan.ts';
import { expectRule } from '../one-fact.fixture.ts';
import { JOINS_FACTS } from '../one-fact.ts';
import { unresolved } from '../references.ts';

const source = (id: string, name: string, texts: string[]): LectureSource => ({
  id, name, pageCount: texts.length, pages: texts.map((text, i) => ({ page: i + 1, text, landscape: true })),
});
const reg = source('reg', 'Regulation of BP.pdf', ['Regulation of blood pressure', 'Baroreceptor reflex: carotid sinus (CN IX), aortic arch (CN X) → NTS', 'Chemoreceptors: carotid body', 'Summary']);
const lab = source('lab', 'Rabbit lab.pdf', ['Rabbit blood pressure lab', 'Carotid occlusion raises BP']);
const sources = [reg, lab];

const goodPlan = {
  sections: [
    { id: 'R', short: 'Regulation', title: 'Short-term regulation of blood pressure', kind: 'Lecture', blurb: 'Baroreceptor and chemoreceptor reflexes.', source: 'reg', from: 1, to: 4 },
    { id: 'L', short: 'Rabbit lab', title: 'Rabbit blood pressure lab', kind: 'Lab', blurb: 'Carotid occlusion.', source: 'lab', from: 1, to: 2 },
  ],
};
const card = (title: string, lines: string[], figures = [{ page: 2, caption: 'The reflex arc on the slide' }]) => ({ title, lines, figures });
const goodR = { cards: [card('The pressure reflex arc', ['> BP ↑ → stretch → carotid sinus ({{CN IX}}) → {{NTS}}', '> vagus ↑ → HR ↓', '! carotid sinus = {{baroreceptor}}'])] };
const goodL = { cards: [card('Carotid occlusion', ['> occlusion → sinus pressure {{falls}} → reflex {{raises}} BP', '- seen as a {{rise}} on the trace'], [{ page: 2, caption: 'The trace' }])] };

describe('section plan', () => {
  it('checks the plan against the files and sends broken rules back', async () => {
    const broken = { sections: [{ ...goodPlan.sections[0]!, to: 5 }, { ...goodPlan.sections[1]!, id: 'R' }] };
    expect(checkSectionPlan(broken as never, sources)).toEqual([
      'Section ids repeat (R). Give each section its own letter.',
      'section R ("Regulation") covers pages 1–5, but Regulation of BP.pdf has 4 pages.',
    ]);
    const gateway = recordedGateway({ 'deck.plan': [broken, goodPlan] });
    const { plan, problems } = await planSections(gateway, { sources, pdf: async () => new Uint8Array([1]), image: async () => new Uint8Array([2]) });
    expect(problems).toEqual([]);
    expect(plan.sections.map((s) => s.id)).toEqual(['R', 'L']);
    expect(JSON.stringify(gateway.calls[1]!.content)).toContain('Section ids repeat (R)');
    expect(gateway.calls.every((c) => c.role === 'planner')).toBe(true);
  });

  it('moves a section letter still repeated after the repairs to the first free letter', async () => {
    const twice = { sections: [goodPlan.sections[0]!, { ...goodPlan.sections[1]!, id: 'R' }] };
    const gateway = recordedGateway({ 'deck.plan': [twice, twice, twice] });
    const { plan, problems } = await planSections(gateway, { sources, pdf: async () => new Uint8Array([1]), image: async () => new Uint8Array([2]) });
    expect(plan.sections.map((s) => s.id)).toEqual(['R', 'A']);
    expect(problems).toEqual([]);
  });

  it.each([['a page past the end', { to: 5 }], ['a file that is not there', { source: 'other' }]])('stops at a plan that keeps naming %s', async (_, wrong) => {
    const lost = { sections: [{ ...goodPlan.sections[0]!, ...wrong }, goodPlan.sections[1]!] };
    const gateway = recordedGateway({ 'deck.plan': [lost, lost, lost] });
    await expect(planSections(gateway, { sources, pdf: async () => new Uint8Array([1]), image: async () => new Uint8Array([2]) })).rejects.toThrow('named pages that the lecture does not have');
  });

  it('wants every file covered', () => {
    expect(checkSectionPlan({ sections: [goodPlan.sections[0]!] } as never, sources)).toEqual(['No section covers Rabbit lab.pdf. Build from every file.']);
  });
});

describe('card rules', () => {
  const section = goodPlan.sections[0] as never;
  it('passes a card that follows the deck prompt', () => {
    expect(checkCards(goodR.cards, section)).toEqual([]);
  });

  it('names each broken rule: blank count, blanks in titles or captions, a given-away blank, length and figure pages', () => {
    const long = Array.from({ length: 95 }, (_, i) => `word${i}`).join(' ');
    expect(checkCards([
      card('Two blanks', ['> {{A}} → {{B}}']),
      card('Title with a {{blank}}', ['> {{one}} {{two}} {{three}}'], [{ page: 9, caption: 'A {{caption}} blank' }]),
      card('Given away', ['> {{NTS}} relays it', '- the NTS sits in the medulla', '- {{x1}} {{x2}}']),
      card('Too long', [`- ${long} {{a1}} {{a2}} {{a3}}`, '@F3']),
    ], section)).toEqual([
      'card 1 ("Two blanks") has 2 blanks; give it 3 to 8, on the key ideas only.',
      'card 2 ("Title with a {{blank}}") has a blank in its title. Never blank a title.',
      'card 2 ("Title with a {{blank}}"): figure 1\'s caption has a blank. Never blank a caption.',
      'card 2 ("Title with a {{blank}}"): figure 1 shows PDF page 9, outside this section\'s pages 1–4.',
      'card 3 ("Given away"): the blank "NTS" also shows unblanked on the card. Reword the other place.',
      'card 4 ("Too long") places figure 3, but lists 1.',
      'card 4 ("Too long") has 98 words; keep it to about 40–70, cutting minor details.',
    ]);
  });
});

describe('one fact per line on a card', () => {
  const section = goodPlan.sections[0] as never;
  it('flags " · " between facts and passes a label with bullets', () => {
    const dotted = card('Receptors', ['## Carotid', '- sinus = {{baroreceptor}} · body = chemoreceptor', '> BP ↑ → {{NTS}}', '| a | b |', '| x · y | {{z}} |']);
    const problems = checkCards([dotted], section, [], undefined).filter((p) => p.includes(' · '));
    expect(problems).toHaveLength(2);
    expect(problems[0]).toContain('card 1 ("Receptors"): the line joins facts with " · "');
    expect(problems[0]).toContain('a "## " label followed by "- " lines');
    const split = card('Receptors', ['## Carotid', '- sinus = {{baroreceptor}}', '- body = chemoreceptor', '> BP ↑ → {{NTS}}', '> {{one}} → {{two}}']);
    expect(checkCards([split], section)).toEqual([]);
  });

  it('flags " · " between facts in a figure caption', () => {
    const captioned = card('The pressure reflex arc', goodR.cards[0]!.lines, [{ page: 2, caption: 'carotid sinus = baroreceptor · carotid body = chemoreceptor' }]);
    expect(checkCards([captioned], section).filter((p) => p.includes(JOINS_FACTS))).toEqual([
      expect.stringContaining('card 1 ("The pressure reflex arc"): figure 1\'s caption joins facts with " · "'),
    ]);
  });

  it('reads no name: a " · " in a card title is not a problem', () => {
    expect(checkCards([{ ...goodR.cards[0]!, title: 'Carotid sinus · aortic arch' }], section)).toEqual([]);
  });
});

describe('one fact per line in the section plan', () => {
  it('flags " · " between facts in a section blurb, and not in its title or short name', () => {
    const dotted = { sections: [{ ...goodPlan.sections[0]!, blurb: 'Carotid sinus = baroreceptor · carotid body = chemoreceptor' }, goodPlan.sections[1]!] };
    expect(checkSectionPlan(dotted as never, sources)).toEqual([expect.stringContaining('section R ("Regulation"): the blurb joins facts with " · "')]);
    const named = { sections: [{ ...goodPlan.sections[0]!, short: 'Baro · chemo', title: 'Baroreceptors · chemoreceptors' }, goodPlan.sections[1]!] };
    expect(checkSectionPlan(named as never, sources)).toEqual([]);
  });
});

describe('card rules the Engine needs', () => {
  const section = goodPlan.sections[0] as never;
  const bad = {
    cards: [
      card('Blank label', ['## The {{loop}}', '> {{A1}} → {{B1}} → {{C1}}']),
      card('Blank header', ['| {{Organ}} | Nerve |', '| sinus | {{CN IX}} |', '| arch | {{CN X}} |', '- {{d1}}']),
      card('Missing placements', ['> {{x1}} {{x2}} {{x3}}', '@row 1 2', '@F0', '@X1', '@flow:bp']),
      card('Answer in its own line', ['> BP ↑ → carotid sinus ({{CN IX}}) → {{NTS}}; NTS → vagus', '- {{a1}}']),
    ],
  };

  it('names a blank in a label or a table header, a placement with no figure or widget, and an answer shown in its own line', () => {
    expect(checkCards(bad.cards, section)).toEqual([
      'card 1 ("Blank label"): the label "The {{loop}}" has a blank. Never blank a "## " label.',
      'card 2 ("Blank header"): the first row of a table has a blank. Never blank a table\'s header row.',
      'card 3 ("Missing placements") places figure 2, but lists 1.',
      'card 3 ("Missing placements") places figure 0, but lists 1.',
      'card 3 ("Missing placements") places "@X1", but a card has no flow widget. Remove that line.',
      'card 3 ("Missing placements") places "@flow:bp", but a card has no flow widget. Remove that line.',
      'card 4 ("Answer in its own line"): the blank "NTS" also shows unblanked on the card. Reword the other place.',
    ]);
  });

  it('sends such cards back to the writer, and the repaired cards are the deck’s', async () => {
    const fixed = { cards: [card('The pressure reflex arc', ['## The loop', '> BP ↑ → sinus ({{CN IX}}) → {{NTS}} → vagus', '| Site | Nerve |', '| sinus | {{CN IX}} |', '@row 1'], [{ page: 2, caption: 'The arc' }]), ] };
    const gateway = recordedGateway({ 'deck.cards': [{ cards: [bad.cards[0]!] }, fixed] });
    const { cards, problems } = await writeCards(gateway, { section: section as never, source: reg, image: async () => new Uint8Array([2]) });
    expect(JSON.stringify(gateway.calls[1]!.content)).toContain('the label \\"The {{loop}}\\" has a blank');
    expect(problems).toEqual([]);
    expect(cards.map((c) => c.lines[0])).toEqual(['## The loop']);
  });
});

describe('deck Job', () => {
  const deps = (gateway: ReturnType<typeof recordedGateway>, saves: DeckJob[] = []) => ({
    gateway,
    pdf: async () => new Uint8Array([1]),
    image: async () => new Uint8Array([2]),
    save: async (j: DeckJob) => void saves.push(j),
  });

  it('plans, then writes each section’s cards with a repair round, saving after each section', async () => {
    const broken = { cards: [card('Baroreceptor {{reflex}}', ['> {{one}} {{two}}'])] };
    const gateway = recordedGateway({ 'deck.plan': [goodPlan], 'deck.cards': [broken, goodR, goodL] });
    const saves: DeckJob[] = [];
    const job = await runDeck(newDeckJob('job1', sources, { course: 'CVS I', brand: 'Peer support 82' }), deps(gateway, saves), 'answers');
    // With no past papers, the pool and answer Stages finish without a model call.
    expect(job.done).toEqual(['plan', 'cards', 'papers', 'answers']);
    expect(job.cards.map((c) => c?.map((x) => x.id))).toEqual([['R-C1'], ['L-C1']]);
    expect(job.issues).toEqual([]);
    expect(gateway.calls.map((c) => c.task)).toEqual(['deck.plan', 'deck.cards', 'deck.cards', 'deck.cards']);
    expect(gateway.calls.filter((c) => c.task === 'deck.cards').every((c) => c.role === 'writer')).toBe(true);
    expect(saves.some((s) => s.cards[0] && !s.cards[1])).toBe(true);
  });

  it('plans sections only on files the Job holds, so the Job imports again once exported (#369)', async () => {
    const gateway = recordedGateway({ 'deck.plan': [goodPlan], 'deck.cards': [goodR, goodL] });
    const job = await runDeck(newDeckJob('job6', sources, { course: 'CVS I', brand: 'Peer support 82' }), deps(gateway), 'cards');
    expect(job.plan!.sections.map((s) => s.source)).toEqual(['reg', 'lab']);
    expect(unresolved(job)).toBeUndefined();
  });

  it('tells the planner and the card writer the one-fact rule', async () => {
    const gateway = recordedGateway({ 'deck.plan': [goodPlan], 'deck.cards': [goodR, goodL] });
    await runDeck(newDeckJob('job3', sources, { course: 'CVS I', brand: 'Peer support 82' }), deps(gateway), 'cards');
    expectRule(gateway.calls, 'deck.plan', 'deck.cards');
  });

  it('resumes at the first section without cards', async () => {
    const half: DeckJob = { ...newDeckJob('job2', sources, { course: 'CVS I', brand: 'Peer support 82' }), done: ['plan'], plan: goodPlan as never, cards: [goodR.cards.map((c, i) => ({ ...c, id: `R-C${i + 1}` })), null] };
    const gateway = recordedGateway({ 'deck.cards': [goodL] });
    const job = await runDeck(half, deps(gateway), 'cards');
    expect(gateway.calls).toHaveLength(1);
    expect(JSON.stringify(gateway.calls[0]!.content)).toContain('Rabbit lab.pdf, PDF page 2');
    expect(job.cards[1]![0]!.id).toBe('L-C1');
  });

  it('keeps the time of each Stage, and a Job saved before that still opens', async () => {
    let t = Date.parse('2026-12-08T09:00:00Z');
    let cardCalls = 0;
    const gateway = recordedGateway({ 'deck.plan': () => ((t += 4000), goodPlan), 'deck.cards': () => ((t += 1000), [goodR, goodL][cardCalls++]) });
    const job = await runDeck(newDeckJob('job5', sources, { course: 'CVS I', brand: 'Peer support 82' }), { ...deps(gateway), now: () => new Date(t) }, 'cards');
    expect(job.spent).toEqual({ plan: 4000, cards: 2000 });
    const { spent: _, ...before } = job;
    expect(DeckJobSchema.parse(before).spent).toEqual({});
  });

  it('becomes a deck the Engine draws, every figure a whole page with its file and page', async () => {
    const gateway = recordedGateway({ 'deck.plan': [goodPlan], 'deck.cards': [goodR, goodL] });
    const job = await runDeck(newDeckJob('job3', sources, { course: 'CVS I', brand: 'Peer support 82' }), deps(gateway), 'answers');
    const doc = deckDoc(job, (s, p) => `img/${s}-${p}.jpg`);
    expect(doc.sections[0]!.items[0]).toMatchObject({ id: 'R-C1', figures: [{ src: 'img/reg-2.jpg', source: 'Regulation of BP.pdf, p.2', width: 1600, height: 900 }] });
    const html = renderDeck(doc, 'student');
    expect(html).toContain('S_("R-C1", ["> BP ↑ → stretch → carotid sinus ({{CN IX}}) → {{NTS}}"');
    expect(html).toContain('<small>CVS I · 2 topics</small>');
    expect(doc.links).toBeUndefined();
    expect(doc.pdfs).toBeUndefined();
  });

  it('adds start-card QR links and tutor PDF links once published, even without a trailing slash, and drops non-web URLs', async () => {
    const gateway = recordedGateway({ 'deck.plan': [goodPlan], 'deck.cards': [goodR, goodL] });
    const built = await runDeck(newDeckJob('job4', sources, { course: 'CVS I', brand: 'Peer support 82' }), deps(gateway), 'answers');
    const published: DeckJob = { ...built, published: { url: 'https://ploy.github.io/cvs-i-peer-tutoring', at: '2026-12-06T12:00:00.000Z' } };
    const doc = deckDoc(published, deckImagePath);
    expect(doc.links).toEqual([
      { href: 'https://ploy.github.io/cvs-i-peer-tutoring/', caption: 'Scan to open the interactive deck', label: 'ploy.github.io/cvs-i-peer-tutoring' },
      { href: 'https://ploy.github.io/cvs-i-peer-tutoring/cvs-i-ac-based-learning.pdf', caption: 'Scan to download AC-based learning (PDF)', label: 'cvs-i-ac-based-learning.pdf', download: true },
    ]);
    expect(doc.pdfs).toEqual({
      acBased: 'https://ploy.github.io/cvs-i-peer-tutoring/cvs-i-ac-based-learning.pdf',
      tutor: 'https://ploy.github.io/cvs-i-peer-tutoring/cvs-i-tutor.pdf',
    });
    const student = renderDeck(doc, 'student');
    expect(student).toContain('Scan to open the interactive deck');
    expect(student).toContain('Scan to download AC-based learning (PDF)');
    expect(student.match(/<svg xmlns=/g)).toHaveLength(2);
    const tutor = renderDeck(doc, 'tutor');
    expect(tutor).toContain('cvs-i-tutor.pdf');
    expect(tutor).toContain('cvs-i-ac-based-learning.pdf');

    const hostile = DeckJobSchema.parse({ ...built, published: { url: 'javascript:alert(1)', at: '2026-12-06T12:00:00.000Z' } });
    expect(hostile.published).toBeUndefined();
  });
});
