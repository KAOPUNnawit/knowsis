import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { generate } from 'lean-qr';
import { toSvgSource } from 'lean-qr/extras/svg';
import { describe, expect, it } from 'vitest';
import { FIXTURE, hostile } from './case.fixture.ts';
import { renderCase, renderCasePdf } from './render.ts';

type Slide = { id: string; kind: string; sec: number; t?: number; a?: number; tag?: string; src?: string; bonus?: boolean };
type Slides = { slides: Slide[] };
const student = renderCase(FIXTURE, 'student');
const tutor = renderCase(FIXTURE, 'tutor');
const sha = (url: URL) => createHash('sha256').update(readFileSync(url)).digest('hex');
/** A value the page sets on `window`, read back from the page's script. */
const global = <T>(html: string, name: string) => JSON.parse(new RegExp(`window\\.${name} = (.*);\\n`).exec(html)![1]!) as T;

describe('case Engine', () => {
  it('reads the engine files exactly as copied from acute-limb-ischemia at b8fe16b', () => {
    const pinned: Record<string, string> = {
      'app.js': '406e7cf6b23b20bd7b96a4c0a6511dc9cce9461d9fff5158f38fcda72e190fa2',
      'style.css': 'dd31125b9f96b1e7ccd93c138d0394dab72f3247540befa9ae7d3e3e310307f8',
      'index.html': '938e8478c6d5d2f369cd6de938c95acc20aa298c4cb73fdf0d6c8f58f428b8c9',
      'tutor.html': '68898eaa65601bbbb691cfc2b9d15314bc7db880b87a0b56b9ceca1eaa099c2e',
      'live.js': '4f899396f13761dba25cb2d49ea6caed124c22a13bbcdca3b00d23db03a9245c',
      'config.js': '74a04929587eb70f317d3124af185ab11932322f1605f7a092899c971757a6f4',
      'package.json': '3aa503efb4b8fe7c3ab6840fa0164e7119f6f68af7b0e9849a524864f3398f98',
      'tools/build-pdf.js': 'ee83bf1bda697c9ffc981d8347a3da64e7100dc554816833c387a29ea01ef64b',
      'tools/build-qr.js': 'cc6972964fe2b3a25d12d5cefd7f0ff5b2096a47b6efe1715f5c6776a64808a8',
      'vendor/mqtt.min.js': '75873d04a6400bbbac093b3602caf06f44ed92ee032925e1f4f21c03eba05a4e',
    };
    const dir = new URL('../../../../prompts/case-presentation/engine/', import.meta.url);
    expect(Object.fromEntries(Object.keys(pinned).map((file) => [file, sha(new URL(file, dir))]))).toEqual(pinned);
  });

  it('draws the slides of the case it was transcribed from, in that case’s order', () => {
    const source = new URL('./acute-limb-ischemia.slides.js', import.meta.url);
    expect(sha(source)).toBe('41a51617e916007cd576b6f1fddf736bc9576e9e3adf60c1c5550dfc3f3ed21e');
    const window: { ALI?: Slides } = {};
    new Function('window', readFileSync(source, 'utf8'))(window);
    const facts = ({ slides }: Slides) => slides.map(({ id, kind, sec, t, a, tag, src, bonus }) => ({ id, kind, sec, t, a, tag, src, bonus }));
    expect(facts(global<Slides>(student, 'ALI'))).toEqual(facts(window.ALI!));
  });

  it('names the case after this case everywhere the source case named its own', () => {
    const other = { ...FIXTURE, key: 'cvs2-case9', title: 'Pulmonary fibrosis', course: 'CVS II · Case 9', address: 'https://example.github.io/ipf/' };
    delete other.pdf;
    const [page, tutorPage] = [renderCase(other, 'student'), renderCase(other, 'tutor')];
    for (const html of [page, tutorPage]) {
      for (const theirs of ["'ali:'", 'ali-case4', 'punnawit9285', 'acute-limb-ischemia', 'CVS I &#183;', 'Download PDF']) expect(html).not.toContain(theirs);
      expect(html).toContain('new BroadcastChannel("cvs2-case9")');
      expect(html).toContain('localStorage.getItem("cvs2-case9" + \':\' + k)');
    }
    expect(page).toContain('<title>Pulmonary fibrosis · CVS II · Case 9</title>');
    expect(page).toContain('<h1>\' + "Pulmonary fibrosis" + \'</h1>');
    expect(tutorPage).toContain('<title>Tutor · Pulmonary fibrosis</title>');
    const preloaded = JSON.parse(/(\[[^\]]*\])\.forEach\(function \(f\) \{ new Image/.exec(student)![1]!) as string[];
    expect(preloaded.sort()).toEqual(['af-doglab.png', 'cxr-ac81.jpg', 'ecg-fig10-1.png', 'fast-ap-labslide.png', 'jvp-ac80.png', 'jvp-normal.png', 'ld1-lecture-crop.png', 'ld1-lecture-slide62.png']);
  });

  it('gives each slide a QR code that opens that slide, and the cover the site itself', () => {
    const qr = global<Record<string, string>>(student, 'ALI_QR');
    const ids = global<Slides>(student, 'ALI').slides.map(({ id }) => id);
    expect(Object.keys(qr)).toEqual(ids);
    for (const id of ids) {
      const address = FIXTURE.address + (id === 'start' ? '' : `#${id}`);
      expect(qr[id]).toBe(toSvgSource(generate(address), { on: '#000000', off: '#ffffff', pad: 4 }));
    }
  });

  it('keeps the live room off and the presenter’s details out of the published pages', () => {
    for (const html of [student, tutor]) {
      expect(html).not.toMatch(/mqtt|ALI_LIVE|wss?:\/\/|<script src/);
      expect(html).toContain("window.ALI_PRESENTER = { name: '', id: '', group: '' };");
    }
    expect(readFileSync(new URL('../../../../prompts/case-presentation/engine/config.js', import.meta.url), 'utf8')).toContain('relays: []');
  });

  it('never lets text from a model close the script, add a tag or open a link to anything but https', () => {
    const attack = hostile(FIXTURE);
    expect(JSON.stringify(attack).split('window.pwned').length).toBeGreaterThan(600);
    for (const view of ['student', 'tutor'] as const) {
      const clean = view === 'student' ? student : tutor;
      const html = renderCase(attack, view);
      for (const tag of ['<script', '</script', '<style', '</style', '<img src=x']) expect(html.split(tag).length).toBe(clean.split(tag).length);
      expect(html).toContain('&lt;img src=x onerror=&quot;window.pwned=1&quot;&gt;&lt;/script&gt;&lt;script&gt;');
    }
    const link = structuredClone(FIXTURE);
    link.slides[0]!.say = '<a>javascript:alert(1)</a> <a>https://example.com/"><script></a>';
    expect(renderCase(link, 'student')).not.toMatch(/href=\\"javascript|"><script/);
  });

  it('encodes cloze and tap delimiters in alt and href attributes so the Engine never breaks out of them', () => {
    const doc = structuredClone(FIXTURE);
    doc.slides = [
      {
        id: 'c1',
        kind: 'concept',
        sec: 0,
        t: 10,
        tag: 'C',
        say: 's',
        title: 'Cloze in attr',
        body: [
          {
            block: 'two',
            figure: { file: 'cxr-ac81.jpg', caption: 'Cap {{secret}} end', source: 'Src' },
            right: { block: 'note', text: 'Link <a>https://example.com/{{blank}}</a>' },
          },
        ],
      },
      {
        id: 'tap1',
        kind: 'tap',
        sec: 0,
        t: 10,
        tag: 'T',
        say: 's',
        title: 'Tap in href',
        text: 'See <a>https://example.com/[[+hit]]</a> and [[+ok]]',
        why: ['Because.'],
      },
    ];
    const html = renderCase(doc, 'student');
    const ali = global<{ slides: Array<{ id: string; html?: string; text?: string }> }>(html, 'ALI');
    const conceptHtml = ali.slides.find((s) => s.id === 'c1')!.html!;
    expect(conceptHtml).toContain('alt="Cap &#123;&#123;secret&#125;&#125; end"');
    expect(conceptHtml).toContain('<figcaption>Cap {{secret}} end');
    expect(conceptHtml).toContain('href="https://example.com/&#123;&#123;blank&#125;&#125;"');
    const tapText = ali.slides.find((s) => s.id === 'tap1')!.text!;
    expect(tapText).toContain('href="https://example.com/&#91;&#91;+hit&#93;&#93;"');
    expect(tapText).toContain('and [[+ok]]');
  });

  it('keeps medical inequalities intact in plain text while stripping allowed mark tags', () => {
    const doc = structuredClone(FIXTURE);
    doc.title = 'SpO2 < 90% and HR > 100';
    doc.course = '<b>CVS</b> I';
    doc.slides = [
      {
        id: 'c1',
        kind: 'concept',
        sec: 0,
        t: 10,
        tag: 'C',
        say: 's',
        title: 'Vitals',
        body: [
          {
            block: 'two',
            figure: { file: 'cxr-ac81.jpg', caption: 'SpO2 < 90% and HR > 100 with <b>hypoxia</b>', source: 'Src' },
            right: { block: 'note', text: 'Note' },
          },
        ],
      },
    ];
    const html = renderCase(doc, 'student');
    expect(html).toContain('<title>SpO2 &lt; 90% and HR &gt; 100 · CVS I</title>');
    const ali = global<{ slides: Array<{ id: string; html?: string }> }>(html, 'ALI');
    expect(ali.slides.find((s) => s.id === 'c1')!.html).toContain('alt="SpO2 &lt; 90% and HR &gt; 100 with hypoxia"');
  });

  it('hides More practice when there are no bonus slides and guards empty flow.order', () => {
    const noBonus = structuredClone(FIXTURE);
    noBonus.slides = noBonus.slides.filter((s) => !s.bonus);
    const html = renderCase(noBonus, 'student');
    expect(html).toContain('S.length > FIRST_BONUS ?');
    expect(html).toContain('FLOW.nodes[FLOW.order[0]] ?');
  });

  it('renders a hand-in PDF with all answers open and escaped presenter details only on the PDF cover', () => {
    const pdf = renderCasePdf(FIXTURE, { name: 'Somchai <script>alert(1)</script>', id: '6430012021', group: '7' });
    expect(pdf).toContain('var PDF = true;');
    expect(pdf).toContain('<title>acute-limb-ischemia-hand-in</title>');
    expect(pdf).toContain('Somchai &lt;script&gt;alert(1)&lt;/script&gt;');
    expect(pdf).toContain('6430012021');
    expect(pdf).not.toContain('<script>alert(1)</script>');
    expect(pdf.split('<script').length).toBe(student.split('<script').length);
    for (const html of [student, tutor]) expect(html).not.toMatch(/Somchai|6430012021/);
  });
});
