import { describe, expect, it } from 'vitest';
import { type SpotTestDoc, type SpotTestStation, renderSpotTest } from './render.ts';

const station = (n: number, chapter: string, over: Partial<SpotTestStation> = {}): SpotTestStation => ({
  id: `s${n}`,
  number: n,
  chapter,
  questions: [
    { number: 2 * n - 1, stem: `Identify structure ${n}`, options: ['First thing', 'Second thing'], answer: 'B', explanation: `Why ${n}.` },
    { number: 2 * n, stem: 'Which letter', options: ['A', 'B', 'C'], answer: 'C', explanation: 'Because.' },
  ],
  lecture: [{ id: `l${n}`, handout: 'Nerves', page: 12, shows: 'the nerve' }],
  ...over,
});
const doc: SpotTestDoc = { title: 'Demo test', course: 'Block I', stations: [station(1, 'Nerves'), station(2, 'Bones'), station(3, 'Nerves'), station(4, 'Nerves')] };
const pagesOf = (d: SpotTestDoc) => renderSpotTest(d, (id) => `img/${id}.jpg`).split('<section class="page').slice(1).map((s) => s.split('</section>')[0]!);
const pages = pagesOf(doc);

describe('the spot-test PDF', () => {
  it('is a cover and a specification, then a question page and an answer page for each station in the key’s order', () => {
    expect(pages).toHaveLength(2 + 2 * 4);
    expect(pages.slice(2).map((p) => /^ (question|key)"/.exec(p)?.[1])).toEqual(['question', 'key', 'question', 'key', 'question', 'key', 'question', 'key']);
    expect(pages.slice(2).map((p) => /Station (\d+) \/ 4/.exec(p)?.[1])).toEqual(['1', '1', '2', '2', '3', '3', '4', '4']);
    // The footer's page numbers are the PDF's own.
    expect(pages.slice(1).map((p) => /<span>(\d+)<\/span><\/div>\s*$/.exec(p)?.[1])).toEqual(['2', '3', '4', '5', '6', '7', '8', '9', '10']);
  });

  it('shows a station’s picture and questions, and no answer, on its question page', () => {
    const question = pages[2]!;
    expect(question).toContain('<img src="img/s1.jpg" alt="Station 1">');
    expect(question).toContain('<span class="qn">Q1</span>Identify structure 1');
    expect(question).toContain('<b>B</b><span>Second thing</span>');
    expect(question).toContain('<div class="opts letters"><div><b>A</b></div><div><b>B</b></div><div><b>C</b></div></div>');
    expect(question).not.toMatch(/✓|Why 1|class="right"/);
  });

  it('shows the key’s answer, the explanation and the handout page it cites on its answer page', () => {
    const key = pages[3]!;
    expect(key).toContain('✓ B · Second thing</span><p>Why 1.</p>');
    expect(key).toContain('✓ C</span><p>Because.</p>');
    expect(key).toContain('<img src="img/l1.jpg" alt=""></div><figcaption><b>Nerves · p.12</b> — the nerve</figcaption>');
  });

  it('lists each chapter’s stations, questions and pages on the cover, and counts them in the specification', () => {
    expect(pages[0]).toContain('Nerves</td><td>1, 3–4</td><td>Q1–Q2, Q5–Q8</td><td>3, 7, 9</td>');
    expect(pages[0]).toContain('Bones</td><td>2</td><td>Q3–Q4</td><td>5</td>');
    expect(pages[1]).toContain('<td>Nerves</td><td>3</td><td>6</td>');
    expect(pages[1]).toContain('made by AI and may contain mistakes');
  });

  it('numbers a station by its place in the key, which can skip one that could not be read', () => {
    const skipped = pagesOf({ ...doc, stations: [station(1, 'Nerves'), station(3, 'Nerves')] });
    expect(skipped.slice(2).map((p) => /Station (\d+) \/ (\d+)/.exec(p)!.slice(1).join('/'))).toEqual(['1/3', '1/3', '3/3', '3/3']);
    expect(skipped[0]).toContain('<td>1, 3</td><td>Q1–Q2, Q5–Q6</td><td>3, 5</td>');
  });

  it('draws a table, or a map whose links go between boxes that exist', () => {
    const table = pagesOf({ ...doc, stations: [station(1, 'Nerves', { board: { title: 'At a glance', columns: ['Part', 'Look'], rows: [['Root', 'pale']] } })] })[3]!;
    expect(table).toContain('<h3>At a glance<i>Made by AI: may contain mistakes</i></h3>');
    expect(table).toContain('<tr><td>Root</td><td>pale</td></tr>');
    const map = pagesOf({ ...doc, stations: [station(1, 'Nerves', { board: {
      title: 'Connections',
      nodes: [{ name: 'Trunk (V3)', note: 'mixed', kind: 'nerve' }, { name: 'Artery', kind: 'artery' }],
      links: [{ from: 0, to: 1, type: 'beside' }, { from: 1, to: 0, type: 'both' }, { from: 0, to: 9, type: 'branch' }],
    } })] })[3]!;
    const source = /<pre class="mermaid">([\s\S]*?)<\/pre>/.exec(map)![1]!.replaceAll('&quot;', '"').replaceAll('&lt;', '<').replaceAll('&gt;', '>').split('\n');
    expect(source.slice(0, 5)).toEqual(['flowchart LR', 'n0["Trunk #40;V3#41;<br/><small>mixed</small>"]:::nerve', 'n1["Artery"]:::artery', 'n0 -.- n1', 'n1 <--> n0']);
    expect(source.join('\n')).not.toContain('n9');
    // Its key names only the kinds and links it uses.
    expect(map.match(/<i style="--c/g)).toHaveLength(2);
    expect(map).toContain('runs beside, not connected');
  });

  it('never lets text become markup, or a map’s text become more map', () => {
    const bad = '"]\nclick n0 "javascript:alert(1)"\n<img src=x onerror=alert(1)>';
    const html = renderSpotTest({
      title: bad, course: bad,
      stations: [station(1, bad, { questions: [{ number: 1, stem: bad, options: [bad, bad], answer: 'A', explanation: bad }], lecture: [{ id: bad, handout: bad, page: 1, shows: bad }], board: { title: bad, nodes: [{ name: bad, note: bad, kind: 'nerve' }], links: [] } })],
    }, (id) => id);
    expect(html).not.toContain('<img src=x');
    const map = /<pre class="mermaid">([\s\S]*?)<\/pre>/.exec(html)![1]!;
    expect(map.split('\n').filter((l) => /^\s*click/.test(l))).toEqual([]);
    expect(map).not.toContain('javascript:');
  });
});
