// Served by the dev server for the case specs: draws the fixture case with the Engine on the app's own origin, so the
// student and tutor pages share localStorage and BroadcastChannel as a published case's pages do. ?reference=1 draws it
// from the source repo's own pages instead (its slides.js, run by its own app.js), and ?hostile=1 puts script into every
// text field. ?view=tutor gives the tutor page; ?pdf=1 is the Engine's own static view with every answer open.
import { renderCase } from '@knowsis/engines';
import { FIXTURE, hostile } from '../../../../packages/engines/src/case/case.fixture.ts';
import slides from '../../../../packages/engines/src/case/acute-limb-ischemia.slides.js?raw';
import app from '../../../../prompts/case-presentation/engine/app.js?raw';
import config from '../../../../prompts/case-presentation/engine/config.js?raw';
import indexHtml from '../../../../prompts/case-presentation/engine/index.html?raw';
import css from '../../../../prompts/case-presentation/engine/style.css?raw';
import tutorHtml from '../../../../prompts/case-presentation/engine/tutor.html?raw';

const params = new URLSearchParams(location.search);
const tutor = params.get('view') === 'tutor';

// The source repo's page with its files inlined; its QR data and live layer are left out, as no text depends on them.
const files: Record<string, string> = { 'config.js': config, 'qr-data.js': 'window.ALI_QR = { start: { n: 1, d: "" } };', 'slides.js': slides, 'app.js': app };
const reference = (tutor ? tutorHtml : indexHtml)
  .replace('<link rel="stylesheet" href="style.css">', () => `<style>${css}</style>`)
  .replace(/<script src="([^"]+)"><\/script>/g, (_, file: string) => (files[file] ? `<script>${files[file]}</script>` : ''));

const edge = (): typeof FIXTURE => ({
  ...FIXTURE,
  title: 'SpO2 < 90% and HR > 100',
  slides: [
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
          figure: { file: 'cxr-ac81.jpg', caption: 'SpO2 < 90% and HR > 100 {{secret}}', source: 'Src' },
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
    ...FIXTURE.slides.filter((s) => s.kind === 'end'),
  ],
});

const doc = params.has('hostile') ? hostile(FIXTURE) : params.has('edge') ? edge() : FIXTURE;
document.open();
document.write(params.has('reference') ? reference : renderCase(doc, tutor ? 'tutor' : 'student'));
document.close();
