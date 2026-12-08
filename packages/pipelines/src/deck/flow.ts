import type { DeckDocFlow } from '@knowsis/engines';
import { z } from 'zod';
import type { LectureSource } from '../handout/source.ts';

/** Matches lite-engine.js's `@flow:\w+` while restricting ids to lowercase slugs and rejecting Object.prototype keys. */
export const FLOW_ID_RE = /^[a-z0-9][a-z0-9_]{0,40}$/;
const FORBIDDEN_IDS = new Set(['__proto__', 'prototype', 'constructor']);
export const isSafeFlowId = (id: string): boolean => FLOW_ID_RE.test(id) && !FORBIDDEN_IDS.has(id) && !(id in Object.prototype);

export const FlowId = z.string().refine(isSafeFlowId, 'Flowchart ids must be lowercase letters, digits and underscores, and cannot be reserved prototype keys.');
export const DeckFlowNode = z.object({ id: FlowId, label: z.string().min(1), kind: z.enum(['start', 'decision', 'outcome']), note: z.string().min(1).optional() });
export const DeckFlowEdge = z.object({ from: FlowId, to: FlowId, label: z.string().min(1).optional(), cutoff: z.string().min(1).optional() });
export const DeckFlowCase = z.object({ id: FlowId, label: z.string().min(1), vignette: z.string().min(1), path: z.array(FlowId).min(2), expected: FlowId, cite: z.string().min(1).optional() });
export const FlowCite = z.object({ kind: z.literal('page'), sourceId: z.string().min(1), page: z.number().int().positive() });
export const DeckFlow = z.object({
  id: FlowId,
  title: z.string().min(1),
  cite: FlowCite,
  nodes: z.array(DeckFlowNode).min(2),
  edges: z.array(DeckFlowEdge).min(1),
  cases: z.array(DeckFlowCase).min(1),
});
export type DeckFlow = z.infer<typeof DeckFlow>;

/** Model-output shape for one flowchart during card writing: cites a PDF page of the section's source. */
export const ModelDeckFlow = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  page: z.number().int().positive(),
  nodes: z.array(z.object({ id: z.string().min(1), label: z.string().min(1), kind: z.enum(['start', 'decision', 'outcome']), note: z.string().min(1).nullish() })).min(2),
  edges: z.array(z.object({ from: z.string().min(1), to: z.string().min(1), label: z.string().min(1).nullish(), cutoff: z.string().min(1).nullish() })).min(1),
  cases: z.array(z.object({ id: z.string().min(1), label: z.string().min(1), vignette: z.string().min(1), path: z.array(z.string().min(1)).min(1), expected: z.string().min(1), cite: z.string().min(1).nullish() })).min(1),
});
export type ModelDeckFlow = z.infer<typeof ModelDeckFlow>;

export interface FlowCheckProblem { kind: 'inconsistent' | 'unsupported'; message: string }

const opt = <K extends string>(key: K, value: string | null | undefined) => (value ? { [key]: value } : {}) as { [P in K]?: string };

/** Binds a model-written flowchart to its section source Locator. */
export const toDeckFlow = (raw: ModelDeckFlow, sourceId: string): DeckFlow => ({
  id: raw.id,
  title: raw.title,
  cite: { kind: 'page', sourceId, page: raw.page },
  nodes: raw.nodes.map((n) => ({ id: n.id, label: n.label, kind: n.kind, ...opt('note', n.note) })),
  edges: raw.edges.map((e) => ({ from: e.from, to: e.to, ...opt('label', e.label), ...opt('cutoff', e.cutoff) })),
  cases: raw.cases.map((c) => ({ id: c.id, label: c.label, vignette: c.vignette, path: c.path, expected: c.expected, ...opt('cite', c.cite) })),
});

const flowLine = (line: string) => /^@flow:(\w+)$/.exec(line.trim())?.[1];
const placed = (cards: Array<{ lines: string[] }>) => cards.flatMap((c) => c.lines.flatMap((l) => flowLine(l) ?? []));

/**
 * Gives a section's flowcharts and `@flow:` lines ids the rest of the deck does not use, so that a flowchart id names one
 * flowchart and a card shows only a flowchart its own section drew (#267, #279). An id the section draws or places that a
 * stored flowchart or a stored card's line already has moves to the first free "<id>_<n>"; the section's lines and the
 * first flowchart it drew under that id follow it. A later flowchart the section drew under one id gets a free id that no
 * card places, and a note says so.
 */
export function ownFlowIds<C extends { lines: string[] }, F extends { id: string }>(
  cards: C[],
  flows: F[],
  deck: { flows?: Array<{ id: string }> | undefined; cards: Array<Array<{ lines: string[] }> | null> },
): { cards: C[]; flows: F[]; notes: string[] } {
  const taken = new Set([...(deck.flows ?? []).map((f) => f.id), ...placed(deck.cards.flatMap((c) => c ?? []))]);
  const mine = [...flows.map((f) => f.id), ...placed(cards)];
  const used = new Set([...taken, ...mine]);
  const free = (id: string) => {
    // Cut so that "<id>_<n>" stays within FLOW_ID_RE's 41 characters.
    const stem = id.slice(0, 36);
    let n = 2;
    while (used.has(`${stem}_${n}`)) n++;
    used.add(`${stem}_${n}`);
    return `${stem}_${n}`;
  };
  const moved = new Map<string, string>();
  for (const id of new Set(mine)) if (taken.has(id)) moved.set(id, free(id));
  const notes: string[] = [];
  const own = flows.map((f, k) => {
    const first = moved.get(f.id) ?? f.id;
    if (flows.findIndex((g) => g.id === f.id) === k) return { ...f, id: first };
    const id = free(f.id);
    notes.push(`Flowchart "${id}" was drawn under the same id as flowchart "${first}" in this section, so it has an id of its own and no card shows it.`);
    return { ...f, id };
  });
  const place = (line: string) => {
    const to = moved.get(flowLine(line) ?? '');
    return to ? `@flow:${to}` : line;
  };
  return { cards: cards.map((c) => ({ ...c, lines: c.lines.map(place) })), flows: own, notes };
}

/** Converts a stored DeckFlow to the Engine's display shape with a human-readable slide citation. */
export function toDeckDocFlow(flow: DeckFlow, sources: LectureSource[]): DeckDocFlow {
  const source = sources.find((s) => s.id === flow.cite.sourceId);
  return {
    id: flow.id,
    title: flow.title,
    cite: source ? `${source.name}, p.${flow.cite.page}` : `p.${flow.cite.page}`,
    nodes: flow.nodes.map((n) => ({ id: n.id, label: n.label, kind: n.kind, ...opt('note', n.note) })),
    edges: flow.edges.map((e) => ({ from: e.from, to: e.to, ...opt('label', e.label), ...opt('cutoff', e.cutoff) })),
    cases: flow.cases.map((c) => ({ id: c.id, label: c.label, vignette: c.vignette, path: c.path, expected: c.expected, ...opt('cite', c.cite) })),
  };
}

const normalize = (text: string) =>
  text.normalize('NFKC').toLowerCase().replace(/[−–—]/g, '-').replace(/≤/g, '<=').replace(/≥/g, '>=').replace(/\s+/g, ' ').trim();
const escapeRe = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Checks whether a cut-off string appears in the cited slide's text, ignoring operator spacing while keeping numeric/word boundaries. */
export function cutoffInSlide(cutoff: string, slideText: string): boolean {
  const needle = normalize(cutoff);
  if (!needle) return false;
  const hay = normalize(slideText);
  if (!hay) return false;
  const body = needle
    .split(/\s+/)
    .map((p) => escapeRe(p).replace(/<=|>=|[<>=]/g, (op) => `\\s*${op}\\s*`))
    .join('\\s*')
    .replace(/^\\s\*|\\s\*$/g, '');
  const start = /^[a-z0-9]/.test(needle) ? '(?<![a-z0-9]|\\d\\.)' : needle.startsWith('=') ? '(?<![<>!=])' : '';
  const end = /[a-z0-9]$/.test(needle) ? '(?![a-z0-9]|\\.\\d)' : '';
  return new RegExp(`${start}${body}${end}`).test(hay);
}

/** Deterministic flowtest check: ids, node references, acyclicity, every preset case path to its expected outcome, and edge cut-offs in the cited slide. */
export function checkDeckFlow(flow: DeckFlow, slideText: string): FlowCheckProblem[] {
  const out: FlowCheckProblem[] = [];
  const who = `Flowchart "${flow.id}"`;
  const add = (kind: FlowCheckProblem['kind'], message: string) => out.push({ kind, message });
  if (!isSafeFlowId(flow.id)) add('inconsistent', `${who}: id must match /^[a-z0-9][a-z0-9_]{0,40}$/ and cannot be a reserved prototype key.`);

  const nodes = new Map<string, DeckFlow['nodes'][number]>();
  for (const n of flow.nodes) {
    if (!isSafeFlowId(n.id)) add('inconsistent', `${who}: node id "${n.id}" is invalid or a reserved prototype key.`);
    else if (nodes.has(n.id)) add('inconsistent', `${who}: duplicate node id "${n.id}".`);
    else nodes.set(n.id, n);
  }
  if (!flow.nodes.some((n) => n.kind === 'start')) add('inconsistent', `${who}: needs at least one start node.`);
  if (!flow.nodes.some((n) => n.kind === 'outcome')) add('inconsistent', `${who}: needs at least one outcome node.`);

  const adj = new Map<string, Set<string>>();
  for (const e of flow.edges) {
    if (!nodes.has(e.from)) add('inconsistent', `${who}: edge "${e.from} -> ${e.to}" references unknown node "${e.from}".`);
    if (!nodes.has(e.to)) add('inconsistent', `${who}: edge "${e.from} -> ${e.to}" references unknown node "${e.to}".`);
    if (e.from === e.to) add('inconsistent', `${who}: edge "${e.from} -> ${e.to}" is a self-loop.`);
    else if (nodes.has(e.from) && nodes.has(e.to)) adj.set(e.from, (adj.get(e.from) ?? new Set()).add(e.to));
    if (e.cutoff && !cutoffInSlide(e.cutoff, slideText)) {
      add('unsupported', `${who}: cut-off "${e.cutoff}" on edge "${e.from} -> ${e.to}" does not appear in cited slide p.${flow.cite.page} text.`);
    }
  }

  const color = new Map<string, number>();
  const hasCycle = (id: string): boolean => {
    color.set(id, 1);
    for (const to of adj.get(id) ?? []) {
      const c = color.get(to) ?? 0;
      if (c === 1 || (c === 0 && hasCycle(to))) return true;
    }
    color.set(id, 2);
    return false;
  };
  if ([...nodes.keys()].some((id) => !color.has(id) && hasCycle(id))) {
    add('inconsistent', `${who}: graph contains a cycle; a decision flowchart must be acyclic.`);
  }

  const caseIds = new Set<string>();
  for (const c of flow.cases) {
    const label = `${who}, case "${c.label}"`;
    if (!isSafeFlowId(c.id)) add('inconsistent', `${label}: case id "${c.id}" is invalid or a reserved prototype key.`);
    else if (caseIds.has(c.id)) add('inconsistent', `${label}: duplicate case id "${c.id}".`);
    else caseIds.add(c.id);
    if (c.path.length < 2) { add('inconsistent', `${label}: path must walk from a start node to an outcome node.`); continue; }
    if (nodes.get(c.path[0]!)?.kind !== 'start') add('inconsistent', `${label}: path starts at "${c.path[0]}", which is not a start node.`);
    const seen = new Set<string>();
    for (let i = 0; i < c.path.length; i++) {
      const id = c.path[i]!;
      if (seen.has(id)) { add('inconsistent', `${label}: path repeats node "${id}".`); break; }
      seen.add(id);
      if (i + 1 < c.path.length && !adj.get(id)?.has(c.path[i + 1]!)) add('inconsistent', `${label}: no edge from "${id}" to "${c.path[i + 1]}".`);
    }
    if (c.path.at(-1) !== c.expected) add('inconsistent', `${label}: path ends at "${c.path.at(-1)}", expected "${c.expected}".`);
    if (nodes.get(c.expected)?.kind !== 'outcome') add('inconsistent', `${label}: expected node "${c.expected}" is not an outcome node.`);
  }
  return out;
}
