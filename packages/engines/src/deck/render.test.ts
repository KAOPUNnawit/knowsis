import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';
import { FIXTURE, FLOW_FIXTURE, SUB_FIXTURE, WIDE_FLOW_FIXTURE, XSS_FLOW_FIXTURE } from './deck.fixture.ts';
import flowApp from './flow-app.js?raw';
import { type DeckDoc, deckSlug, renderDeck, renderDeckPdf } from './render.ts';

const student = renderDeck(FIXTURE, 'student');
const tutor = renderDeck(FIXTURE, 'tutor');
const script = (html: string) => html.slice(html.indexOf('<script>'), html.lastIndexOf('</script>'));

/** Runs a rendered deck's engine and data (lib.js, the sections, lite-engine.js, the card specs) as the page does, up to
 * the deck app, and returns the bundled engine's CVS with each concept card's html as the deck shows it. */
function engine(html: string) {
  const code = html.slice(html.indexOf('<script>\n') + 9);
  const page: Record<string, unknown> = {};
  page.window = page;
  runInNewContext(code.slice(0, code.indexOf('\n', code.indexOf('\nwindow.DECK = ') + 1)), page);
  const CVS = page.CVS as { sections: Array<{ items: Array<{ id: string; html?: string }> }>; li: (text: string) => string };
  return { CVS, card: (id: string) => CVS.sections.flatMap((s) => s.items).find((it) => it.id === id)!.html! };
}

describe('deck Engine', () => {
  it('names the deck after this course everywhere the source deck named its own', () => {
    for (const html of [student, tutor]) {
      for (const theirs of ['NS I', 'nsdeck', 'nstutor', 'ns-peer-82', 'kaopunnawit', 'Peer Support 82</b><small>Anatomy']) expect(html).not.toContain(theirs);
      expect(html).toContain('<b>Peer support 82</b>');
    }
    expect(student).toContain('<small>Regulation of blood pressure · 1 topic</small>');
    expect(student).toContain("localStorage.getItem(DECK.key + ':deck:' + k)");
    expect(tutor).toContain("localStorage.getItem(DECK.key + ':deck:pos')");
    expect(tutor).toContain('new BroadcastChannel(DECK.key)');
    expect(student).toContain('window.DECK = {"key":"cvs1-fixture"');
  });

  it('gives the student deck its Reset progress button and the tutor deck its notes, script and PDF links', () => {
    expect(student).toContain('id="resetBtn">Reset progress</button>');
    expect(tutor).not.toContain('resetBtn');
    expect(tutor).toContain('window.TUTOR_NOTES = {"R-C1":{"b":["เปรียบเหมือน thermostat ของความดัน"],"d":["BP -> sinus -> NTS -> vagus"]}}');
    expect(tutor).toContain('"say":{"R-C1":"Follow the arrows.","R1":"Which nerve is it?"}');
    expect(tutor).toContain('href=\\"cvs1-regulation-tutor.pdf\\" download>Tutor PDF<\\/a>');
    expect(student).not.toContain('TUTOR_SCRIPT');
  });

  it('keeps a tutor diagram from ending or swallowing the page script', () => {
    const hostile: DeckDoc = structuredClone(FIXTURE);
    hostile.tutor!.notes!['R-C1']!.d = 'A <!-- B\n<script> C\n</script> D';
    const html = renderDeck(hostile, 'tutor');
    expect(script(html)).not.toMatch(/<!--|<\/script/);
    expect(html).toContain('"d":["A <\\!-- B","<script> C","<\\/script> D"]');
  });

  it('keeps each card line’s block syntax and escapes the text after it', () => {
    const hostile: DeckDoc = structuredClone(FIXTURE);
    const card = hostile.sections[0]!.items[0] as Extract<DeckDoc['sections'][0]['items'][0], { t: 'c' }>;
    card.lines = ['> A → {{B}}', '- <img src=x onerror=alert(1)> and <b>bold</b>', '@F1'];
    const html = renderDeck(hostile, 'student');
    expect(html).toContain('S_("R-C1", ["> A → {{B}}","- &lt;img src=x onerror=alert(1)&gt; and <b>bold<\\/b>","@F1"]);');
  });

  it('never lets model text close the script or add a tag', () => {
    const hostile: DeckDoc = structuredClone(FIXTURE);
    hostile.title = 'Regulation </script><script>alert(1)</script>';
    const q = hostile.sections[0]!.items[1] as Extract<DeckDoc['sections'][0]['items'][0], { t: 'q' }>;
    q.q = '<iframe src=//x></iframe> which nerve?';
    const html = renderDeck(hostile, 'student');
    expect(html.match(/<\/script/gi)).toHaveLength(1);
    expect(script(html)).not.toMatch(/<iframe|<script>alert/);
  });

  it('refuses a figure or link that is not a web address, an image or a relative path, and a key with spaces', () => {
    const bad: DeckDoc = structuredClone(FIXTURE);
    (bad.sections[0]!.items[0] as { figures: Array<{ src: string }> }).figures[0]!.src = 'javascript:alert(1)';
    expect(() => renderDeck(bad, 'student')).toThrow(/must be a web address/);
    expect(() => renderDeck({ ...FIXTURE, key: 'cvs 1' }, 'student')).toThrow(/letters, digits and hyphens/);
  });

  it('reads the engine files exactly as copied from ns-peer-tutoring at ff3df6e', () => {
    const pinned: Record<string, string> = {
      'base.css': '410e5f7f8ec7a52ad083b89a9a68e8cb1075e837097d1fbc11cf7225d62a7a58',
      'deck-app.js': '86220dd1ed974095993fc755c7ca7f61d6b123fbfc58a764dfff8ec46a3c319d',
      'deck-body.html': 'd0d5a6e4cf8a09382f14101ab765cffc48c9f5ab79dac96d9cad9208b50bd815',
      'deck.css': 'e69676afc10bcdd2d8d360311f62b45f4ec79da47e34f089b3f062f15200dc39',
      'lib.js': '614bb5357c1d5b07abff87fba8f673a0715138089580067416e51d381d6501aa',
      'lite-engine.js': '2071cad5f9fe8044f42b9e5466ec1ebcaa8b200690d46d8c5f9238e6370dfac0',
      'notes-app.js': 'e12f58e9f6b4de0fbac57e8c9ff3894662ea5d2c7079831694bb710f26f9534d',
      'notes-body.html': 'de744a93ccab3cad5f3bb11dc6d61064610446e77a771bcb01298c8467de11a4',
      'notes.css': 'cde520975b04b5fecad2eaaf8f8a7ef4e89aa6f82adbff962286bf33f82f992b',
      'print.css': 'eb9f831b428592dec56e05094b01926ab6a7906e3a9354fd8c02fd703afd501d',
    };
    const dir = new URL('../../../../prompts/peer-tutoring/engine/', import.meta.url);
    const actual = Object.fromEntries(Object.keys(pinned).map((f) => [f, createHash('sha256').update(readFileSync(new URL(f, dir))).digest('hex')]));
    expect(actual).toEqual(pinned);
  });
});

describe('sub-points, run with the bundled engine', () => {
  const html = renderDeck(SUB_FIXTURE, 'student');
  const { CVS, card } = engine(html);

  it('renders a line written "Head:\\n- a\\n- b" as the head and a nested list, in a bullet and in a trap box', () => {
    expect(card('R-C1')).toContain('<ul class="lt-pts"><li>Baroreceptors:<ul class="sub"><li>carotid sinus (<span class="cz">CN IX</span>)</li><li>aortic arch (CN X)</li></ul></li></ul>');
    expect(card('R-C1')).toContain('<div class="lt-trap">Not the same:<ul class="sub"><li>carotid sinus = <span class="cz">baroreceptor</span></li><li>carotid body = chemoreceptor</li></ul></div>');
  });

  it('keeps the first sub-point of a table cell that starts with one, with no literal "- "', () => {
    expect(card('R-C1')).toContain('<td>Carotid sinus</td><td><ul class="sub"><li><span class="cz">stretch</span> of the wall</li><li>signals via CN IX</li></ul></td>');
    expect(card('R-C1')).not.toMatch(/<td>-|<li>- /);
  });

  it('renders a Thai bullet with sub-points as its head and a nested list, in every Thai list the decks draw', () => {
    expect(CVS.li('Carotid sinus nerve:\n- มาจาก <b>CN IX</b>\n- ส่งสัญญาณไป NTS')).toBe('<li>Carotid sinus nerve:<ul class="sub"><li>มาจาก <b>CN IX</b></li><li>ส่งสัญญาณไป NTS</li></ul></li>');
    expect(CVS.li('BP ↑ → HR ↓')).toBe('<li>BP ↑ → HR ↓</li>');
    for (const page of [html, renderDeck(SUB_FIXTURE, 'tutor')]) expect(script(page)).not.toMatch(/'<li>' \+ (b|p|t|x) \+ '<\/li>'/);
  });

  it('renders a card with no sub-point to the same text as before; only its chain, trap and paragraph boxes are divs', () => {
    // R-C1 of the fixture deck as the engine at ns-peer-tutoring ff3df6e rendered it, without its figure.
    const before =
      '<div class="two lt-two"><div class="lt"><p class="lt-chain">BP ↑ <span class="lt-ar">→</span> wall stretch <span class="lt-ar">→</span> carotid sinus (<span class="cz">CN IX</span>) + aortic arch (CN X) <span class="lt-ar">→</span> <span class="cz">NTS</span></p><p class="lt-chain">Then: vagus ↑ <span class="lt-ar">→</span> HR ↓ · sympathetic ↓ <span class="lt-ar">→</span> BP back down</p><p class="lt-trap">Carotid sinus = <span class="cz">baroreceptor</span> · carotid body = chemoreceptor</p></div><div class="lt-figs"></div></div>';
    const plain = engine(student).card('R-C1').replace(/<figure[\s\S]*?<\/figure>/g, '');
    const text = (h: string) => h.replace(/<[^>]+>/g, '');
    expect(text(plain)).toBe(text(before));
    expect(plain).toBe(before.replace(/<p (class="lt-\w+")>/g, '<div $1>').replace(/<\/p>/g, '</div>'));
  });
});

describe('AC-based learning PDF page', () => {
  const pdf = renderDeckPdf(FIXTURE, 'ac', { links: FIXTURE.links });
  const withTitle = (title: string) => renderDeckPdf({ ...FIXTURE, title }, 'ac');

  it('is named after the deck, so Chrome offers that file name, and prints the deck title in the page footer', () => {
    expect(pdf).toContain('<title>cvs-i-regulation-of-blood-pressure-ac-based-learning</title>');
    expect(pdf).toContain('@bottom-left { content: "CVS I: Regulation of blood pressure · AC-based learning";');
    for (const theirs of ['NS I', 'nsdeck', 'nstutor', 'ns-peer-82', 'kaopunnawit.github.io', 'ns1-anatomy', 'Anatomy, Physiology']) expect(pdf).not.toContain(theirs);
  });

  it('carries the deck’s data and the page builder, with no tutor layers', () => {
    expect(pdf).toContain('window.DECK = {"key":"cvs1-fixture"');
    expect(pdf).toContain('CVS.add({"id":"R"');
    expect(pdf).toContain('S_("R-C1", ["> BP ↑ → wall stretch');
    expect(pdf).toContain('window.THAI_EXPLAIN = {"R-C1":["<b>Baroreflex<\\/b>');
    expect(pdf).toContain('window.PRINT = {"kind":"ac","label":"AC-based learning"};');
    expect(pdf).toContain("document.documentElement.setAttribute('data-fitted', '1')");
    expect(pdf).not.toMatch(/window\.TUTOR_\w+ =/);
    expect(pdf).not.toContain('deck-app');
  });

  it('draws a QR code for each link it is given and none without links', () => {
    expect(pdf).toContain('"caption":"Scan to open the interactive deck"');
    expect(pdf).toMatch(/"svg":"<svg xmlns=/);
    expect(withTitle('x')).toContain('"links":[]');
  });

  it('keeps a hostile title inside the footer string, the file name and the page script', () => {
    const html = withTitle('Heme </style><script>alert(1)</script> "x" \\');
    expect(html.match(/<\/style/gi)).toHaveLength(1);
    expect(html.match(/<\/script/gi)).toHaveLength(1);
    expect(html).toContain('<title>heme-style-script-alert-1-script-x-ac-based-learning</title>');
    expect(html).toContain('content: "Heme \\3c /style>\\3c script>alert(1)\\3c /script> \\22 x\\22  \\5c  · AC-based learning"');
  });

  it('names a Thai title by its letters and falls back when a title has none', () => {
    expect(deckSlug('CVS I: Regulation of blood pressure')).toBe('cvs-i-regulation-of-blood-pressure');
    expect(deckSlug('ระบบหัวใจ I · Café')).toBe('ระบบหัวใจ-i-cafe');
    expect(withTitle('★')).toContain('<title>deck-ac-based-learning</title>');
  });
});

describe('Tutor PDF page', () => {
  const pdf = renderDeckPdf(FIXTURE, 'tutor', { links: FIXTURE.links });

  it('is named <course-topic>-tutor, so Chrome offers that file name, and prints "Tutor guide" in the page footer', () => {
    expect(pdf).toContain('<title>cvs-i-regulation-of-blood-pressure-tutor</title>');
    expect(pdf).toContain('@bottom-left { content: "CVS I: Regulation of blood pressure · Tutor guide";');
    expect(renderDeckPdf({ ...FIXTURE, title: 'ระบบหัวใจ I' }, 'tutor')).toContain('<title>ระบบหัวใจ-i-tutor</title>');
    for (const theirs of ['NS I', 'nsdeck', 'nstutor', 'ns-peer-82', 'kaopunnawit.github.io', 'ns1-anatomy', '· AC-based learning"']) expect(pdf).not.toContain(theirs);
  });

  it('carries the tutor layers the AC-based learning PDF leaves out', () => {
    expect(pdf).toContain('window.PRINT = {"kind":"tutor","label":"Tutor guide"};');
    expect(pdf).toContain('window.TUTOR_NOTES = {"R-C1":{"b":["เปรียบเหมือน thermostat ของความดัน"],"d":["BP -> sinus -> NTS -> vagus"]}}');
    expect(pdf).toContain('"say":{"R-C1":"Follow the arrows.","R1":"Which nerve is it?"}');
    expect(pdf).toContain('window.THAI_SEC = {"R":{"big":"ความดันขึ้น');
    expect(renderDeckPdf(FIXTURE, 'ac')).not.toMatch(/window\.TUTOR_\w+ =/);
  });

  it('keeps a tutor diagram from ending or swallowing the page script', () => {
    const hostile: DeckDoc = structuredClone(FIXTURE);
    hostile.tutor!.notes!['R-C1']!.d = 'A <!-- B\n<script> C\n</script> D';
    const html = renderDeckPdf(hostile, 'tutor');
    expect(html.match(/<\/script/gi)).toHaveLength(1);
    expect(script(html)).not.toMatch(/<!--/);
    expect(html).toContain('"d":["A <\\!-- B","<script> C","<\\/script> D"]');
  });
});

describe('deck flowcharts (interactive and static PDF)', () => {
  it('embeds flowchart data, CSS and renderer only when flows are present', () => {
    expect(student).not.toContain('window.DECK_FLOWS');
    const live = renderDeck(FLOW_FIXTURE, 'student');
    const liveTutor = renderDeck(FLOW_FIXTURE, 'tutor');
    const acPdf = renderDeckPdf(FLOW_FIXTURE, 'ac');
    const tutorPdf = renderDeckPdf(FLOW_FIXTURE, 'tutor');
    for (const html of [live, liveTutor, acPdf, tutorPdf]) {
      expect(html).toContain('window.DECK_FLOWS = [{"id":"audiogram"');
      expect(html).toContain('.flowx {');
      expect(html).toContain('window.FLOWS = {');
      expect(html).toContain('"@flow:audiogram"');
    }
    expect(acPdf).toContain('window.FLOWS.printHtml(id)');
    expect(tutorPdf).toContain('window.FLOWS.printHtml(id)');
  });

  it('neutralizes hostile XSS and script-breakout payloads across every flowchart field and rejects unsafe ids', () => {
    for (const html of [renderDeck(XSS_FLOW_FIXTURE, 'student'), renderDeckPdf(XSS_FLOW_FIXTURE, 'ac')]) {
      expect(html.match(/<\/script/gi)).toHaveLength(1);
      expect(script(html)).not.toContain('</script>');
      expect(html).not.toContain('onclick=');
    }
    const badFlowId: DeckDoc = { ...FLOW_FIXTURE, flows: [{ ...FLOW_FIXTURE.flows![0]!, id: 'constructor' }] };
    expect(() => renderDeck(badFlowId, 'student')).toThrow(/Invalid flowchart id/);
    const badNodeId: DeckDoc = {
      ...FLOW_FIXTURE,
      flows: [{ ...FLOW_FIXTURE.flows![0]!, nodes: [{ id: '__proto__', label: 'x', kind: 'start' }] }],
    };
    expect(() => renderDeck(badNodeId, 'student')).toThrow(/Invalid flowchart node id/);
    const badNodeKind: DeckDoc = {
      ...FLOW_FIXTURE,
      flows: [{
        ...FLOW_FIXTURE.flows![0]!,
        nodes: [{ id: 'q1', label: 'x', kind: 'decision" onmouseover="window.pwned=4' as 'decision' }],
      }],
    };
    expect(() => renderDeck(badNodeKind, 'student')).toThrow(/Invalid flowchart node kind/);

    // Even if a direct caller bypasses checkedFlows, flow-app.js whitelists node.kind.
    const fakeWin: Record<string, unknown> = { PRINT: true, DECK_FLOWS: badNodeKind.flows };
    new Function('window', flowApp)(fakeWin);
    const rendered = (fakeWin.FLOWS as { printHtml: (id: string) => string }).printHtml('audiogram');
    expect(rendered).not.toContain('onmouseover');
    expect(rendered).toContain('class="fx-node k-decision"');
  });

  it('expands SVG viewBox for 6-box layers and wraps Thai text on grapheme boundaries', () => {
    const fakeWin: Record<string, unknown> = { PRINT: true, DECK_FLOWS: WIDE_FLOW_FIXTURE.flows };
    new Function('window', flowApp)(fakeWin);
    const svg = (fakeWin.FLOWS as { printHtml: (id: string) => string }).printHtml('audiogram');
    const vb = /viewBox="0 0 (\d+) (\d+)"/.exec(svg);
    expect(vb).not.toBeNull();
    const W = Number(vb![1]);
    expect(W).toBeGreaterThan(760);
    const rects = [...svg.matchAll(/<g class="fx-node[^"]*"><rect x="(-?\d+)" y="\d+" width="(\d+)"/g)];
    expect(rects).toHaveLength(7);
    for (const [, xs, ws] of rects) {
      const x = Number(xs), w = Number(ws);
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x + w).toBeLessThanOrEqual(W);
    }
    const lines = [...svg.matchAll(/<text class="fx-t"[^>]*>([^<]+)<\/text>/g)].map((m) => m[1]!);
    const thaiLines = lines.filter((l) => /[\u0E00-\u0E7F]/.test(l));
    expect(thaiLines.length).toBeGreaterThan(1);
    for (const line of thaiLines) expect(line, line).not.toMatch(/^[\u0E31\u0E34-\u0E3A\u0E47-\u0E4E]/);
  });
});
