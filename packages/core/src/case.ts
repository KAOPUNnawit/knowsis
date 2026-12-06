import { z } from 'zod';

// Case data (ADR 0003): what a model writes for a case presentation, and what the case Engine in packages/engines
// draws. Text is plain text. It may carry <b> <i> <sub> <sup> <code>, <hl> (a highlight), <src> (a source note),
// <a>https://…</a> (a link), {{blank}} (a blank to reveal) and, in a tap slide's text, [[phrase]] or [[+correct
// phrase]]. The Engine escapes everything else.
const text = z.string().min(1);
const name = z.string().regex(/^[\w-]+$/, 'use letters, digits, hyphens and underscores');
const file = z.string().regex(/^[\w-][\w.-]*$/, 'give the name of a file in img/');
const count = z.number().int().min(0);
const nodes = z.array(name);

const image = z.object({ file, caption: text, source: text });
/** An image with label boxes laid over it (pixels of the image: left, top, right, bottom); the answer's box shows "?" until the answer opens. */
const occlusion = z.object({
  figure: z.literal('occlusion'),
  file,
  alt: text,
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  caption: text,
  source: text,
  labels: z.array(z.object({ box: z.tuple([count, count, count, count]), text, answer: z.boolean().optional() })),
});
/** A normal figure beside the question's figure, which opens with the answer. */
const compare = z.object({ figure: z.literal('compare'), normal: image, abnormal: image });
/** A lecture slide's crop, opened whole when tapped. */
const lecture = z.object({ file, full: file, alt: text, text: z.array(text), source: text });

const table = z.object({
  block: z.literal('table'),
  caption: text.optional(),
  size: z.enum(['method', 'big']).optional(),
  head: z.array(text),
  rows: z.array(z.array(text)),
});
const list = z.object({ block: z.literal('list'), style: z.enum(['takehome', 'steps', 'refs']), items: z.array(text) });
const note = z.object({ block: z.enum(['note', 'srcline']), text });
const search = z.object({ block: z.literal('search'), heading: text, items: z.array(text), text });
const cards = z.object({ block: z.literal('cards'), cards: z.array(z.object({ heading: text, text, art: z.boolean().optional() })) });
const leaves = [table, list, note, search, cards] as const;
const block = z.discriminatedUnion('block', [...leaves, z.object({ block: z.literal('two'), figure: image, right: z.discriminatedUnion('block', leaves) })]);

/** `t` is the seconds the talk gives the slide; a bonus slide has none. */
const slide = { id: name, sec: count, t: count.optional(), tag: text, say: text, src: text.optional(), bonus: z.boolean().optional() };
const page = { title: text, body: z.array(block) };
const choice = { q: text, o: z.array(text).min(2).max(8), a: count, why: z.array(text).min(1) };
const flowing = { known: nodes, reveals: nodes };

/** The talk is the slides before the first bonus slide; the bonus slides are "More practice". The cover is the Engine's own. */
export const CaseSlide = z.discriminatedUnion('kind', [
  z.object({ ...slide, kind: z.literal('concept'), ...page }),
  z.object({ ...slide, kind: z.literal('end'), ...page }),
  z.object({
    ...slide,
    kind: z.literal('poll'),
    ...choice,
    /** 'fig' puts the answer under the question and the figure in the other column. */
    layout: z.literal('fig').optional(),
    figure: z.discriminatedUnion('figure', [occlusion, compare]).optional(),
    /** A small figure shown with the answer. */
    after: image.optional(),
  }),
  z.object({ ...slide, kind: z.literal('tap'), title: text, text, why: choice.why }),
  z.object({ ...slide, kind: z.literal('flowtap'), ...flowing, q: text, chips: z.array(z.object({ t: text, ok: z.boolean().optional() })).min(2), why: choice.why }),
  z.object({ ...slide, kind: z.literal('flowpoll'), ...flowing, ...choice, lecture: lecture.optional() }),
  z.object({
    ...slide,
    kind: z.literal('trace'),
    title: text,
    traces: z.array(z.object({ t: text, path: nodes, line: text, note: text })).min(1),
  }),
  z.object({ ...slide, kind: z.literal('recall'), title: text }),
]);
export type CaseSlide = z.infer<typeof CaseSlide>;

export const CaseDoc = z
  .object({
    /** Names this case's saved answers and the channel the tutor view follows. */
    key: z.string().regex(/^[a-z0-9-]+$/i, 'use letters, digits and hyphens'),
    title: text,
    course: text,
    lede: text,
    /** Where the site is published, ending in "/"; every slide's QR code opens its own slide there. */
    address: z.string().regex(/^https:\/\/[\w.-]+(\/[\w.-]+)*\/$/, 'give the site address, ending in /'),
    /** The file name of the hand-in PDF the site offers; without one there is no Download PDF button. */
    pdf: file.optional(),
    cover: z.object({ t: count, say: text }),
    sections: z.array(z.object({ k: text, name: text })).min(1),
    /** The mechanism flowchart: nodes on a grid, the boxes of each row, the arrows, and the order the recall slide reveals them in. */
    flow: z.object({
      nodes: z.record(
        name,
        z.object({ t: text, sub: text.optional(), col: z.string().regex(/^[1-9] \/ [1-9]$/, 'give grid columns like 2 / 6'), hot: z.boolean().optional(), chip: z.boolean().optional() }),
      ),
      rows: z.array(nodes),
      edges: z.array(z.tuple([name, name])),
      order: nodes,
    }),
    slides: z.array(CaseSlide).min(1),
  })
  .superRefine((doc, ctx) => {
    const fail = (path: (string | number)[], message: string) => ctx.addIssue({ code: 'custom', path, message });
    const known = (keys: string[], path: (string | number)[]) =>
      keys.forEach((key, i) => key in doc.flow.nodes || fail([...path, i], `there is no flow node ${key}`));
    doc.flow.rows.forEach((row, i) => known(row, ['flow', 'rows', i]));
    doc.flow.edges.forEach((edge, i) => known(edge, ['flow', 'edges', i]));
    known(doc.flow.order, ['flow', 'order']);
    const ids = new Set(['start']);
    let bonus = false;
    doc.slides.forEach((s, i) => {
      const at = ['slides', i];
      if (ids.has(s.id)) fail([...at, 'id'], `the id ${s.id} is taken`);
      ids.add(s.id);
      if (s.sec >= doc.sections.length) fail([...at, 'sec'], 'there is no such section');
      if (bonus && !s.bonus) fail([...at, 'bonus'], 'More practice slides come last');
      bonus ||= Boolean(s.bonus);
      if ('o' in s && s.a >= s.o.length) fail([...at, 'a'], 'the answer is not one of the options');
      if ('known' in s) known([...s.known, ...s.reveals], at);
      if (s.kind === 'trace') s.traces.forEach((t, j) => known(t.path, [...at, 'traces', j, 'path']));
    });
  });
export type CaseDoc = z.infer<typeof CaseDoc>;
