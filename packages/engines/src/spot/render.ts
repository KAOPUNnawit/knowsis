import { escapeHtml } from '../handout/render.ts';
import css from './spot.css?raw';

// The spot-test Engine (ADR 0003): a printable PDF that alternates a station's question page and its answer page, in the
// layout of prompts/spot-qa. Text is always escaped.

/** What a box of a connection map stands for: its name in the colour key, its line and its fill. */
const KINDS = {
  artery: ['artery', '#b3261e', '#fdecea'],
  vein: ['vein', '#1f5f8b', '#e6f0f8'],
  nerve: ['nerve', '#a67c00', '#fdf5dc'],
  ganglion: ['ganglion', '#8a6d00', '#f5e3a0'],
  lymph: ['lymph', '#2e7d4f', '#e5f4ea'],
  sinus: ['dural sinus', '#5b4bb3', '#ecebfa'],
  structure: ['structure / target', '#6b7280', '#f3f4f7'],
  opening: ['opening', '#8a6d3b', '#fbf4e6'],
  space: ['space / chamber', '#3d6f8a', '#e8f1f5'],
  airway: ['airway', '#0e7c86', '#e3f4f4'],
} as const;
export type MapKind = keyof typeof KINDS;
export const MAP_KINDS = Object.keys(KINDS) as [MapKind, ...MapKind[]];
/** A link's Mermaid arrow, and what the colour key says it means. */
const LINKS = { branch: ['-->', '→ branch / drains to'], both: ['<-->', '↔ connected both ways'], beside: ['-.-', '┄ runs beside, not connected'] } as const;
export type MapLink = keyof typeof LINKS;

/** A summary beside the answers: a map of what connects to what, or a small table where a map makes no sense. */
export type SpotBoard =
  | { title: string; nodes: Array<{ name: string; note?: string | undefined; kind: MapKind }>; links: Array<{ from: number; to: number; type: MapLink }> }
  | { title: string; columns: string[]; rows: string[][] };

export interface SpotQuestion {
  /** As the key numbers it. */
  number: number;
  stem: string;
  options: string[];
  /** The key's letter. */
  answer: string;
  explanation: string;
  /** A doubt about the key that a person chose to print under its answer. */
  note?: string | undefined;
}
export interface SpotTestStation {
  /** Its place in the key, which can skip a number when a page could not be read. */
  number: number;
  /** Names its picture, which `image` finds. */
  id: string;
  chapter: string;
  questions: SpotQuestion[];
  board?: SpotBoard | undefined;
  /** The handout pages that teach it: each names its image, which `image` finds. */
  lecture: Array<{ id: string; handout: string; page: number; shows: string }>;
}
export interface SpotTestDoc {
  title: string;
  course: string;
  /** In the key's order. */
  stations: SpotTestStation[];
}

const COLOURS = ['#8f1d2c', '#1f5f8b', '#2e7d4f', '#7a4fa3', '#b5651d', '#0e7c86', '#a0345e', '#4a5d23', '#3b4a9c'];
const LETTERS = 'ABCDEFGH';
const FONTS = '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Bai+Jamjuree:wght@600;700&family=IBM+Plex+Mono:wght@400;500;600&family=IBM+Plex+Sans+Thai:wght@400;500;600&family=IBM+Plex+Sans:ital,wght@0,400;0,500;0,600;1,400&display=swap">';

/** "1–4, 22–23": runs of consecutive numbers. */
function ranges(numbers: number[], prefix = ''): string {
  const runs: number[][] = [];
  for (const n of numbers.toSorted((a, b) => a - b)) {
    if (runs.at(-1)?.at(-1) === n - 1) runs.at(-1)!.push(n);
    else runs.push([n]);
  }
  return runs.map((run) => prefix + run[0] + (run.length > 1 ? `–${prefix}${run.at(-1)}` : '')).join(', ');
}

/** Options that are only the picture's letters. */
const lettersOnly = (options: string[]) => options.every((option, i) => option === LETTERS[i]);

function optionsHtml(options: string[]): string {
  const letters = lettersOnly(options);
  return `<div class="opts${letters ? ' letters' : ''}">${options.map((option, i) => `<div><b>${LETTERS[i]}</b>${letters ? '' : `<span>${escapeHtml(option)}</span>`}</div>`).join('')}</div>`;
}

const legend = (kinds: readonly MapKind[], links: readonly MapLink[] = []) =>
  `<div class="legend">${kinds.map((kind) => `<span><i style="--c:${KINDS[kind][1]};--b:${KINDS[kind][2]}"></i>${KINDS[kind][0]}</span>`).join('')}${links.map((link) => `<span>${LINKS[link][1]}</span>`).join('')}</div>`;

/** Mermaid reads its own entities, so no name can end its label or add a line. */
const label = (text: string) => text.replace(/\s+/g, ' ').replace(/[^\p{L}\p{N} ]/gu, (c) => `#${c.codePointAt(0)};`);

function boardHtml(board: SpotBoard): string {
  const head = `<h3>${escapeHtml(board.title)}<i>Made by AI: may contain mistakes</i></h3>`;
  if ('rows' in board) {
    const row = (cells: string[], tag: string) => `<tr>${cells.map((cell) => `<${tag}>${escapeHtml(cell)}</${tag}>`).join('')}</tr>`;
    return `<div class="board">${head}<table>${row(board.columns, 'th')}${board.rows.map((cells) => row(cells, 'td')).join('')}</table></div>`;
  }
  if (!board.nodes.length) return '';
  const kinds = MAP_KINDS.filter((kind) => board.nodes.some((node) => node.kind === kind));
  const mermaid = [
    'flowchart LR',
    ...board.nodes.map((node, i) => `n${i}["${label(node.name)}${node.note ? `<br/><small>${label(node.note)}</small>` : ''}"]:::${node.kind}`),
    ...board.links.filter((link) => board.nodes[link.from] && board.nodes[link.to]).map((link) => `n${link.from} ${LINKS[link.type][0]} n${link.to}`),
    ...kinds.map((kind) => `classDef ${kind} stroke:${KINDS[kind][1]},fill:${KINDS[kind][2]}`),
  ].join('\n');
  return `<div class="board map">${head}<pre class="mermaid">${escapeHtml(mermaid)}</pre>${legend(kinds, (Object.keys(LINKS) as MapLink[]).filter((type) => board.links.some((link) => link.type === type)))}</div>`;
}

// Draws the maps, then says that every page is laid out, and marks each page that A4 cannot hold.
// Mermaid routes each line itself, and a line that comes near a box it does not join, or near another line, can read as a
// link that does not exist. So a drawn map counts as true only when each line keeps a clear margin from every box but its
// own two, and from every other line except near a box the two share. Each map is redrawn another way until it is true and
// big enough to read, and left out if no way is.
const SCRIPT = String.raw`(async () => {
  const maps = [...document.querySelectorAll('.mermaid')];
  const WAYS = ['LR', 'TB'].flatMap((direction) => ['stepAfter', 'linear', 'basis', 'step'].map((curve) => ({ direction, curve })));
  const MARGIN = 6;
  const isTrue = (svg) => {
    const box = svg.getBoundingClientRect(), own = svg.viewBox.baseVal;
    if (Math.min(box.width / own.width, box.height / own.height) < 0.6) return false;
    const rects = Object.fromEntries([...svg.querySelectorAll('g.node')].map((node) => [/flowchart-(n\d+)-/.exec(node.id)?.[1], node.getBoundingClientRect()]));
    const links = [...svg.querySelectorAll('path.flowchart-link')].map((path) => {
      const [, from, to] = /L_(n\d+)_(n\d+)/.exec(path.id) ?? [];
      const matrix = path.getScreenCTM();
      return { from, to, points: Array.from({ length: Math.ceil(path.getTotalLength() / 2) + 1 }, (_, at) => path.getPointAtLength(at * 2).matrixTransform(matrix)) };
    });
    if (links.some((link) => !rects[link.from] || !rects[link.to])) return false;
    const near = (p, rect, margin) => p.x > rect.left - margin && p.x < rect.right + margin && p.y > rect.top - margin && p.y < rect.bottom + margin;
    const clear = (link) => Object.entries(rects).every(([id, rect]) => id === link.from || id === link.to || !link.points.some((p) => near(p, rect, MARGIN)));
    // Two lines that share a box may leave it together; anywhere else they keep apart.
    const apart = (a, b) => {
      const shared = [a.from, a.to].filter((id) => id === b.from || id === b.to).map((id) => rects[id]);
      const away = (p) => !shared.some((rect) => near(p, rect, 4 * MARGIN));
      const bs = b.points.filter(away);
      return !a.points.filter(away).some((p) => bs.some((q) => Math.abs(p.x - q.x) < MARGIN && Math.abs(p.y - q.y) < MARGIN));
    };
    return links.every((link, i) => clear(link) && links.slice(i + 1).every((other) => apart(link, other)));
  };
  const draw = async (map, i) => {
    const source = map.textContent;
    for (const [j, { direction, curve }] of WAYS.entries()) {
      mermaid.initialize({ startOnLoad: false, suppressErrorRendering: true, securityLevel: 'strict', theme: 'base', flowchart: { nodeSpacing: 12, rankSpacing: 34, padding: 6, curve }, themeVariables: { fontFamily: 'IBM Plex Sans, sans-serif', fontSize: '15px', lineColor: '#4a5263' } });
      map.innerHTML = (await mermaid.render('map-' + i + '-' + j, source.replace('flowchart LR', 'flowchart ' + direction))).svg;
      if (isTrue(map.querySelector('svg'))) return true;
    }
    return false;
  };
  await Promise.all(['15px', '600 15px'].map((font) => document.fonts.load(font + ' "IBM Plex Sans"'))).catch(() => {});
  await document.fonts.ready;
  if (maps.length) await new Promise((done) => document.head.append(Object.assign(document.createElement('script'), { src: 'https://cdnjs.cloudflare.com/ajax/libs/mermaid/11.12.0/mermaid.min.js', onload: done, onerror: done })));
  for (const [i, map] of maps.entries()) {
    if (await draw(map, i).catch(() => false)) map.dataset.drawn = '';
    else map.closest('.board').remove();
  }
  await Promise.all([...document.images].map((img) => img.decode().catch(() => {})));
  const spills = (el) => el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth + 1;
  for (const page of document.querySelectorAll('.page')) if ([page, ...page.querySelectorAll('.q, .a, .board, .lecture, figure')].some(spills)) page.dataset.overflow = 'yes';
  document.documentElement.dataset.fitted = '';
})();`;

/** The whole test as one printable HTML file: cover, specification, then each station's question page and answer page. */
export function renderSpotTest(doc: SpotTestDoc, image: (id: string) => string | undefined): string {
  const questionPage = (station: SpotTestStation) => 2 * doc.stations.indexOf(station) + 3;
  const chapters = [...new Set(doc.stations.map((s) => s.chapter))].map((name, i) => {
    const mine = doc.stations.filter((s) => s.chapter === name);
    return { name, colour: COLOURS[i % COLOURS.length]!, stations: mine.map((s) => s.number), questions: mine.flatMap((s) => s.questions.map((q) => q.number)), pages: mine.map((s) => questionPage(s)) };
  });
  const last = Math.max(...doc.stations.map((s) => s.number));
  const picture = (id: string, alt: string) => {
    const src = image(id);
    return src ? `<img src="${escapeHtml(src)}" alt="${escapeHtml(alt)}">` : '';
  };
  const footer = (hint: string, page: number) => `<div class="ftr"><span>${escapeHtml(`${doc.title} · ${doc.course}`)}</span><span>${hint}</span><span>${page}</span></div>`;
  const page = (station: SpotTestStation, kind: 'question' | 'key', body: string) => {
    const colour = chapters.find((c) => c.name === station.chapter)!.colour;
    const [pill, hint] = kind === 'question' ? ['QUESTION', 'Answer on the next page →'] : ['ANSWER KEY', ''];
    return `<section class="page ${kind}" style="--cc:${colour}">
<div class="hdr"><div><span class="kind ${kind}">${pill}</span><span class="nth">Station ${station.number} / ${last}</span></div><div><span class="chap">${escapeHtml(station.chapter)}</span><span class="gross">GROSS TABLE</span></div></div>
${body}
${footer(hint, questionPage(station) + (kind === 'question' ? 0 : 1))}
</section>`;
  };
  const stem = (q: SpotQuestion) => `<div class="stem"><span class="qn">Q${q.number}</span>${escapeHtml(q.stem)}</div>`;
  const right = (q: SpotQuestion) => (lettersOnly(q.options) ? q.answer : `${q.answer} · ${q.options[LETTERS.indexOf(q.answer)] ?? ''}`);
  const stations = doc.stations.flatMap((station) => [
    page(station, 'question', `<div class="picture">${picture(station.id, `Station ${station.number}`)}</div>
<div class="qs">${station.questions.map((q) => `<div class="q">${stem(q)}${optionsHtml(q.options)}</div>`).join('')}</div>`),
    page(station, 'key', `<div class="top"><div class="thumb">${picture(station.id, `Station ${station.number}`)}</div><div class="answers">${station.questions
      .map((q) => `<div class="a">${stem(q)}<span class="right">✓ ${escapeHtml(right(q))}</span><p>${escapeHtml(q.explanation)}</p>${q.note ? `<p class="note">Key note: ${escapeHtml(q.note)}</p>` : ''}</div>`)
      .join('')}</div></div>${station.board ? boardHtml(station.board) : ''}${
      station.lecture.length
        ? `<div class="lecture"><h3>From the lecture</h3><div class="figures">${station.lecture
            .map((l) => `<figure><div>${picture(l.id, '')}</div><figcaption><b>${escapeHtml(l.handout)} · p.${l.page}</b> — ${escapeHtml(l.shows)}</figcaption></figure>`)
            .join('')}</div></div>`
        : ''
    }`),
  ]);
  const rows = chapters.map((c) => `<tr><td><span class="dot" style="background:${c.colour}"></span>${escapeHtml(c.name)}</td><td>${ranges(c.stations)}</td><td>${ranges(c.questions, 'Q')}</td><td>${c.pages.join(', ')}</td></tr>`);
  const spec = chapters.map((c) => `<tr><td>${escapeHtml(c.name)}</td><td>${c.stations.length}</td><td>${c.questions.length}</td></tr>`);
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(doc.title)} · questions and answers</title>
${FONTS}
<style>
${css}
</style>
</head>
<body>
<section class="page cover"><h1>${escapeHtml(doc.title)}</h1>${legend(MAP_KINDS)}<table><tr><th>Chapter</th><th>Stations</th><th>Questions</th><th>Question pages</th></tr>${rows.join('')}</table></section>
<section class="page spec"><h2>Table of specification</h2><table><tr><th>Content</th><th>Pictures</th><th>Questions</th></tr>${spec.join('')}</table><p><b>Note:</b> The summary tables and connection diagrams on the answer pages were made by AI and may contain mistakes. Check anything doubtful against your lecture handouts.</p>${footer('', 2).replace('class="ftr"', 'class="ftr" style="margin-top:auto"')}</section>
${stations.join('\n')}
<script>
${SCRIPT}
</script>
</body>
</html>
`;
}
