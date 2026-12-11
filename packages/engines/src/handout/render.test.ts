import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { MDCU_MEDICINE, type SpecialtyProfile } from '@knowsis/core';
import { describe, expect, it } from 'vitest';
import { type HandoutDoc, type StationView, renderHandout } from './render.ts';

const root = fileURLToPath(new URL('../../../../', import.meta.url));

// The porphyrias page from the template's own sample, written as page data.
const doc: HandoutDoc = {
  title: 'Heme metabolism',
  course: 'Hematology · Year 2',
  lecturer: 'Dr. Example',
  sourceName: 'heme_metabolism_2026.pdf',
  pageCount: 40,
  subject: 'cvs',
  numbering: { source: 'slides', labels: { '31': '31', '32': '32', '33': '33', '34': '34', '35': '36' } },
  topics: [
    {
      title: 'The porphyrias',
      from: 31,
      to: 34,
      slides: [31, 32, 33, 34],
      sections: [
        {
          heading: 'Acute intermittent porphyria',
          bullets: [
            { text: 'Deficiency of [[⟨porphobilinogen deaminase⟩]], so ALA and [[porphobilinogen]] accumulate.', pages: [31] },
            { text: 'Abdominal pain, neuropathy and [[port-wine]] urine', contrast: 'whereas the skin is spared.', pages: [32] },
          ],
        },
        { heading: 'Lead poisoning', bullets: [{ text: 'Blood lead <5 µg/dL & falling; inhibits [[⟨ALA dehydratase⟩]].', pages: [34] }] },
      ],
      lookalike: 'not porphyria cutanea tarda, which blisters sun-exposed skin.',
      diagram: { title: 'Heme pathway blocks', mermaid: 'flowchart LR\n  ALA["ALA<br/>⟨ALA dehydratase⟩"] --> PBG\n  class PBG dx' },
      items: [
        {
          stem: 'Which enzyme is deficient in acute intermittent porphyria?',
          options: ['ALA synthase', 'ALA dehydratase', 'Porphobilinogen deaminase', 'Uroporphyrinogen decarboxylase', 'Ferrochelatase'],
          source: 'AC70 · AC74 · AC81',
          answer: 'C',
          explanation: 'Precursors pile up behind the porphobilinogen deaminase block.',
        },
        {
          stem: 'สารตะกั่วยับยั้งเอนไซม์ใดบ้างในการสังเคราะห์ heme',
          gloss: 'Which enzymes of heme synthesis does lead inhibit?',
          source: 'AC77',
          answer: 'ALA dehydratase and ferrochelatase',
          explanation: 'So ALA and protoporphyrin accumulate.',
        },
      ],
      hook: {
        show: 'House M.D.',
        season: 1,
        episode: 22,
        title: 'Honeymoon',
        topic: 'Acute intermittent porphyria',
        summary: 'House treats Mark, whose stomach pain and normal tests hide a failing brain.',
      },
    },
  ],
  summaries: [
    {
      title: 'Summary',
      from: 31,
      to: 35,
      sections: [{ heading: 'Porphyrias', bullets: [{ text: 'PBG deaminase deficiency → [[acute intermittent porphyria]].', pages: [31, 35] }] }],
      items: [{ stem: 'Quiz: Which vitamin does ALA synthase need?', source: 'Check', answer: 'Vitamin B6', explanation: '' }],
    },
  ],
};

const image = (page: number) => `slides/${String(page).padStart(3, '0')}.jpg`;
const html = renderHandout(doc, { profile: MDCU_MEDICINE, image });

describe('handout Engine', () => {
  it('uses the template from PROMPT.md unchanged', () => {
    expect(() => execFileSync('node', ['scripts/sync-handout-template.mjs', '--check'], { cwd: root })).not.toThrow();
    expect(html).toContain('function fit() {');
    expect(html).toContain('.page { --lh: 1.45;');
  });

  it('prints one section per page: cover, topics, then summaries', () => {
    expect(html.match(/<section class="page/g)).toHaveLength(3);
    expect(html).toContain('<body data-subject="cvs">');
  });

  it('heads each topic page with its slide range and handout page number', () => {
    expect(html).toContain('<span>Heme metabolism · Topic 1 of 1</span><span><b>Slides 31–34</b> · p. 2</span>');
    expect(html).toContain('<figure class="slide" data-page="31"><img src="slides/031.jpg" alt=""><figcaption>s31</figcaption></figure>');
  });

  it('turns page data into the template’s markup', () => {
    expect(html).toContain('<h2>Acute intermittent porphyria <small>s31–32</small></h2>');
    expect(html).toContain('Deficiency of <span class="k">⟨porphobilinogen deaminase⟩</span>, so ALA');
    expect(html).toContain('<span class="k">port-wine</span> urine<br>* whereas the skin is spared.</li>');
    expect(html).toContain('<div class="aid">\n        <p>x.) not porphyria cutanea tarda');
    expect(html).toContain('<span>C. Porphobilinogen deaminase</span>');
    expect(html).toContain('<span class="src">AC70 · AC74 · AC81</span>');
    expect(html).toContain('<span class="gloss">(Which enzymes of heme synthesis does lead inhibit?)</span>');
    expect(html).toContain('<p><b>1. C</b> Precursors pile up');
    expect(html).toContain('<p><b>2.</b> ALA dehydratase and ferrochelatase. So ALA');
    expect(html).toContain('<b>Netflix-based learning</b> · House M.D. S1E22 “Honeymoon” (Acute intermittent porphyria): House treats Mark');
    expect(html).toContain('<span>AI-generated diagram · check against slides</span>');
  });

  it('escapes model text so it can never add markup of its own', () => {
    expect(html).toContain('Blood lead &lt;5 µg/dL &amp; falling');
    const hostile = renderHandout({ ...doc, topics: [{ ...doc.topics[0]!, title: '<img src=x onerror=alert(1)>' }] }, { profile: MDCU_MEDICINE });
    expect(hostile).not.toContain('<img src=x');
    expect(hostile).toContain('&lt;img src=x onerror=alert(1)&gt;');
  });

  it('escapes a slide label, which an imported Job can set to anything', () => {
    const hostile = renderHandout({ ...doc, numbering: { ...doc.numbering, labels: { ...doc.numbering.labels, '31': '<img src=x onerror=alert(1)>' } } }, { profile: MDCU_MEDICINE });
    expect(hostile).not.toContain('<img src=x');
    expect(hostile).toContain('<figcaption>s&lt;img src=x onerror=alert(1)&gt;</figcaption>');
    expect(hostile).toContain('<small>s&lt;img src=x onerror=alert(1)&gt;–32</small>');
  });

  it('lists every page on the cover with its real page number', () => {
    expect(html).toContain('<tr><td>1</td><td>The porphyrias</td><td>31–34</td><td>2</td></tr>');
    expect(html).toContain('<tr><td></td><td>Summary</td><td>31–36</td><td>3</td></tr>');
    expect(html).toContain('1 topic · 2 past-paper items from AC70–AC81 · 1 summary page');
    expect(html).toContain('<p class="about" lang="th"><b>วิธีใช้:</b>');
  });

  it('prints Knowsis’s own how-to note on the cover, not the source prompt’s', () => {
    const note ='<b>วิธีใช้:</b> สไลด์อาจารย์ครบทุกหน้าที่มีเนื้อหา วางเต็มหน้าไว้ด้านบน (ข้ามเฉพาะหน้าที่ไม่มีเนื้อหา เช่น หน้าปก สารบัญ หน้าคั่น และหน้าขอบคุณ) ใต้สไลด์มีสรุปของหัวข้อนั้น เน้นจุดสำคัญ บางหัวข้อมีจุดหลอก (x.) และ mnemonic (m.) ถ้ามีข้อสอบเก่า (AC หรือ Spot) ที่ตรงกับเรื่องนั้นจะใส่ไว้ไม่เกิน 5 ข้อ (ข้อ AC ไม่ได้เอามาทั้งหมด แค่ให้รู้ว่าจุดไหนสำคัญ) หัวข้อที่ไม่มีข้อ AC จะมีคำถามทบทวนที่ AI เขียนจากสไลด์ ติดป้าย Check บางหัวข้อที่ตรงกับตอนในรายชื่อซีรีส์หมอ จะบอกว่าเรื่องไหน ตอนไหน เผื่อเคยดูจะได้เชื่อมโยงง่าย เอาไว้ใช้ตอนเรียนเลย<br><b>AI ทำอะไรบ้าง:</b> อ่านเลขสไลด์และแบ่งหัวข้อ เรียบเรียงสไลด์เป็น bullet ย่อ และ highlight โดยไม่เอาข้อมูลนอกสไลด์มาใส่ใน bullet ทำ flowchart ในบางหัวข้อ และหน้าสรุปต่อจากหน้าหัวข้อ ถ้ามีข้อสอบเก่าจะจับให้ตรงหัวข้อ แล้วเขียนเฉลยโดยยึดเฉลยของรุ่นพี่ก่อน ถ้าไม่มีเฉลยจึงใช้สไลด์ ถ้าสไลด์ไม่มีจึงใช้ตำรา ถ้าเฉลยขัดกับสไลด์หรือสรุปไม่ได้จะ flag ไว้ จากนั้น AI ตรวจซ้ำอีกรอบ โดยเทียบกับสไลด์ของหัวข้อนั้น ส่วนความรู้นอกสไลด์ตรวจกับความรู้มาตรฐาน (flowchart ไม่ได้ตรวจ ให้เทียบกับสไลด์เอง) ข้อที่ขัดกับสไลด์หรือไม่มี AI ตรวจให้ได้จะขึ้น flag ระดับสูง และต้องมีคนตรวจ flag ระดับสูงทุกอันก่อนพิมพ์ ความรู้นอกสไลด์มีแค่ในบรรทัด m.) x.) [USMLE] กับคำอธิบายเฉลย หน้าหัวข้อมีสไลด์จริงอยู่หน้าเดียวกันให้เทียบได้เสมอ (หน้าสรุปไม่มีสไลด์)';
    expect(html).toContain(`<p class="about" lang="th">${note}</p>`);
    // What the earlier note claimed of every handout, and is not true of one with no past papers (#331).
    for (const claim of ['AI ใช้แค่ 3 อย่าง', 'ใต้สไลด์มีสรุปทุกหน้า', 'เฉลยย่อจากของรุ่นพี่', 'และสไลด์จริงอยู่หน้าเดียวกัน']) expect(html).not.toContain(claim);
  });

  it('prints the published page and Drive folder as QR codes beside the title, and no QR block before publishing', () => {
    const links = [
      { href: 'https://tutor-ploy.github.io/heme-handouts/heme-metabolism-handout.html', label: 'Interactive handout' },
      { href: 'https://drive.google.com/drive/folders/abc', label: 'All Hematology handouts · Google Drive' },
    ];
    const cover = renderHandout({ ...doc, links }, { profile: MDCU_MEDICINE }).split('<section class="page cover">')[1]!.split('</section>')[0]!;
    const masthead = cover.slice(cover.indexOf('<div class="masthead">'), cover.indexOf('<p class="about"'));
    expect(masthead.match(/<a href="([^"]+)"><svg[^>]*>[\s\S]*?<\/svg><span>([^<]+)<\/span><\/a>/g)).toHaveLength(2);
    expect(masthead).toContain(`<a href="${links[0]!.href}"><svg`);
    expect(masthead).toContain('<span>All Hematology handouts · Google Drive</span></a>');
    expect(masthead).not.toContain('<?xml');
    expect(html).not.toContain('<div class="qr">');
  });

  it('leaves slide boxes empty for the template’s PDF loader when no image is given', () => {
    expect(renderHandout(doc, { profile: MDCU_MEDICINE })).toContain('<figure class="slide" data-page="31"><figcaption>s31</figcaption></figure>');
  });
});

// A handout printed on Windows drew Thai with Leelawadee UI, whose PDF text the Chrome and Edge viewers read back garbled (#248).
describe('Thai text in the handout', () => {
  const file = (weight: number) =>
    readFileSync(createRequire(import.meta.url).resolve(`@fontsource/ibm-plex-sans-thai/files/ibm-plex-sans-thai-thai-${weight}-normal.woff2`));

  it('is set in IBM Plex Sans Thai, after the Latin faces, so Latin text keeps the template’s faces', () => {
    expect(html).toContain('font-family: "Helvetica Neue", Helvetica, Arial, "IBM Plex Sans Thai", Thonburi, "Leelawadee UI", "Noto Sans Thai", sans-serif;');
    expect(html).not.toContain('Arial, Thonburi');
  });

  it('carries the font inside the page, so a printed, exported or published handout needs no server to draw it', () => {
    const faces = [...html.matchAll(/@font-face \{ font-family: "IBM Plex Sans Thai"; font-weight: (\d+); src: url\("data:font\/woff2;base64,([^"]+)"\) format\("woff2"\); unicode-range: ([^}]+) \}/g)];
    expect(faces.map(([, weight]) => Number(weight))).toEqual([400, 700]);
    for (const [, weight, base64, range] of faces) {
      // The files of the package the Studio serves its own Thai from, measured clean in PDFium on 11 Dec.
      expect(Buffer.from(base64!, 'base64').equals(file(Number(weight)))).toBe(true);
      // Thai letters only, so no Latin letter is drawn from it.
      expect(range!.trim()).toBe('U+02D7, U+0303, U+0331, U+0E01-0E5B, U+200C-200D, U+25CC');
    }
    expect(html).not.toContain('fonts.googleapis.com');
    // The study page, which the ZIP holds and Publish puts online, is the same handout with the study layer.
    expect(renderHandout(doc, { profile: MDCU_MEDICINE, study: { css: '', js: '' } })).toContain(faces[0]![0]);
  });

  // The template's fit() ran on load, which can come before a font held as data has loaded. A page measured with the
  // fallback's narrower Thai and printed in this font lost its last lines, cut off with no "too long" mark.
  it('fits its pages only after its Thai faces have loaded, and still fits them when a face cannot load', async () => {
    const script = html.slice(html.lastIndexOf('<script>') + '<script>'.length, html.lastIndexOf('</script>'));
    const run = (load: (font: string, text: string) => Promise<unknown>) => {
      const seen = { fits: 0, asked: [] as string[][] };
      const document = {
        fonts: { load: (font: string, text: string) => (seen.asked.push([font, text]), load(font, text)) },
        // fit() starts by asking for the pages; with none it does nothing more.
        querySelectorAll: (selector: string) => ((seen.fits += selector === '.page' ? 1 : 0), []),
        querySelector: () => null,
      };
      const fit = new Function('document', 'addEventListener', `${script}\nreturn fit;`)(document, () => {}) as () => void;
      return { seen, fit };
    };
    const turn = () => new Promise((done) => setTimeout(done));

    const loads: Array<() => void> = [];
    const held = run(() => new Promise<void>((loaded) => loads.push(loaded)));
    held.fit();
    await turn();
    expect(held.seen.asked).toEqual([['400 10pt "IBM Plex Sans Thai"', 'ก'], ['700 10pt "IBM Plex Sans Thai"', 'ก']]);
    expect(held.seen.fits).toBe(0);
    loads[0]!();
    await turn();
    expect(held.seen.fits).toBe(0);
    loads[1]!();
    await turn();
    expect(held.seen.fits).toBe(1);
    // A later call, as after the lecture PDF is placed, fits again.
    held.fit();
    await turn();
    expect(held.seen.fits).toBe(2);

    const broken = run(() => Promise.reject(new Error('no such face')));
    broken.fit();
    await turn();
    expect(broken.seen.fits).toBe(1);
  });
});

describe('spot stations', () => {
  const station = (n: number, over: Partial<StationView> = {}): StationView => ({
    id: `ac79-s${n}`,
    name: `Spot ${n}`,
    years: ['AC79'],
    items: [
      { stem: `Identify structure A of station ${n}`, options: ['First', 'B. Second'], answer: 'B', explanation: `Second, at station ${n}.` },
      { stem: 'Identify structure B', answer: `Structure B${n}`, explanation: '' },
    ],
    pages: [31, 32],
    ...over,
  });
  const photo = (id: string) => `photos/${id}.jpg`;
  const sections = (d: HandoutDoc) => renderHandout(d, { profile: MDCU_MEDICINE, image, station: photo }).split('<section class="page').slice(1).map((s) => s.split('<script>')[0]!);

  it('follow the page’s own items, with one photo each and a key line per item', () => {
    const topic = sections({ ...doc, topics: [{ ...doc.topics[0]!, stations: [station(13, { years: ['AC79', 'AC81', 'AC77'] })] }] })[1]!;
    const items = topic.slice(topic.indexOf('<ol class="qs">'), topic.indexOf('</ol>'));
    expect(items.match(/<li/g)).toHaveLength(4);
    expect(items).toContain('<li class="spotq first" data-spot="ac79-s13"><span class="spot"><img src="photos/ac79-s13.jpg" alt="Spot 13"><b>Spot</b></span>Identify structure A of station 13 <span class="src">AC79 · Spot 13 · also AC81 · AC77</span>');
    expect(items).toContain('<li class="spotq" data-spot="ac79-s13">Identify structure B <span class="src">');
    expect(items).toContain('<span>A. First</span><span>B. Second</span>');
    expect(topic).toContain('<p><b>3. B</b> Second, at station 13.</p>');
    expect(topic).toContain('<p><b>4.</b> Structure B13</p>');
  });

  it('that do not fit fill Spot review pages of eight, after the summaries', () => {
    const review = Array.from({ length: 9 }, (_, i) => station(i + 1, i === 8 ? { pages: [35] } : {}));
    const pages = sections({ ...doc, spotReview: [{ ...review[0]!, years: ['AC79', 'AC77'] }, ...review.slice(1)] });
    expect(pages).toHaveLength(5);
    const [first, second] = [pages[3]!, pages[4]!];
    expect(first.match(/class="spotq first"/g)).toHaveLength(8);
    expect(first).toContain('<span>Heme metabolism · Spot review 1 of 2</span><span><b>Slides 31–32</b> · p. 4</span>');
    expect(first).toContain('<h2>Asked in more than one year <small>AC77–AC79</small></h2>');
    expect(first).toContain('<li>Second; Structure B1: AC77 · AC79 (s31–32)</li>');
    expect(first).toContain('<p><b>1. B</b> Second, at station 1. (s31–32)</p>');
    expect(second.match(/class="spotq first"/g)).toHaveLength(1);
    expect(second).toContain('<h1>Spot review 2 of 2</h1>');
    expect(second).not.toContain('Asked in more than one year');
    expect(second).toContain('<h2>Stations that did not fit on their topic page</h2>');
    expect(second).toContain('<p><b>2.</b> Structure B9 (s36)</p>');
    // The contents list all of them in one row, and the cover's counts add them.
    expect(pages[0]).toContain('<tr><td></td><td>Spot review</td><td>31–36</td><td>4–5</td></tr>');
    expect(pages[0]).toContain('1 summary page · 2 spot review pages');
  });

  it('on a single Spot review page need no numbering', () => {
    const pages = sections({ ...doc, spotReview: [station(1)] });
    expect(pages[3]).toContain('<h1>Spot review</h1>');
    expect(pages[0]).toContain('<td>Spot review</td><td>31–32</td><td>4</td>');
    expect(pages[0]).toContain('· 1 spot review page<');
  });

  it('never add markup of their own', () => {
    const hostile = '"><img src=x onerror=alert(1)>';
    const bad = station(1, { id: hostile, name: hostile, years: [hostile, hostile], items: [{ stem: hostile, options: [hostile], answer: 'A', explanation: hostile }] });
    const out = sections({ ...doc, topics: [{ ...doc.topics[0]!, stations: [bad] }], spotReview: [bad] }).join('');
    expect(out).not.toContain('<img src=x');
  });
});

// A test-only profile with placeholder labels: switching to it must change the colours and labels the handout prints.
const other: SpecialtyProfile = {
  id: 'test-field',
  name: 'Test field',
  subjects: [{ id: 'alpha', name: 'Alpha block', accent: '#112233', soft: '#f1f2f3' }],
  exam: { label: 'PBL', heading: 'PBL practice', fileNames: ['PBL'] },
  hooks: { heading: 'Case stories' },
  boardNote: '[BOARD]',
  cover: { lang: 'en', about: 'How to use: slides first, then <the> practice.' },
};
const inOther = (over: Partial<SpecialtyProfile> = {}) => {
  const base = { ...doc, subject: 'alpha', topics: [{ ...doc.topics[0]!, usmle: 'Board line.', items: doc.topics[0]!.items.map((i) => ({ ...i, source: i.source.replace(/AC/g, 'PBL') })) }] };
  return renderHandout(base, { profile: { ...other, ...over } });
};

describe('Specialty profiles in the handout', () => {
  it('draws the profile’s subject colours instead of the template’s, and keeps the rest of the template', () => {
    const page = inOther();
    expect(page).toContain('body[data-subject="alpha"] { --accent: #112233; --accent-soft: #f1f2f3 }');
    expect(page).toContain('<body data-subject="alpha">');
    expect(page).not.toContain('data-subject="cvs"] {');
    expect(page).toContain('.page { --lh: 1.45;');
  });

  it('prints the profile’s exam, Hook and board labels on the pages and the cover', () => {
    const page = inOther();
    const topics = page.slice(page.indexOf('<section class="page">'));
    expect(topics).toContain('<h3>PBL practice</h3>');
    expect(topics).toContain('<span class="src">PBL70 · PBL74 · PBL81</span>');
    expect(topics).toContain('<b>Case stories</b> · House M.D. S1E22');
    expect(topics).toContain('<p>[BOARD] Board line.</p>');
    for (const mdcu of ['AC-based learning', 'Netflix-based learning', '[USMLE]']) expect(topics).not.toContain(mdcu);
    expect(page).toContain('2 past-paper items from PBL70–PBL81');
    expect(page).toContain('<p class="about" lang="en">How to use: slides first, then &lt;the&gt; practice.</p>');
  });

  it('prints no Hook line for a field with no Hook source, and Knowsis’s own cover note without a cover paragraph', () => {
    const page = inOther({ hooks: null });
    expect(page).not.toContain('Case stories');
    expect(page).not.toContain('class="screen"');
    const { cover: _, ...withoutCover } = other;
    expect(renderHandout(doc, { profile: withoutCover })).toContain('<p class="about" lang="th"><b>วิธีใช้:</b>');
  });

  it('escapes every label a profile file sets', () => {
    const page = inOther({ exam: { ...other.exam, heading: '<i>x</i>' }, hooks: { heading: '<u>y</u>' }, boardNote: '[<b>]' });
    expect(page).toContain('<h3>&lt;i&gt;x&lt;/i&gt;</h3>');
    expect(page).toContain('<b>&lt;u&gt;y&lt;/u&gt;</b>');
    expect(page).toContain('<p>[&lt;b&gt;] Board line.</p>');
  });
});
