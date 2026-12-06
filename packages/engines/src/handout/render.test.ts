import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { type HandoutDoc, renderHandout } from './render.ts';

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

const html = renderHandout(doc, { image: (page) => `slides/${String(page).padStart(3, '0')}.jpg` });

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
    const hostile = renderHandout({ ...doc, topics: [{ ...doc.topics[0]!, title: '<img src=x onerror=alert(1)>' }] });
    expect(hostile).not.toContain('<img src=x');
    expect(hostile).toContain('&lt;img src=x onerror=alert(1)&gt;');
  });

  it('escapes a slide label, which an imported Job can set to anything', () => {
    const hostile = renderHandout({ ...doc, numbering: { ...doc.numbering, labels: { ...doc.numbering.labels, '31': '<img src=x onerror=alert(1)>' } } });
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

  it('prints the published page and Drive folder as QR codes beside the title, and no QR block before publishing', () => {
    const links = [
      { href: 'https://tutor-ploy.github.io/heme-handouts/heme-metabolism-handout.html', label: 'Interactive handout' },
      { href: 'https://drive.google.com/drive/folders/abc', label: 'All Hematology handouts · Google Drive' },
    ];
    const cover = renderHandout({ ...doc, links }).split('<section class="page cover">')[1]!.split('</section>')[0]!;
    const masthead = cover.slice(cover.indexOf('<div class="masthead">'), cover.indexOf('<p class="about"'));
    expect(masthead.match(/<a href="([^"]+)"><svg[^>]*>[\s\S]*?<\/svg><span>([^<]+)<\/span><\/a>/g)).toHaveLength(2);
    expect(masthead).toContain(`<a href="${links[0]!.href}"><svg`);
    expect(masthead).toContain('<span>All Hematology handouts · Google Drive</span></a>');
    expect(masthead).not.toContain('<?xml');
    expect(html).not.toContain('<div class="qr">');
  });

  it('leaves slide boxes empty for the template’s PDF loader when no image is given', () => {
    expect(renderHandout(doc)).toContain('<figure class="slide" data-page="31"><figcaption>s31</figcaption></figure>');
  });
});
